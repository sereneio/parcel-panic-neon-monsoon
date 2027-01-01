import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import {
  WORLD_CONFIG,
  ROUTE_META,
  type GameMode,
  type GameSettings,
  type HudSnapshot,
  type QualityPreset,
  type RouteType,
} from './types';
import { buildMaterialLibrary, type MaterialLibrary } from './materials';
import { PlayerController } from './player';
import { TrackManager } from './track';
import { ObstacleManager, type ActiveObstacle } from './obstacles';
import { EffectsPool } from './effects';
import { WorldEnvironment } from './environment';
import { PostProcessingPipeline } from './postprocessing';
import { AudioEngine } from './audio';
import { SaveManager } from './save';

interface HudListener {
  (snapshot: HudSnapshot): void;
}

/**
 * Full visual & gameplay engine for Parcel Panic: Neon Monsoon:
 * - Procedural PBR material library (albedo, normal, roughness, metalness, AO, emissive)
 * - Procedural HDRI equirectangular sky & neon reflection environment (PMREM)
 * - Cascaded Shadow Maps (CSM) on Medium/High + planar Reflector wet road on High
 * - Monsoon rain, ripples, skyline, beacons, birds, cables, scooters, neon signs, steam vents
 * - pmndrs `postprocessing` + `N8AOPostPass` + DoF (menu) + radial motion blur + bloom + teal/orange 3D LUT + film grain
 * - Near-miss slow-motion pulse, speed-widening FOV, lean & landing shake
 */
export class ParcelPanicGame {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly fog: THREE.FogExp2;

  private readonly ambientLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fallbackKeyLight: THREE.DirectionalLight;
  private csm: CSM | null = null;

  private materials!: MaterialLibrary;
  private player!: PlayerController;
  private track!: TrackManager;
  private obstacles!: ObstacleManager;
  private worldEnv!: WorldEnvironment;
  private post!: PostProcessingPipeline;
  private readonly effects = new EffectsPool();
  readonly save = new SaveManager();
  readonly audio: AudioEngine;

  private initialized = false;
  private settings: GameSettings;
  private mode: GameMode = 'menu';
  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private physicsAccum = 0;
  private static readonly FIXED_DT = 1 / 120;
  private hudEmitAccum = 0;

  // Run state
  private score = 0;
  private distance = 0;
  private coins = 0;
  private coinStreak = 0;
  private coinStreakTimer = 0;
  private speed: number = WORLD_CONFIG.BASE_SPEED;
  private puddleSlowTimer = 0;
  private stumbles = 0;
  private stumbleDecayTimer = 0;
  private deathReason = '';
  private routeTimer: number = WORLD_CONFIG.ROUTE_MIN_DURATION;
  private nextRouteDuration = 34;
  private routePrompt: string | null = null;
  private routePromptTimer = 0;
  private nearMissBanner: string | null = null;
  private nearMissBannerTimer = 0;
  private nearMissSlowMoTimer = 0;
  private nearMissCooldown = 0;
  private grindSparkAccum = 0;
  private activeSpecialObstacleId: number | null = null;

  // Camera state
  private camShake = 0;
  private camCurrentFov = 58;
  private camTargetColor = new THREE.Color(ROUTE_META.market.fogColor);
  private readonly tmpColor = new THREE.Color();

  // Touch / swipe tracking
  private pointerStartX = 0;
  private pointerStartY = 0;
  private pointerDown = false;
  private swipeConsumed = false;

  private readonly onHud: HudListener;

  private readonly handleResizeBound: () => void;
  private readonly handleKeyDownBound: (e: KeyboardEvent) => void;
  private readonly handleKeyUpBound: (e: KeyboardEvent) => void;
  private readonly handlePointerDownBound: (e: PointerEvent) => void;
  private readonly handlePointerMoveBound: (e: PointerEvent) => void;
  private readonly handlePointerUpBound: () => void;
  private readonly handleVisibilityBound: () => void;

  constructor(container: HTMLElement, onHud: HudListener) {
    this.container = container;
    this.onHud = onHud;
    this.settings = this.save.getSettings();
    this.audio = new AudioEngine(this.settings.muted);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // Postprocessing composer + multisampling manages smoothing
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping; // Handled once by ToneMappingEffect (ACES Filmic)
    this.renderer.shadowMap.enabled = this.settings.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(ROUTE_META.market.skyColor);
    this.fog = new THREE.FogExp2(ROUTE_META.market.fogColor, ROUTE_META.market.fogDensity);
    this.scene.fog = this.fog;

    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.25, 290);
    this.camera.position.set(0, 4.9, 9.4);
    this.camera.lookAt(0, 1.8, -14);

    // Atmospheric monsoon hemisphere fill + teal rim light
    this.ambientLight = new THREE.HemisphereLight(0x7ad4e6, 0x161f29, 0.92);
    this.scene.add(this.ambientLight);

    this.rimLight = new THREE.DirectionalLight(0x36e6dc, 0.95);
    this.rimLight.position.set(-16, 13, -32);
    this.scene.add(this.rimLight);

    this.fallbackKeyLight = new THREE.DirectionalLight(0xffdfc0, 1.5);
    this.fallbackKeyLight.position.set(16, 28, 14);
    this.scene.add(this.fallbackKeyLight);

    this.scene.add(this.effects.group);

    this.handleResizeBound = this.handleResize.bind(this);
    this.handleKeyDownBound = this.handleKeyDown.bind(this);
    this.handleKeyUpBound = this.handleKeyUp.bind(this);
    this.handlePointerDownBound = this.handlePointerDown.bind(this);
    this.handlePointerMoveBound = this.handlePointerMove.bind(this);
    this.handlePointerUpBound = this.handlePointerUp.bind(this);
    this.handleVisibilityBound = this.handleVisibilityChange.bind(this);

    window.addEventListener('resize', this.handleResizeBound);
    window.addEventListener('keydown', this.handleKeyDownBound, { passive: false });
    window.addEventListener('keyup', this.handleKeyUpBound);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDownBound);
    window.addEventListener('pointermove', this.handlePointerMoveBound);
    window.addEventListener('pointerup', this.handlePointerUpBound);
    window.addEventListener('pointercancel', this.handlePointerUpBound);
    document.addEventListener('visibilitychange', this.handleVisibilityBound);

    this.handleResize();
  }

  async init(onProgress?: (pct: number, label: string) => void): Promise<void> {
    this.materials = await buildMaterialLibrary(this.renderer, this.settings.quality, onProgress);

    // Apply procedural HDRI reflection & sky bounce lighting globally
    this.scene.environment = this.materials.envMap;
    this.scene.environmentIntensity = 1.08;

    this.obstacles = new ObstacleManager(this.materials);
    this.track = new TrackManager(this.materials, this.settings.quality);
    this.player = new PlayerController(this.materials);
    this.worldEnv = new WorldEnvironment(this.settings.quality);

    this.scene.add(this.worldEnv.group);
    this.scene.add(this.track.group);
    this.scene.add(this.obstacles.group);
    this.scene.add(this.player.group);

    this.track.reset(this.obstacles, 'market');

    this.post = new PostProcessingPipeline(
      this.renderer,
      this.scene,
      this.camera,
      this.materials.colorLut,
      this.settings,
    );

    // Single shadow + DPR + composer initialization pass
    this.initialized = true;
    this.applyQualityPreset(this.settings.quality);
    this.emitHud();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private handleVisibilityChange(): void {
    if (document.hidden && this.mode === 'playing') {
      this.togglePause();
    }
  }

  private setupShadows(quality: QualityPreset): void {
    if (this.csm) {
      this.csm.dispose();
      this.csm.lights.forEach((l) => this.scene.remove(l));
      this.csm = null;
    }

    if (quality === 'low') {
      this.renderer.shadowMap.enabled = false;
      this.fallbackKeyLight.visible = true;
      this.fallbackKeyLight.castShadow = false;
      return;
    }

    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.fallbackKeyLight.visible = false;

    try {
      this.csm = new CSM({
        maxFar: 92,
        cascades: quality === 'high' ? 3 : 2,
        mode: 'practical',
        parent: this.scene,
        shadowMapSize: quality === 'high' ? 2048 : 1024,
        lightDirection: new THREE.Vector3(-0.48, -0.78, -0.4).normalize(),
        lightIntensity: 1.55,
        lightNear: 1,
        lightFar: 130,
        shadowBias: -0.0005,
        camera: this.camera,
      });
      this.csm.fade = true;
      for (const l of this.csm.lights) {
        l.color.setHex(0xffe1bf);
      }
      // Patch CSM shader chunks onto each StandardMaterial only once
      this.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial && !m.userData.csmPatched) {
              this.csm?.setupMaterial(m);
              m.userData.csmPatched = true;
            }
          }
        }
      });
    } catch {
      this.csm = null;
      this.fallbackKeyLight.visible = true;
      this.fallbackKeyLight.castShadow = true;
      this.fallbackKeyLight.shadow.mapSize.set(1024, 1024);
    }
  }

  applyQualityPreset(quality: QualityPreset): void {
    const dprCap = quality === 'low' ? 1 : quality === 'medium' ? 1.5 : Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(Math.min(dprCap, window.devicePixelRatio || 1));

    if (this.initialized) {
      this.setupShadows(quality);
      this.worldEnv.setQuality(quality);
      this.track.setQuality(quality);
      this.post.applySettings(this.settings);
      this.handleResize();
    }
  }

  updateSettings(patch: Partial<GameSettings>): GameSettings {
    this.settings = this.save.updateSettings(patch);
    if (patch.quality !== undefined) {
      this.applyQualityPreset(this.settings.quality);
    } else if (this.initialized) {
      this.post.applySettings(this.settings);
    }
    if (patch.muted !== undefined) {
      this.audio.setMuted(this.settings.muted);
    }
    return this.settings;
  }

  getSettings(): GameSettings {
    return { ...this.settings };
  }

  getMode(): GameMode {
    return this.mode;
  }

  startRun(): void {
    if (!this.initialized) return;
    this.audio.unlock();
    this.mode = 'playing';
    this.score = 0;
    this.distance = 0;
    this.coins = 0;
    this.coinStreak = 0;
    this.coinStreakTimer = 0;
    this.speed = WORLD_CONFIG.BASE_SPEED;
    this.puddleSlowTimer = 0;
    this.stumbles = 0;
    this.stumbleDecayTimer = 0;
    this.deathReason = '';
    this.nextRouteDuration = 30 + Math.random() * (WORLD_CONFIG.ROUTE_MAX_DURATION - WORLD_CONFIG.ROUTE_MIN_DURATION);
    this.routeTimer = this.nextRouteDuration;
    this.routePrompt = null;
    this.routePromptTimer = 0;
    this.nearMissBanner = null;
    this.nearMissBannerTimer = 0;
    this.nearMissSlowMoTimer = 0;
    this.nearMissCooldown = 0;
    this.activeSpecialObstacleId = null;
    this.physicsAccum = 0;
    this.camShake = 0;

    this.player.reset();
    this.effects.reset();
    this.track.reset(this.obstacles, 'market');
    this.camTargetColor.setHex(ROUTE_META.market.fogColor);
    this.fog.color.copy(this.camTargetColor);
    this.fog.density = ROUTE_META.market.fogDensity;
    this.scene.background = this.tmpColor.setHex(ROUTE_META.market.skyColor).clone();

    this.emitHud();
  }

  togglePause(): void {
    if (this.mode === 'playing') {
      this.mode = 'paused';
      this.emitHud();
    } else if (this.mode === 'paused') {
      this.mode = 'playing';
      this.physicsAccum = 0;
      this.lastTime = performance.now();
      this.emitHud();
    }
  }

  returnToMenu(): void {
    if (!this.initialized) return;
    this.mode = 'menu';
    this.player.reset();
    this.effects.reset();
    this.track.reset(this.obstacles, 'market');
    this.camTargetColor.setHex(ROUTE_META.market.fogColor);
    this.emitHud();
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.initialized) {
      this.post.setSize(w, h);
      this.csm?.updateFrustums();
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(code)) {
      e.preventDefault();
    }
    this.audio.unlock();
    if (!this.initialized) return;

    if (code === 'KeyP' || code === 'Escape') {
      if (this.mode === 'playing' || this.mode === 'paused') {
        this.togglePause();
      }
      return;
    }

    if (this.mode === 'menu' && (code === 'Space' || code === 'Enter')) {
      this.startRun();
      return;
    }
    if (this.mode === 'gameover' && (code === 'KeyR' || code === 'Space' || code === 'Enter')) {
      this.startRun();
      return;
    }
    if (this.mode !== 'playing') return;
    if (e.repeat && code !== 'ArrowDown' && code !== 'KeyS') return;

    switch (code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.player.moveLane(-1);
        break;
      case 'ArrowRight':
      case 'KeyD':
        this.player.moveLane(1);
        break;
      case 'ArrowUp':
      case 'KeyW':
      case 'Space':
        this.player.requestJump();
        break;
      case 'ArrowDown':
      case 'KeyS':
        this.player.requestSlide(true);
        break;
      default:
        break;
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    if (this.initialized && (e.code === 'ArrowDown' || e.code === 'KeyS')) {
      this.player.releaseSlide();
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    this.audio.unlock();
    if (this.mode !== 'playing' || !this.initialized) return;
    this.pointerDown = true;
    this.swipeConsumed = false;
    this.pointerStartX = e.clientX;
    this.pointerStartY = e.clientY;
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.pointerDown || this.swipeConsumed || this.mode !== 'playing' || !this.initialized) return;
    const dx = e.clientX - this.pointerStartX;
    const dy = e.clientY - this.pointerStartY;
    if (Math.hypot(dx, dy) < 28) return;

    this.swipeConsumed = true;
    if (Math.abs(dx) > Math.abs(dy)) {
      this.player.moveLane(dx > 0 ? 1 : -1);
    } else if (dy < 0) {
      this.player.requestJump();
    } else {
      this.player.requestSlide(false);
    }
  }

  private handlePointerUp(): void {
    this.pointerDown = false;
    this.swipeConsumed = false;
    if (this.initialized) this.player.releaseSlide();
  }

  private loop(now: number): void {
    this.rafId = requestAnimationFrame((t) => this.loop(t));
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const baseDt = Math.min(0.05, Math.max(0.001, rawDt));

    if (this.mode === 'paused') {
      this.post.render(baseDt);
      return;
    }

    // Cinematic near-miss slow-motion pulse
    let timeScale = 1.0;
    if (this.nearMissSlowMoTimer > 0) {
      this.nearMissSlowMoTimer = Math.max(0, this.nearMissSlowMoTimer - baseDt);
      timeScale = 0.58;
    }
    const scaledDt = baseDt * timeScale;
    this.elapsed += scaledDt;

    if (this.mode === 'playing') {
      this.physicsAccum += scaledDt;
      const fixedDt = ParcelPanicGame.FIXED_DT;
      let steps = 0;
      while (this.physicsAccum >= fixedDt && steps < 6) {
        this.stepPhysics(fixedDt);
        this.physicsAccum -= fixedDt;
        steps += 1;
        if (this.mode !== 'playing') {
          this.physicsAccum = 0;
          break;
        }
      }
      this.updateAtmosphereAndHud(baseDt);
    } else if (this.mode === 'menu') {
      this.player.update(scaledDt, 10, false);
      this.track.update(scaledDt, 7.5, 0, this.obstacles, this.effects);
      this.obstacles.update(scaledDt, 7.5, this.elapsed);
      this.worldEnv.update(scaledDt, this.elapsed, 7.5, this.track.getRoute());
      this.effects.update(scaledDt, 7.5);
      this.updateCamera(baseDt, 10);
    } else if (this.mode === 'gameover') {
      this.player.update(baseDt, 0, false);
      this.worldEnv.update(baseDt, this.elapsed, 0, this.track.getRoute());
      this.effects.update(baseDt, 0);
      this.updateCamera(baseDt, 0);
    }

    const speedFactor = THREE.MathUtils.clamp(
      (this.speed - WORLD_CONFIG.BASE_SPEED) / (WORLD_CONFIG.MAX_SPEED - WORLD_CONFIG.BASE_SPEED),
      0,
      1,
    );
    const nearBoost = this.nearMissSlowMoTimer > 0 ? 1.0 : 0.0;
    this.post.update(baseDt, this.mode === 'menu', this.mode === 'playing' ? speedFactor : 0, nearBoost, this.settings);
    this.csm?.update();
    this.post.render(baseDt);
  }

  private stepPhysics(dt: number): void {
    const routeMeta = ROUTE_META[this.track.getRoute()];

    // Smooth asymptotic speed ramp — starts calm & readable, tops out gracefully at MAX_SPEED
    const ramp = 1 - Math.exp(-this.distance / WORLD_CONFIG.SPEED_RAMP_DISTANCE);
    const baseTarget = WORLD_CONFIG.BASE_SPEED + (WORLD_CONFIG.MAX_SPEED - WORLD_CONFIG.BASE_SPEED) * ramp;
    let desiredSpeed = baseTarget * routeMeta.speedMultiplier;
    if (this.puddleSlowTimer > 0) {
      this.puddleSlowTimer = Math.max(0, this.puddleSlowTimer - dt);
      desiredSpeed *= 0.74;
    }
    if (this.player.action === 'ziplining') desiredSpeed *= 1.14;
    if (this.player.action === 'stumbling') desiredSpeed *= 0.78;
    this.speed = THREE.MathUtils.lerp(this.speed, desiredSpeed, Math.min(1, dt * 3.2));

    const distDelta = this.speed * dt;
    this.distance += distDelta;
    this.score += distDelta * 2.4 * (this.player.isSpecialActive() ? 1.5 : 1);

    if (this.coinStreakTimer > 0) {
      this.coinStreakTimer = Math.max(0, this.coinStreakTimer - dt);
      if (this.coinStreakTimer === 0) this.coinStreak = 0;
    }

    if (this.stumbles > 0) {
      this.stumbleDecayTimer -= dt;
      if (this.stumbleDecayTimer <= 0) {
        this.stumbles = Math.max(0, this.stumbles - 1);
        this.stumbleDecayTimer = WORLD_CONFIG.STUMBLE_RESET_TIME;
      }
    }

    this.routeTimer -= dt;
    if (this.routeTimer <= 0) {
      this.track.queueRouteGate();
      this.routePrompt = 'CHOOSE ROUTE: LEFT ROOFTOPS · CENTER MARKET · RIGHT METRO';
      this.routePromptTimer = 5.5;
      this.nextRouteDuration = 30 + Math.random() * (WORLD_CONFIG.ROUTE_MAX_DURATION - WORLD_CONFIG.ROUTE_MIN_DURATION);
      this.routeTimer = this.nextRouteDuration;
    }

    this.track.update(dt, this.speed, this.distance, this.obstacles, this.effects);
    this.obstacles.update(dt, this.speed, this.elapsed);

    this.resolveCollisions();
    this.player.update(dt, this.speed, true);

    if (this.player.justSwitchedLane) this.audio.playLaneSwitch();
    if (this.player.justJumped) {
      this.audio.playJump();
      this.effects.emitDust(this.player.x, this.player.y, 0, 6);
    }
    if (this.player.justSlid) {
      this.audio.playSlide();
      this.effects.emitDust(this.player.x, this.player.y, 0.2, 7);
    }
    if (this.player.justLandedIntensity > 0) {
      this.audio.playLand(this.player.justLandedIntensity);
      this.effects.emitDust(this.player.x, this.player.y, 0, 8);
      if (this.settings.cameraShake) {
        this.camShake = Math.max(this.camShake, 0.14 * this.player.justLandedIntensity);
      }
    }

    if (this.player.action === 'grinding' || this.player.action === 'wallrunning_left' || this.player.action === 'wallrunning_right') {
      this.grindSparkAccum += dt;
      if (this.grindSparkAccum >= 0.048) {
        this.grindSparkAccum = 0;
        const sideOffset = this.player.action === 'wallrunning_left' ? -0.45 : this.player.action === 'wallrunning_right' ? 0.45 : 0;
        this.effects.emitSparks(this.player.x + sideOffset, this.player.y, 0.1, 3, this.player.action !== 'grinding');
        this.audio.playGrindTick();
      }
    }

    this.effects.update(dt, this.speed);
  }

  private updateAtmosphereAndHud(realDt: number): void {
    const routeMeta = ROUTE_META[this.track.getRoute()];

    if (this.nearMissCooldown > 0) {
      this.nearMissCooldown = Math.max(0, this.nearMissCooldown - realDt);
    }
    if (this.nearMissBannerTimer > 0) {
      this.nearMissBannerTimer = Math.max(0, this.nearMissBannerTimer - realDt);
      if (this.nearMissBannerTimer === 0) this.nearMissBanner = null;
    }
    if (this.routePromptTimer > 0) {
      this.routePromptTimer = Math.max(0, this.routePromptTimer - realDt);
      if (this.routePromptTimer === 0) this.routePrompt = null;
    }

    this.worldEnv.update(realDt, this.elapsed, this.speed, this.track.getRoute());
    this.fog.color.lerp(this.camTargetColor, Math.min(1, realDt * 1.4));
    this.fog.density = THREE.MathUtils.lerp(this.fog.density, routeMeta.fogDensity, Math.min(1, realDt * 1.2));
    if (this.scene.background instanceof THREE.Color) {
      this.tmpColor.setHex(routeMeta.skyColor);
      this.scene.background.lerp(this.tmpColor, Math.min(1, realDt * 1.4));
    }

    this.updateCamera(realDt, this.speed);

    this.hudEmitAccum += realDt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private resolveCollisions(): void {
    const pBox = this.player.getCollisionBox();
    let supportY = 0;
    let stillOnSpecial = false;

    for (const obs of this.obstacles.obstacles) {
      const obsX = obs.mesh.position.x;
      const obsMinX = obsX - obs.halfWidth;
      const obsMaxX = obsX + obs.halfWidth;
      const obsMinZ = obs.z - obs.halfLength;
      const obsMaxZ = obs.z + obs.halfLength;

      if (obs.kind === 'route_gate' && !obs.passed && obs.z >= -0.2) {
        obs.passed = true;
        if (obs.gateRoutes) {
          this.switchRoute(obs.gateRoutes[this.player.lane + 1]);
        }
        continue;
      }

      // Near-miss slow-motion reward when squeezing closely sideways past solid hazards
      const isHazard =
        obs.kind === 'tram' ||
        obs.kind === 'barrier_low' ||
        obs.kind === 'barrier_high' ||
        obs.kind === 'delivery_cart' ||
        obs.kind === 'collapsing_sign';
      if (isHazard && !obs.hit && !obs.nearMissAwarded && obs.z > 0.3 && obs.z < 2.2) {
        const lateralGap = Math.max(obsMinX - pBox.maxX, pBox.minX - obsMaxX);
        const verticalThreat = pBox.minY < obs.maxY && pBox.maxY > obs.minY;
        if (verticalThreat && lateralGap > 0 && lateralGap < 1.1 && this.nearMissCooldown <= 0) {
          obs.nearMissAwarded = true;
          this.nearMissCooldown = 2.0;
          this.nearMissSlowMoTimer = 0.22;
          this.nearMissBanner = 'NEAR MISS +100';
          this.nearMissBannerTimer = 1.15;
          this.score += 100;
          this.effects.emitNearMissStreaks(this.player.x, this.player.y);
          this.audio.playLaneSwitch();
        }
      }

      const overlapX = pBox.maxX > obsMinX && pBox.minX < obsMaxX;
      const overlapZ = pBox.maxZ > obsMinZ && pBox.minZ < obsMaxZ;
      if (!overlapX || !overlapZ) continue;

      if (obs.kind === 'grind_rail') {
        const onRampEntry = obs.z <= -obs.halfLength + 2.8;
        if (this.player.canLatchSpecial() && (this.player.y >= 0.3 || onRampEntry)) {
          if (this.player.action !== 'grinding' && this.player.vy <= 6) {
            this.player.enterGrind(WORLD_CONFIG.RAIL_HEIGHT);
            this.audio.playGrindTick();
          }
        }
        if (this.player.action === 'grinding' && this.player.isSpecialActive()) {
          this.activeSpecialObstacleId = obs.id;
          stillOnSpecial = true;
        }
        continue;
      }

      if (obs.kind === 'wall_panel' && obs.wallSide) {
        if (this.player.canLatchSpecial() && this.player.lane === obs.lane && this.player.y >= 0.15) {
          if (this.player.action !== 'wallrunning_left' && this.player.action !== 'wallrunning_right') {
            this.player.enterWallRun(obs.wallSide, WORLD_CONFIG.WALL_RUN_HEIGHT);
          }
        }
        if ((this.player.action === 'wallrunning_left' || this.player.action === 'wallrunning_right') && this.player.isSpecialActive()) {
          this.activeSpecialObstacleId = obs.id;
          stillOnSpecial = true;
        }
        continue;
      }

      if (obs.kind === 'zipline') {
        if (this.player.canLatchSpecial() && this.player.y >= 0.9 && obs.z < obs.halfLength - 0.5) {
          if (this.player.action !== 'ziplining' && this.player.vy >= -8) {
            this.player.enterZipline(WORLD_CONFIG.ZIPLINE_HEIGHT);
          }
        }
        if (this.player.action === 'ziplining' && this.player.isSpecialActive()) {
          this.activeSpecialObstacleId = obs.id;
          stillOnSpecial = true;
        }
        continue;
      }

      if (obs.kind === 'puddle') {
        if (this.player.y <= 0.12 && !obs.hit) {
          obs.hit = true;
          this.puddleSlowTimer = 0.65;
          this.audio.playSplash();
          this.effects.emitSplash(this.player.x, 0.05, 0, 14);
          if (this.settings.cameraShake) this.camShake = Math.max(this.camShake, 0.08);
        }
        continue;
      }

      if (obs.kind === 'tram' && pBox.minY >= obs.maxY - 0.65 && this.player.vy <= 2) {
        supportY = Math.max(supportY, obs.maxY);
        continue;
      }

      const overlapY = pBox.maxY > obs.minY + 0.08 && pBox.minY < obs.maxY - 0.12;
      if (!overlapY || obs.hit) continue;

      this.handleHazardImpact(obs);
    }

    if (this.player.isSpecialActive() && !stillOnSpecial && this.activeSpecialObstacleId !== null) {
      this.activeSpecialObstacleId = null;
      this.player.releaseSpecial(false);
    }
    if (!this.player.isSpecialActive()) {
      this.player.setDynamicGround(supportY);
    }

    for (const c of this.obstacles.coins) {
      if (c.collected || Math.abs(c.z) > 1.05) continue;
      if (Math.abs(c.x - this.player.x) < 0.95 && Math.abs(c.y - (this.player.y + 0.95)) < 1.25) {
        c.collected = true;
        this.coins += 1;
        this.coinStreak += 1;
        this.coinStreakTimer = 1.6;
        this.score += 25;
        this.audio.playCoin(this.coinStreak);
        this.effects.emitCoinBurst(c.x, c.y, c.z);
      }
    }
  }

  private handleHazardImpact(obs: ActiveObstacle): void {
    if (this.player.isInvulnerable()) return;
    obs.hit = true;

    const reasonMap: Record<string, string> = {
      tram: 'Clipped by an express tram',
      barrier_low: 'Tripped over a road barrier',
      barrier_high: 'Struck an overhead gate beam',
      scaffolding: 'Ran into construction scaffolding',
      delivery_cart: 'Crashed into a delivery cart',
      collapsing_sign: 'Hit by a falling neon sign',
    };
    const reason = reasonMap[obs.kind] ?? 'Impact hazard';

    const isSideGraze = obs.kind === 'tram' && Math.abs(this.player.x - obs.mesh.position.x) > obs.halfWidth * 0.72;
    if (obs.kind === 'tram' && !isSideGraze) {
      this.triggerGameOver(reason);
      return;
    }

    this.stumbles += 1;
    this.stumbleDecayTimer = WORLD_CONFIG.STUMBLE_RESET_TIME;
    if (this.stumbles >= WORLD_CONFIG.MAX_STUMBLES) {
      this.triggerGameOver(reason);
      return;
    }

    this.player.triggerStumble();
    this.audio.playStumble();
    this.effects.emitSparks(this.player.x, this.player.y + 0.9, 0, 10, false);
    if (this.settings.cameraShake) this.camShake = Math.max(this.camShake, 0.34);
    this.emitHud();
  }

  private triggerGameOver(reason: string): void {
    this.mode = 'gameover';
    this.deathReason = reason;
    this.player.triggerCrash();
    this.audio.playCrash();
    this.effects.emitCrashBurst(this.player.x, this.player.y, 0);
    if (this.settings.cameraShake) this.camShake = 0.68;
    this.save.recordRun(this.score, this.distance, this.coins);
    this.emitHud();
  }

  private switchRoute(route: RouteType): void {
    this.track.setRoute(route);
    const meta = ROUTE_META[route];
    this.camTargetColor.setHex(meta.fogColor);
    this.routePrompt = `ENTERING ${meta.label.toUpperCase()} — ${meta.subtitle.toUpperCase()}`;
    this.routePromptTimer = 3.2;
    this.audio.playRouteShift();
    this.emitHud();
  }

  private updateCamera(dt: number, speed: number): void {
    const speedFactor = THREE.MathUtils.clamp((speed - WORLD_CONFIG.BASE_SPEED) / (WORLD_CONFIG.MAX_SPEED - WORLD_CONFIG.BASE_SPEED), 0, 1);
    const nearKick = this.nearMissSlowMoTimer > 0 ? 5.5 : 0;
    const targetFov = 58 + speedFactor * 15 + nearKick;
    this.camCurrentFov = THREE.MathUtils.lerp(this.camCurrentFov, targetFov, Math.min(1, dt * 5));
    if (Math.abs(this.camera.fov - this.camCurrentFov) > 0.02) {
      this.camera.fov = this.camCurrentFov;
      this.camera.updateProjectionMatrix();
    }

    let shakeX = 0;
    let shakeY = 0;
    if (this.camShake > 0.001) {
      this.camShake = Math.max(0, this.camShake - dt * 2.1);
      if (this.settings.cameraShake) {
        shakeX = (Math.random() - 0.5) * this.camShake;
        shakeY = (Math.random() - 0.5) * this.camShake * 0.8;
      }
    }

    if (this.mode === 'menu') {
      const sway = Math.sin(this.elapsed * 0.45) * 1.45;
      this.camera.position.set(sway, 3.6, 7.6);
      this.camera.lookAt(0, 1.95, -14);
      this.camera.rotation.z = sway * 0.014;
      return;
    }

    const desiredX = this.player.x * 0.72 + shakeX;
    const desiredY = Math.max(4.4, this.player.y * 0.52 + 4.85) + shakeY;
    const desiredZ = 9.2 + speedFactor * 0.85;

    const camAlpha = 1 - Math.exp(-9.5 * dt);
    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, desiredX, camAlpha);
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, desiredY, camAlpha);
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, desiredZ, camAlpha);

    this.camera.lookAt(this.player.x * 0.42, this.player.y * 0.4 + 1.65, -15);
    this.camera.rotation.z = THREE.MathUtils.lerp(this.camera.rotation.z, this.player.getLeanAngle() * -0.18, Math.min(1, dt * 10));
  }

  private emitHud(): void {
    const saved = this.save.getData();
    this.onHud({
      mode: this.mode,
      score: Math.floor(this.score),
      distance: Math.floor(this.distance),
      coins: this.coins,
      speed: Math.round(this.speed),
      route: this.track.getRoute(),
      nextRouteIn: Math.max(0, Math.ceil(this.routeTimer)),
      action: this.player.action,
      stumbles: this.stumbles,
      maxStumbles: WORLD_CONFIG.MAX_STUMBLES,
      highScore: Math.max(saved.highScore, Math.floor(this.score)),
      bestDistance: Math.max(saved.bestDistance, Math.floor(this.distance)),
      totalCoins: saved.totalCoins,
      deathReason: this.deathReason,
      routePrompt: this.routePrompt,
      nearMissBanner: this.nearMissBanner,
    });
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDownBound);
    window.removeEventListener('pointermove', this.handlePointerMoveBound);
    window.removeEventListener('pointerup', this.handlePointerUpBound);
    window.removeEventListener('pointercancel', this.handlePointerUpBound);
    document.removeEventListener('visibilitychange', this.handleVisibilityBound);

    if (this.csm) this.csm.dispose();
    if (this.initialized) {
      this.player.dispose();
      this.track.dispose();
      this.obstacles.dispose();
      this.worldEnv.dispose();
      this.post.dispose();
      this.materials.dispose();
    }
    this.effects.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
