import * as THREE from 'three';

interface Particle {
  active: boolean;
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  gravity: number;
  kind: 'default' | 'steam' | 'streak';
}

const MAX_PARTICLES = 220;

/**
 * Pooled particle engine for Phase 3/4 polish:
 * - Elongated hot-amber grind & wall-run sparks
 * - High-velocity puddle splash sheets & droplets
 * - Landing mist / dust puffs
 * - Coin sparkle bursts
 * - Near-miss peripheral speed streaks
 * - Rising billowing sidewalk steam plumes
 * - Crash debris
 */
export class EffectsPool {
  readonly group = new THREE.Group();
  private readonly particles: Particle[] = [];
  private readonly boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly softSphereGeo = new THREE.IcosahedronGeometry(0.5, 1);

  private readonly dustMat = new THREE.MeshBasicMaterial({ color: 0xb4ccd8, transparent: true, opacity: 0.42, depthWrite: false });
  private readonly steamMat = new THREE.MeshBasicMaterial({ color: 0x8cc2cf, transparent: true, opacity: 0.16, depthWrite: false });
  private readonly splashMat = new THREE.MeshBasicMaterial({ color: 0x62eff7, transparent: true, opacity: 0.78, depthWrite: false });
  private readonly sparkMat = new THREE.MeshBasicMaterial({ color: 0xffc95e, transparent: true, opacity: 0.98 });
  private readonly cyanSparkMat = new THREE.MeshBasicMaterial({ color: 0x4ef7eb, transparent: true, opacity: 0.95 });
  private readonly coinMat = new THREE.MeshBasicMaterial({ color: 0xffd564, transparent: true, opacity: 0.98 });
  private readonly crashMat = new THREE.MeshBasicMaterial({ color: 0xff6b3d, transparent: true, opacity: 0.95 });
  private readonly streakMat = new THREE.MeshBasicMaterial({ color: 0xc2f8ff, transparent: true, opacity: 0.46, depthWrite: false });

  constructor() {
    this.group.name = 'effects_pool';
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const mesh = new THREE.Mesh(this.boxGeo, this.dustMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.particles.push({
        active: false,
        mesh,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.4,
        scaleX: 0.14,
        scaleY: 0.14,
        scaleZ: 0.14,
        gravity: 16,
        kind: 'default',
      });
    }
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    sx: number,
    sy: number,
    sz: number,
    life: number,
    gravity: number,
    material: THREE.MeshBasicMaterial,
    useSphere = false,
    kind: Particle['kind'] = 'default',
  ): void {
    const slot = this.particles.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.life = life;
    slot.scaleX = sx;
    slot.scaleY = sy;
    slot.scaleZ = sz;
    slot.gravity = gravity;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.kind = kind;
    slot.mesh.geometry = useSphere ? this.softSphereGeo : this.boxGeo;
    slot.mesh.material = material;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.set(sx, sy, sz);
    slot.mesh.rotation.set(0, 0, 0);
    slot.mesh.visible = true;
  }

  emitDust(x: number, y: number, z: number, count: number = 7): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 1.6 + Math.random() * 2.2;
      const sz = 0.28 + Math.random() * 0.22;
      this.spawn(
        x + Math.cos(angle) * 0.28,
        y + 0.12,
        z + Math.sin(angle) * 0.28,
        Math.cos(angle) * spd,
        1.1 + Math.random() * 1.4,
        2.5 + Math.random() * 2.2,
        sz,
        sz * 0.85,
        sz,
        0.34 + Math.random() * 0.18,
        2.2,
        this.dustMat,
        true,
      );
    }
  }

  emitSteam(x: number, y: number, z: number): void {
    const sz = 0.9 + Math.random() * 0.8;
    this.spawn(
      x + (Math.random() - 0.5) * 0.6,
      y,
      z + (Math.random() - 0.5) * 0.6,
      (Math.random() - 0.5) * 0.8,
      2.2 + Math.random() * 1.4,
      1.2,
      sz,
      sz,
      sz,
      1.15 + Math.random() * 0.45,
      -0.8,
      this.steamMat,
      true,
      'steam',
    );
  }

  emitSplash(x: number, y: number, z: number, count: number = 14): void {
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 5.8;
      this.spawn(
        x + (Math.random() - 0.5) * 0.65,
        y + 0.1,
        z,
        spread,
        3.6 + Math.random() * 4.4,
        3 + Math.random() * 5.5,
        0.09,
        0.18 + Math.random() * 0.14,
        0.18,
        0.36 + Math.random() * 0.18,
        19,
        this.splashMat,
      );
    }
  }

  emitSparks(x: number, y: number, z: number, count: number = 4, cyan = false): void {
    for (let i = 0; i < count; i++) {
      this.spawn(
        x + (Math.random() - 0.5) * 0.18,
        y + 0.06,
        z + 0.15,
        (Math.random() - 0.5) * 4.5,
        1.5 + Math.random() * 3.4,
        7.5 + Math.random() * 7.5,
        0.045,
        0.045,
        0.48 + Math.random() * 0.38,
        0.16 + Math.random() * 0.14,
        14,
        cyan && i % 2 === 0 ? this.cyanSparkMat : this.sparkMat,
      );
    }
  }

  emitNearMissStreaks(playerX: number, playerY: number): void {
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.spawn(
        playerX + side * (1.2 + Math.random() * 2.2),
        playerY + 0.6 + Math.random() * 2.0,
        -6 - Math.random() * 4,
        side * 0.6,
        0,
        24 + Math.random() * 10,
        0.045,
        0.045,
        2.6 + Math.random() * 1.4,
        0.26,
        0,
        this.streakMat,
        false,
        'streak',
      );
    }
  }

  emitCoinBurst(x: number, y: number, z: number): void {
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8;
      this.spawn(
        x,
        y,
        z,
        Math.cos(a) * 3.2,
        2.0 + Math.sin(a) * 1.6,
        1.5 + Math.random() * 2,
        0.11,
        0.11,
        0.11,
        0.28 + Math.random() * 0.12,
        8,
        i % 2 === 0 ? this.coinMat : this.sparkMat,
      );
    }
  }

  emitCrashBurst(x: number, y: number, z: number): void {
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.8 + Math.random() * 7.2;
      this.spawn(
        x,
        y + 0.7,
        z,
        Math.cos(a) * spd,
        3.4 + Math.random() * 6.0,
        Math.sin(a) * spd + 2.0,
        0.12 + Math.random() * 0.14,
        0.12 + Math.random() * 0.14,
        0.16 + Math.random() * 0.2,
        0.5 + Math.random() * 0.35,
        16,
        i % 3 === 0 ? this.sparkMat : this.crashMat,
      );
    }
  }

  update(dt: number, worldSpeed: number = 0): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const norm = p.age / p.life;
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += (p.vz + (p.kind === 'steam' ? worldSpeed * 0.85 : 0)) * dt;

      if (p.kind === 'steam') {
        const expand = 1 + norm * 2.1;
        p.mesh.scale.set(p.scaleX * expand, p.scaleY * expand, p.scaleZ * expand);
      } else if (p.kind === 'streak') {
        const fade = 1 - norm;
        p.mesh.scale.set(p.scaleX, p.scaleY, p.scaleZ * (0.5 + fade));
      } else {
        const t = 1 - norm;
        p.mesh.scale.set(
          Math.max(0.01, p.scaleX * t),
          Math.max(0.01, p.scaleY * t),
          Math.max(0.01, p.scaleZ * t),
        );
      }
    }
  }

  reset(): void {
    for (const p of this.particles) {
      p.active = false;
      p.mesh.visible = false;
    }
  }

  dispose(): void {
    this.boxGeo.dispose();
    this.softSphereGeo.dispose();
    this.dustMat.dispose();
    this.steamMat.dispose();
    this.splashMat.dispose();
    this.sparkMat.dispose();
    this.cyanSparkMat.dispose();
    this.coinMat.dispose();
    this.crashMat.dispose();
    this.streakMat.dispose();
  }
}
