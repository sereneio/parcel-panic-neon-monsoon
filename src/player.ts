import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { WORLD_CONFIG, type LaneIndex, type PlayerAction } from './types';
import type { MaterialLibrary } from './materials';

export interface PlayerBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/**
 * Stylized articulated bevelled courier ("Kira", original character).
 * Uses RoundedBoxGeometry for crisp edge highlights under HDRI monsoon lighting
 * and PBR Kestrel Express shipping parcel backpack.
 */
export class PlayerController {
  readonly group = new THREE.Group();
  private readonly rig = new THREE.Group();
  private readonly torso: THREE.Group;
  private readonly head: THREE.Group;
  private readonly parcel: THREE.Mesh;
  private readonly leftArm: THREE.Group;
  private readonly rightArm: THREE.Group;
  private readonly leftLeg: THREE.Group;
  private readonly rightLeg: THREE.Group;
  private readonly shadowBlob: THREE.Mesh;

  // Logical state
  lane: LaneIndex = 0;
  targetX = 0;
  x = 0;
  y = 0;
  vy = 0;
  laneVel = 0;
  action: PlayerAction = 'running';

  // Timers
  private groundY = 0;
  private isGrounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private slideTimer = 0;
  private slideHeld = false;
  private stumbleTimer = 0;
  private invulnTimer = 0;
  private runCycle = 0;
  private leanAngle = 0;
  private ziplineHeight: number = WORLD_CONFIG.ZIPLINE_HEIGHT;
  private activeSpecialLock = false;
  private specialRelatchCooldown = 0;

  // Events raised during step for audio/camera/particles
  justLandedIntensity = 0;
  justJumped = false;
  justSlid = false;
  justSwitchedLane = false;

  constructor(lib: MaterialLibrary) {
    this.group.name = 'player_courier';

    const shadowGeo = new THREE.CircleGeometry(0.68, 20);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x03070b,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    this.shadowBlob = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.position.y = 0.03;
    this.group.add(this.shadowBlob);

    this.group.add(this.rig);

    // Rain-slicked technical fabric PBR materials
    const jacketMat = new THREE.MeshStandardMaterial({
      color: 0x168d99,
      roughness: 0.28,
      metalness: 0.22,
      envMapIntensity: 1.3,
    });
    const jacketTrimMat = new THREE.MeshStandardMaterial({
      color: 0xff8b36,
      roughness: 0.26,
      metalness: 0.35,
      emissive: 0xff5a18,
      emissiveIntensity: 0.75,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: 0x1b2631,
      roughness: 0.62,
      metalness: 0.1,
    });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xca9272, roughness: 0.58 });
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x45fff2,
      emissive: 0x1ef0e2,
      emissiveIntensity: 1.65,
      roughness: 0.12,
      metalness: 0.8,
    });
    const parcelMat = new THREE.MeshStandardMaterial({
      map: lib.parcel.map,
      normalMap: lib.parcel.normalMap,
      roughnessMap: lib.parcel.roughnessMap,
      roughness: 0.82,
      metalness: 0.04,
    });
    const strapMat = new THREE.MeshStandardMaterial({
      color: 0x111a22,
      roughness: 0.45,
      metalness: 0.45,
    });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0xe6edf2, roughness: 0.35, metalness: 0.1 });
    const soleGlowMat = new THREE.MeshStandardMaterial({
      color: 0x3ef0e4,
      emissive: 0x20d6cc,
      emissiveIntensity: 1.4,
      roughness: 0.25,
    });

    // Torso pivot
    this.torso = new THREE.Group();
    this.torso.position.y = 1.06;
    this.rig.add(this.torso);

    const chest = new THREE.Mesh(new RoundedBoxGeometry(0.58, 0.66, 0.34, 3, 0.08), jacketMat);
    chest.position.y = 0.15;
    chest.castShadow = true;
    chest.receiveShadow = true;
    this.torso.add(chest);

    const collar = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.14, 0.36, 2, 0.04), strapMat);
    collar.position.y = 0.44;
    this.torso.add(collar);

    const shoulderBand = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.09, 0.37, 2, 0.03), jacketTrimMat);
    shoulderBand.position.y = 0.32;
    this.torso.add(shoulderBand);

    // Bevelled Kestrel Express parcel backpack with straps & glowing telemetry LED
    this.parcel = new THREE.Mesh(new RoundedBoxGeometry(0.54, 0.5, 0.38, 3, 0.055), parcelMat);
    this.parcel.position.set(0, 0.18, 0.34);
    this.parcel.castShadow = true;
    this.parcel.receiveShadow = true;
    this.torso.add(this.parcel);

    const strapL = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.62, 0.46, 2, 0.02), strapMat);
    strapL.position.set(-0.18, 0.2, 0.14);
    this.torso.add(strapL);
    const strapR = strapL.clone();
    strapR.position.x = 0.18;
    this.torso.add(strapR);

    const beacon = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.06, 0.05, 2, 0.015), visorMat);
    beacon.position.set(0.08, 0.36, 0.54);
    this.torso.add(beacon);

    const tailBar = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.05, 0.04, 2, 0.01), jacketTrimMat);
    tailBar.position.set(0, 0.02, 0.54);
    this.torso.add(tailBar);

    // Head with rounded aerodynamic courier helmet & glowing cyan wrap-visor
    this.head = new THREE.Group();
    this.head.position.set(0, 0.63, -0.02);
    this.torso.add(this.head);

    const skull = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.32, 0.32, 3, 0.08), skinMat);
    skull.castShadow = true;
    this.head.add(skull);

    const helmet = new THREE.Mesh(new RoundedBoxGeometry(0.39, 0.24, 0.42, 4, 0.09), jacketMat);
    helmet.position.set(0, 0.11, 0.01);
    helmet.castShadow = true;
    this.head.add(helmet);

    const helmetFin = new THREE.Mesh(new RoundedBoxGeometry(0.07, 0.08, 0.32, 2, 0.025), jacketTrimMat);
    helmetFin.position.set(0, 0.22, 0.06);
    this.head.add(helmetFin);

    const visor = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.12, 0.14, 3, 0.04), visorMat);
    visor.position.set(0, 0.02, -0.15);
    this.head.add(visor);

    // Arms with bevelled pads
    this.leftArm = new THREE.Group();
    this.leftArm.position.set(-0.37, 0.36, 0);
    const lUpper = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.52, 0.17, 2, 0.05), jacketMat);
    lUpper.position.y = -0.22;
    lUpper.castShadow = true;
    this.leftArm.add(lUpper);
    const lCuff = new THREE.Mesh(new RoundedBoxGeometry(0.175, 0.06, 0.185, 2, 0.02), jacketTrimMat);
    lCuff.position.y = -0.39;
    this.leftArm.add(lCuff);
    const lGlove = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.13, 0.16, 2, 0.04), strapMat);
    lGlove.position.y = -0.49;
    this.leftArm.add(lGlove);
    this.torso.add(this.leftArm);

    this.rightArm = new THREE.Group();
    this.rightArm.position.set(0.37, 0.36, 0);
    const rUpper = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.52, 0.17, 2, 0.05), jacketMat);
    rUpper.position.y = -0.22;
    rUpper.castShadow = true;
    this.rightArm.add(rUpper);
    const rCuff = new THREE.Mesh(new RoundedBoxGeometry(0.175, 0.06, 0.185, 2, 0.02), jacketTrimMat);
    rCuff.position.y = -0.39;
    this.rightArm.add(rCuff);
    const rGlove = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.13, 0.16, 2, 0.04), strapMat);
    rGlove.position.y = -0.49;
    this.rightArm.add(rGlove);
    this.torso.add(this.rightArm);

    // Legs with knee guards & LED-soled runner sneakers
    this.leftLeg = new THREE.Group();
    this.leftLeg.position.set(-0.16, 0.88, 0);
    const lThigh = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.68, 0.21, 2, 0.055), pantsMat);
    lThigh.position.y = -0.34;
    lThigh.castShadow = true;
    this.leftLeg.add(lThigh);
    const lKnee = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.14, 0.08, 2, 0.02), strapMat);
    lKnee.position.set(0, -0.36, -0.1);
    this.leftLeg.add(lKnee);
    const lBoot = new THREE.Mesh(new RoundedBoxGeometry(0.21, 0.17, 0.33, 2, 0.05), bootMat);
    lBoot.position.set(0, -0.78, -0.05);
    lBoot.castShadow = true;
    this.leftLeg.add(lBoot);
    const lSole = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.045, 0.34, 1, 0.015), soleGlowMat);
    lSole.position.set(0, -0.855, -0.05);
    this.leftLeg.add(lSole);
    this.rig.add(this.leftLeg);

    this.rightLeg = new THREE.Group();
    this.rightLeg.position.set(0.16, 0.88, 0);
    const rThigh = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.68, 0.21, 2, 0.055), pantsMat);
    rThigh.position.y = -0.34;
    rThigh.castShadow = true;
    this.rightLeg.add(rThigh);
    const rKnee = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.14, 0.08, 2, 0.02), strapMat);
    rKnee.position.set(0, -0.36, -0.1);
    this.rightLeg.add(rKnee);
    const rBoot = new THREE.Mesh(new RoundedBoxGeometry(0.21, 0.17, 0.33, 2, 0.05), bootMat);
    rBoot.position.set(0, -0.78, -0.05);
    rBoot.castShadow = true;
    this.rightLeg.add(rBoot);
    const rSole = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.045, 0.34, 1, 0.015), soleGlowMat);
    rSole.position.set(0, -0.855, -0.05);
    this.rightLeg.add(rSole);
    this.rig.add(this.rightLeg);
  }

  reset(): void {
    this.lane = 0;
    this.targetX = 0;
    this.x = 0;
    this.y = 0;
    this.vy = 0;
    this.laneVel = 0;
    this.groundY = 0;
    this.isGrounded = true;
    this.coyoteTimer = WORLD_CONFIG.COYOTE_TIME;
    this.jumpBufferTimer = 0;
    this.slideTimer = 0;
    this.slideHeld = false;
    this.stumbleTimer = 0;
    this.invulnTimer = 0;
    this.runCycle = 0;
    this.leanAngle = 0;
    this.activeSpecialLock = false;
    this.specialRelatchCooldown = 0;
    this.action = 'running';
    this.group.position.set(0, 0, 0);
    this.rig.visible = true;
    this.rig.position.set(0, 0, 0);
    this.rig.rotation.set(0, 0, 0);
    this.rig.scale.set(1, 1, 1);
    this.leftArm.rotation.set(0, 0, 0);
    this.rightArm.rotation.set(0, 0, 0);
    this.leftLeg.rotation.set(0, 0, 0);
    this.rightLeg.rotation.set(0, 0, 0);
  }

  canLatchSpecial(): boolean {
    return this.specialRelatchCooldown <= 0 && this.action !== 'crashed';
  }

  moveLane(delta: -1 | 1): void {
    if (this.action === 'crashed' || this.action === 'ziplining') return;
    const nextLane = Math.max(-1, Math.min(1, this.lane + delta)) as LaneIndex;
    if (nextLane !== this.lane) {
      this.lane = nextLane;
      this.targetX = nextLane * WORLD_CONFIG.LANE_WIDTH;
      this.justSwitchedLane = true;
      if (this.action === 'wallrunning_left' || this.action === 'wallrunning_right') {
        this.releaseSpecial(true);
        this.vy = 7.8;
        this.action = 'jumping';
      }
    }
  }

  requestJump(): void {
    if (this.action === 'crashed') return;
    if (this.action === 'ziplining') {
      this.releaseSpecial(true);
      this.vy = WORLD_CONFIG.JUMP_VELOCITY * 0.72;
      this.action = 'jumping';
      this.isGrounded = false;
      this.coyoteTimer = 0;
      this.justJumped = true;
      return;
    }
    if (this.action === 'wallrunning_left' || this.action === 'wallrunning_right' || this.action === 'grinding') {
      this.releaseSpecial(true);
      this.vy = WORLD_CONFIG.JUMP_VELOCITY * 0.96;
      this.action = 'jumping';
      this.isGrounded = false;
      this.coyoteTimer = 0;
      this.justJumped = true;
      return;
    }
    this.jumpBufferTimer = WORLD_CONFIG.JUMP_BUFFER_TIME;
  }

  requestSlide(held: boolean = false): void {
    if (this.action === 'crashed') return;
    this.slideHeld = held;

    if (this.action === 'ziplining' || this.action === 'wallrunning_left' || this.action === 'wallrunning_right' || this.action === 'grinding') {
      this.releaseSpecial(true);
      this.vy = WORLD_CONFIG.FAST_FALL_VELOCITY * 0.65;
      this.action = 'falling';
      this.slideTimer = WORLD_CONFIG.SLIDE_DURATION;
      return;
    }

    if (!this.isGrounded) {
      this.vy = Math.min(this.vy, WORLD_CONFIG.FAST_FALL_VELOCITY);
      this.slideTimer = WORLD_CONFIG.SLIDE_DURATION;
      this.action = 'falling';
      return;
    }

    if (this.action !== 'sliding') {
      this.justSlid = true;
    }
    this.action = 'sliding';
    this.slideTimer = WORLD_CONFIG.SLIDE_DURATION;
  }

  releaseSlide(): void {
    this.slideHeld = false;
  }

  enterGrind(railY: number): void {
    this.activeSpecialLock = true;
    this.y = railY;
    this.vy = 0;
    this.groundY = railY;
    this.isGrounded = true;
    this.slideTimer = 0;
    this.action = 'grinding';
  }

  enterWallRun(side: 'left' | 'right', wallY: number): void {
    this.activeSpecialLock = true;
    this.y = Math.max(this.y, wallY);
    this.vy = 0;
    this.groundY = wallY;
    this.isGrounded = true;
    this.slideTimer = 0;
    this.action = side === 'left' ? 'wallrunning_left' : 'wallrunning_right';
  }

  enterZipline(cableY: number): void {
    this.activeSpecialLock = true;
    this.ziplineHeight = cableY;
    this.y = cableY - 1.95;
    this.vy = 0;
    this.isGrounded = false;
    this.slideTimer = 0;
    this.action = 'ziplining';
  }

  releaseSpecial(applyCooldown: boolean = false): void {
    if (applyCooldown) {
      this.specialRelatchCooldown = WORLD_CONFIG.SPECIAL_RELATCH_COOLDOWN;
    }
    if (!this.activeSpecialLock) return;
    this.activeSpecialLock = false;
    this.groundY = 0;
    if (this.action === 'grinding' || this.action === 'wallrunning_left' || this.action === 'wallrunning_right' || this.action === 'ziplining') {
      this.isGrounded = false;
      this.action = 'falling';
    }
  }

  setDynamicGround(height: number): void {
    this.groundY = height;
  }

  triggerStumble(): boolean {
    if (this.invulnTimer > 0 || this.action === 'crashed') return false;
    this.stumbleTimer = WORLD_CONFIG.STUMBLE_DURATION;
    this.invulnTimer = 1.25;
    this.action = 'stumbling';
    this.activeSpecialLock = false;
    this.specialRelatchCooldown = WORLD_CONFIG.SPECIAL_RELATCH_COOLDOWN;
    this.groundY = 0;
    return true;
  }

  triggerCrash(): void {
    this.action = 'crashed';
    this.activeSpecialLock = false;
    this.invulnTimer = 0;
    this.vy = 0;
    this.rig.visible = true;
    this.rig.position.x = 0;
  }

  isInvulnerable(): boolean {
    return this.invulnTimer > 0;
  }

  isSliding(): boolean {
    return this.action === 'sliding';
  }

  isSpecialActive(): boolean {
    return this.activeSpecialLock;
  }

  getCollisionBox(): PlayerBox {
    const sliding = this.action === 'sliding';
    const halfWidth = 0.34;
    const height = sliding ? 0.88 : this.action === 'ziplining' ? 1.85 : 1.72;
    const halfDepth = 0.32;
    return {
      minX: this.x - halfWidth,
      maxX: this.x + halfWidth,
      minY: this.y,
      maxY: this.y + height,
      minZ: -halfDepth,
      maxZ: halfDepth,
    };
  }

  update(dt: number, speed: number, isPlaying: boolean): void {
    this.justLandedIntensity = 0;
    this.justJumped = false;
    this.justSlid = false;
    this.justSwitchedLane = false;

    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    }
    if (this.specialRelatchCooldown > 0) {
      this.specialRelatchCooldown = Math.max(0, this.specialRelatchCooldown - dt);
    }

    if (!isPlaying && this.action !== 'crashed') {
      this.runCycle += dt * 5.8;
      this.x = THREE.MathUtils.lerp(this.x, 0, Math.min(1, dt * 6));
      this.group.position.set(this.x, 0, 0);
      this.animatePose(dt, 10);
      return;
    }

    if (this.action === 'crashed') {
      this.rig.visible = true;
      this.rig.rotation.x = THREE.MathUtils.lerp(this.rig.rotation.x, -1.25, Math.min(1, dt * 9));
      this.rig.position.y = THREE.MathUtils.lerp(this.rig.position.y, 0.28, Math.min(1, dt * 9));
      this.shadowBlob.scale.setScalar(1.3);
      return;
    }

    const prevX = this.x;
    const lerpAlpha = 1 - Math.exp(-WORLD_CONFIG.LANE_SWITCH_SPEED * dt);
    this.x = THREE.MathUtils.lerp(this.x, this.targetX, lerpAlpha);
    this.laneVel = dt > 0.0001 ? (this.x - prevX) / dt : 0;

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }
    if (this.isGrounded && !this.activeSpecialLock) {
      this.coyoteTimer = WORLD_CONFIG.COYOTE_TIME;
    } else if (!this.activeSpecialLock) {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.stumbleTimer > 0) {
      this.stumbleTimer = Math.max(0, this.stumbleTimer - dt);
      if (this.stumbleTimer === 0 && this.action === 'stumbling') {
        this.action = this.isGrounded ? 'running' : 'falling';
      }
    }

    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.vy = WORLD_CONFIG.JUMP_VELOCITY;
      this.isGrounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.slideTimer = 0;
      this.action = 'jumping';
      this.justJumped = true;
    }

    if (this.action === 'ziplining') {
      this.y = this.ziplineHeight - 1.95;
      this.vy = 0;
    } else if (this.action === 'grinding' || this.action === 'wallrunning_left' || this.action === 'wallrunning_right') {
      this.y = this.groundY;
      this.vy = 0;
    } else {
      if (!this.isGrounded || this.y > this.groundY) {
        this.isGrounded = false;
        // Velocity-Verlet midpoint integration with snappy descent gravity
        const g = this.vy < 0 ? WORLD_CONFIG.GRAVITY * WORLD_CONFIG.FALL_GRAVITY_MULT : WORLD_CONFIG.GRAVITY;
        const prevVy = this.vy;
        this.vy -= g * dt;
        this.y += 0.5 * (prevVy + this.vy) * dt;
        if (this.y <= this.groundY) {
          const impact = Math.abs(this.vy) / 18;
          this.y = this.groundY;
          this.vy = 0;
          this.isGrounded = true;
          this.justLandedIntensity = Math.min(1.5, Math.max(0.25, impact));
          if (this.slideTimer > 0) {
            this.action = 'sliding';
            this.justSlid = true;
          } else if (this.action !== 'stumbling') {
            this.action = 'running';
          }
        } else {
          this.action = this.vy > 0 ? 'jumping' : 'falling';
        }
      }
    }

    if (this.action === 'sliding') {
      if (!this.slideHeld) {
        this.slideTimer = Math.max(0, this.slideTimer - dt);
      }
      if (this.slideTimer <= 0 && !this.slideHeld) {
        this.action = 'running';
      }
    } else if (this.slideTimer > 0 && this.isGrounded) {
      this.slideTimer = Math.max(0, this.slideTimer - dt);
    }

    this.runCycle += dt * (speed * 0.62);
    this.group.position.set(this.x, this.y, 0);
    this.shadowBlob.position.y = Math.max(0.03, -this.y + 0.03);
    const heightRatio = Math.max(0.32, 1 - Math.max(0, this.y) * 0.14);
    this.shadowBlob.scale.setScalar(heightRatio);

    this.animatePose(dt, speed);
  }

  private animatePose(dt: number, speed: number): void {
    const smooth = Math.min(1, dt * 16);
    const targetLean = THREE.MathUtils.clamp(-this.laneVel * 0.028, -0.3, 0.3);
    this.leanAngle = THREE.MathUtils.lerp(this.leanAngle, targetLean, smooth);

    const blinkHide = this.invulnTimer > 0 && Math.floor(this.invulnTimer * 18) % 2 === 0;
    this.rig.visible = !blinkHide;

    if (this.action === 'wallrunning_left' || this.action === 'wallrunning_right') {
      const sideSign = this.action === 'wallrunning_left' ? -1 : 1;
      const tilt = sideSign * 0.48;
      // Visually tuck closer to the glowing grip panel along the outer edge of the lane
      this.rig.position.x = THREE.MathUtils.lerp(this.rig.position.x, sideSign * 0.85, smooth);
      this.rig.position.y = THREE.MathUtils.lerp(this.rig.position.y, 0.07 * Math.sin(this.runCycle * 1.3), smooth);
      this.rig.rotation.x = THREE.MathUtils.lerp(this.rig.rotation.x, -0.2, smooth);
      this.rig.rotation.z = THREE.MathUtils.lerp(this.rig.rotation.z, tilt, smooth);
      this.leftLeg.rotation.x = Math.sin(this.runCycle * 1.2) * 0.9;
      this.rightLeg.rotation.x = -Math.sin(this.runCycle * 1.2) * 0.9;
      this.leftArm.rotation.x = -Math.sin(this.runCycle * 1.2) * 0.65;
      this.rightArm.rotation.x = Math.sin(this.runCycle * 1.2) * 0.65;
      this.leftArm.rotation.z = THREE.MathUtils.lerp(this.leftArm.rotation.z, 0, smooth);
      this.rightArm.rotation.z = THREE.MathUtils.lerp(this.rightArm.rotation.z, 0, smooth);
      return;
    }

    this.rig.position.x = THREE.MathUtils.lerp(this.rig.position.x, 0, smooth);

    if (this.action === 'sliding') {
      this.rig.position.y = THREE.MathUtils.lerp(this.rig.position.y, -0.45, smooth);
      this.rig.rotation.x = THREE.MathUtils.lerp(this.rig.rotation.x, 0.92, smooth);
      this.rig.rotation.z = THREE.MathUtils.lerp(this.rig.rotation.z, this.leanAngle * 0.7, smooth);
      this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, -1.25, smooth);
      this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, -0.45, smooth);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, -0.6, smooth);
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, 0.5, smooth);
      this.leftArm.rotation.z = THREE.MathUtils.lerp(this.leftArm.rotation.z, 0, smooth);
      this.rightArm.rotation.z = THREE.MathUtils.lerp(this.rightArm.rotation.z, 0, smooth);
      return;
    }

    if (this.action === 'ziplining') {
      this.rig.position.y = THREE.MathUtils.lerp(this.rig.position.y, 0, smooth);
      this.rig.rotation.x = THREE.MathUtils.lerp(this.rig.rotation.x, 0.14 + Math.sin(this.runCycle * 0.35) * 0.04, smooth);
      this.rig.rotation.z = THREE.MathUtils.lerp(this.rig.rotation.z, Math.sin(this.runCycle * 0.5) * 0.07, smooth);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, -2.75, smooth);
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, -2.75, smooth);
      this.leftArm.rotation.z = THREE.MathUtils.lerp(this.leftArm.rotation.z, 0, smooth);
      this.rightArm.rotation.z = THREE.MathUtils.lerp(this.rightArm.rotation.z, 0, smooth);
      this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, 0.35, smooth);
      this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, 0.22, smooth);
      return;
    }

    if (this.action === 'grinding') {
      this.rig.position.y = THREE.MathUtils.lerp(this.rig.position.y, 0.06, smooth);
      this.rig.rotation.x = THREE.MathUtils.lerp(this.rig.rotation.x, -0.18, smooth);
      this.rig.rotation.z = THREE.MathUtils.lerp(this.rig.rotation.z, this.leanAngle + Math.sin(this.runCycle * 0.8) * 0.08, smooth);
      this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, 0.45, smooth);
      this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, -0.45, smooth);
      this.leftArm.rotation.z = THREE.MathUtils.lerp(this.leftArm.rotation.z, -0.85, smooth);
      this.rightArm.rotation.z = THREE.MathUtils.lerp(this.rightArm.rotation.z, 0.85, smooth);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, 0, smooth);
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, 0, smooth);
      return;
    }

    if (this.action === 'jumping' || this.action === 'falling') {
      const pitch = this.action === 'jumping' ? -0.16 : 0.14;
      this.rig.position.y = THREE.MathUtils.lerp(this.rig.position.y, 0, smooth);
      this.rig.rotation.x = THREE.MathUtils.lerp(this.rig.rotation.x, pitch, smooth);
      this.rig.rotation.z = THREE.MathUtils.lerp(this.rig.rotation.z, this.leanAngle, smooth);
      this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, -0.58, smooth);
      this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, 0.48, smooth);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, -0.8, smooth);
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, 0.48, smooth);
      this.leftArm.rotation.z = THREE.MathUtils.lerp(this.leftArm.rotation.z, 0, smooth);
      this.rightArm.rotation.z = THREE.MathUtils.lerp(this.rightArm.rotation.z, 0, smooth);
      return;
    }

    const stride = Math.sin(this.runCycle);
    const bounce = Math.abs(Math.cos(this.runCycle)) * 0.085;
    const speedLean = THREE.MathUtils.clamp(-0.12 - (speed - WORLD_CONFIG.BASE_SPEED) * 0.008, -0.28, -0.1);
    this.rig.position.y = THREE.MathUtils.lerp(this.rig.position.y, bounce, smooth);
    this.rig.rotation.x = THREE.MathUtils.lerp(this.rig.rotation.x, speedLean, smooth);
    this.rig.rotation.z = THREE.MathUtils.lerp(this.rig.rotation.z, this.leanAngle, smooth);
    this.leftLeg.rotation.x = stride * 0.88;
    this.rightLeg.rotation.x = -stride * 0.88;
    this.leftArm.rotation.x = -stride * 0.72;
    this.rightArm.rotation.x = stride * 0.72;
    this.leftArm.rotation.z = THREE.MathUtils.lerp(this.leftArm.rotation.z, 0.12, smooth);
    this.rightArm.rotation.z = THREE.MathUtils.lerp(this.rightArm.rotation.z, -0.12, smooth);
    this.parcel.rotation.z = Math.sin(this.runCycle) * 0.04;
  }

  getLeanAngle(): number {
    return this.leanAngle;
  }

  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
  }
}
