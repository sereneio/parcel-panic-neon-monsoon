import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { WORLD_CONFIG, type QualityPreset, type RouteType } from './types';

interface Bird {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  angle: number;
  radius: number;
  height: number;
  speed: number;
  flapPhase: number;
  centerX: number;
  centerZ: number;
}

interface Ripple {
  mesh: THREE.Mesh;
  age: number;
  life: number;
}

/**
 * Persistent atmospheric world elements around the horizon:
 * - Multi-tier distant neon skyline with blinking aviation beacons
 * - Circling rooftop silhouette birds
 * - Monsoon rain streaks (LineSegments for 60 FPS even with 1600 drops)
 * - Wet asphalt rain ripple pings
 * - Optional planar Reflector under translucent road sheen on High quality
 */
export class WorldEnvironment {
  readonly group = new THREE.Group();
  private readonly skylineGroup = new THREE.Group();
  private readonly birdGroup = new THREE.Group();
  private readonly rainLines: THREE.LineSegments;
  private readonly rainPositions: Float32Array;
  private readonly rainSpeeds: Float32Array;
  private readonly rainCount: number;
  private readonly rainMat: THREE.LineBasicMaterial;
  private readonly birds: Bird[] = [];
  private readonly beacons: THREE.Mesh[] = [];
  private readonly ripples: Ripple[] = [];
  private readonly rippleGeo = new THREE.RingGeometry(0.08, 0.14, 16);
  private readonly rippleMat = new THREE.MeshBasicMaterial({
    color: 0x76e7f0,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });
  private reflector: Reflector | null = null;
  private readonly reflectorGeo: THREE.PlaneGeometry;

  private readonly skylineMat = new THREE.MeshBasicMaterial({ color: 0x091620 });
  private readonly beaconAmberMat = new THREE.MeshBasicMaterial({ color: 0xff8538 });
  private readonly beaconTealMat = new THREE.MeshBasicMaterial({ color: 0x3ef0e4 });
  private readonly birdMat = new THREE.MeshBasicMaterial({ color: 0x09121a, side: THREE.DoubleSide });

  constructor(quality: QualityPreset) {
    this.group.name = 'world_environment';
    this.reflectorGeo = new THREE.PlaneGeometry(WORLD_CONFIG.TRACK_WIDTH - 0.1, 130);

    this.buildSkyline();
    this.buildBirds();
    this.buildRipples();

    // Monsoon rain streaks
    this.rainCount = quality === 'low' ? 420 : quality === 'medium' ? 950 : 1500;
    this.rainPositions = new Float32Array(this.rainCount * 6);
    this.rainSpeeds = new Float32Array(this.rainCount);
    for (let i = 0; i < this.rainCount; i++) {
      this.resetDrop(i, true);
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0x9ce2ef,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.group.add(this.rainLines);

    this.setQuality(quality);
  }

  private buildSkyline(): void {
    this.skylineGroup.position.set(0, -10, -195);
    const towerCount = 26;
    for (let i = 0; i < towerCount; i++) {
      const spread = (i / (towerCount - 1) - 0.5) * 240;
      const distCenter = Math.abs(spread);
      const w = 10 + (i % 5) * 4.5;
      const h = 38 + ((i * 29) % 72) + (distCenter > 45 ? 16 : 0);
      const d = 14;
      const zOff = -((i * 17) % 35);

      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.skylineMat);
      mesh.position.set(spread, h * 0.5, zOff);
      this.skylineGroup.add(mesh);

      if (i % 3 === 0) {
        const antenna = new THREE.Mesh(new THREE.BoxGeometry(0.45, 9, 0.45), this.skylineMat);
        antenna.position.set(spread, h + 4.5, zOff);
        this.skylineGroup.add(antenna);

        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.65, 8, 8),
          i % 6 === 0 ? this.beaconTealMat : this.beaconAmberMat,
        );
        beacon.position.set(spread, h + 9.2, zOff);
        this.skylineGroup.add(beacon);
        this.beacons.push(beacon);
      }
    }
    this.group.add(this.skylineGroup);
  }

  private buildBirds(): void {
    const wingGeo = new THREE.PlaneGeometry(0.9, 0.24);
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      const leftWing = new THREE.Mesh(wingGeo, this.birdMat);
      leftWing.position.x = -0.42;
      leftWing.rotation.x = -Math.PI * 0.5;
      g.add(leftWing);

      const rightWing = new THREE.Mesh(wingGeo, this.birdMat);
      rightWing.position.x = 0.42;
      rightWing.rotation.x = -Math.PI * 0.5;
      g.add(rightWing);

      this.birdGroup.add(g);
      this.birds.push({
        group: g,
        leftWing,
        rightWing,
        angle: (i / 10) * Math.PI * 2,
        radius: 10 + (i % 4) * 5.5,
        height: 18 + (i % 3) * 4.5,
        speed: 0.42 + (i % 5) * 0.08,
        flapPhase: i * 0.9,
        centerX: (i % 2 === 0 ? -1 : 1) * 11,
        centerZ: -45 - (i % 4) * 18,
      });
    }
    this.group.add(this.birdGroup);
  }

  private buildRipples(): void {
    this.rippleGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 24; i++) {
      const mat = this.rippleMat.clone();
      const mesh = new THREE.Mesh(this.rippleGeo, mat);
      mesh.position.set((Math.random() - 0.5) * 9.5, 0.022, -Math.random() * 52 + 4);
      this.group.add(mesh);
      this.ripples.push({
        mesh,
        age: Math.random() * 0.8,
        life: 0.6 + Math.random() * 0.4,
      });
    }
  }

  private resetDrop(i: number, randomY: boolean): void {
    const x = (Math.random() - 0.5) * 32;
    const y = randomY ? Math.random() * 24 : 20 + Math.random() * 7;
    const z = -Math.random() * 68 + 14;
    const speed = 26 + Math.random() * 14;
    this.rainSpeeds[i] = speed;
    const base = i * 6;
    const len = 1.05 + (speed - 26) * 0.05;
    this.rainPositions[base] = x;
    this.rainPositions[base + 1] = y;
    this.rainPositions[base + 2] = z;
    this.rainPositions[base + 3] = x - 0.14;
    this.rainPositions[base + 4] = y - len;
    this.rainPositions[base + 5] = z + 0.52;
  }

  setQuality(quality: QualityPreset): void {
    if (quality === 'high') {
      if (!this.reflector) {
        this.reflector = new Reflector(this.reflectorGeo, {
          clipBias: 0.004,
          textureWidth: 512,
          textureHeight: 512,
          color: 0x3b4d5c,
        });
        this.reflector.rotation.x = -Math.PI / 2;
        this.reflector.position.set(0, -0.012, -48);
        this.group.add(this.reflector);
      }
      this.reflector.visible = true;
    } else if (this.reflector) {
      this.reflector.visible = false;
    }
  }

  update(dt: number, elapsed: number, worldSpeed: number, route: RouteType): void {
    // Softly hide rain/skyline/birds inside enclosed Metro Tunnel
    const isMetro = route === 'metro';
    this.skylineGroup.visible = !isMetro;
    this.birdGroup.visible = !isMetro;
    this.rainMat.opacity = THREE.MathUtils.lerp(this.rainMat.opacity, isMetro ? 0.04 : 0.22, Math.min(1, dt * 3));

    // Animate rain streaks with wind slant and forward runner rush
    const posAttr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.rainCount; i++) {
      const base = i * 6;
      const vy = this.rainSpeeds[i] * dt;
      const vz = worldSpeed * 0.65 * dt;
      this.rainPositions[base + 1] -= vy;
      this.rainPositions[base + 4] -= vy;
      this.rainPositions[base + 2] += vz;
      this.rainPositions[base + 5] += vz;
      if (this.rainPositions[base + 1] < -0.5 || this.rainPositions[base + 2] > 16) {
        this.resetDrop(i, false);
      }
    }
    posAttr.needsUpdate = true;

    // Expanding rain ripples on wet asphalt
    for (const r of this.ripples) {
      r.age += dt;
      r.mesh.position.z += worldSpeed * dt;
      if (r.age >= r.life || r.mesh.position.z > 8 || isMetro) {
        r.age = 0;
        r.mesh.position.set((Math.random() - 0.5) * 9.2, 0.024, -Math.random() * 48 - 4);
      }
      const t = r.age / r.life;
      r.mesh.scale.setScalar(0.5 + t * 2.8);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = isMetro ? 0 : (1 - t) * 0.34;
    }

    // Blink skyline aviation beacons
    for (let i = 0; i < this.beacons.length; i++) {
      const pulse = Math.sin(elapsed * 2.4 + i * 1.3) > 0.25;
      this.beacons[i].visible = pulse;
    }

    // Flap & circle rooftop birds
    if (!isMetro) {
      for (const b of this.birds) {
        b.angle += b.speed * dt;
        b.flapPhase += dt * 11;
        const flap = Math.sin(b.flapPhase) * 0.48;
        b.leftWing.rotation.y = flap;
        b.rightWing.rotation.y = -flap;
        b.group.position.set(
          b.centerX + Math.cos(b.angle) * b.radius,
          b.height + Math.sin(b.angle * 2) * 1.2,
          b.centerZ + Math.sin(b.angle) * (b.radius * 0.6),
        );
        b.group.rotation.y = -b.angle;
      }
    }
  }

  dispose(): void {
    this.rainLines.geometry.dispose();
    this.rainMat.dispose();
    this.reflectorGeo.dispose();
    if (this.reflector) {
      this.reflector.dispose();
    }
    this.rippleGeo.dispose();
    this.rippleMat.dispose();
    this.ripples.forEach((r) => (r.mesh.material as THREE.Material).dispose());
    this.skylineMat.dispose();
    this.beaconAmberMat.dispose();
    this.beaconTealMat.dispose();
    this.birdMat.dispose();
  }
}
