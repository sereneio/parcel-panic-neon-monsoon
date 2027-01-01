import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { WORLD_CONFIG, ROUTE_META, type LaneIndex, type ObstacleKind, type RouteType } from './types';
import { SeededRng } from './utils/rng';
import type { MaterialLibrary } from './materials';

export interface ActiveObstacle {
  id: number;
  kind: ObstacleKind;
  lane: LaneIndex;
  mesh: THREE.Group;
  z: number;
  halfWidth: number;
  halfLength: number;
  minY: number;
  maxY: number;
  moveSpeed: number;
  wallSide?: 'left' | 'right';
  triggered?: boolean;
  collapseProgress?: number;
  collapsePivot?: THREE.Group;
  gateRoutes?: [RouteType, RouteType, RouteType];
  passed?: boolean;
  hit?: boolean;
  nearMissAwarded?: boolean;
}

export interface ActiveCoin {
  mesh: THREE.Mesh;
  lane: LaneIndex;
  x: number;
  y: number;
  z: number;
  collected: boolean;
  phase: number;
}

function createGateLabelTexture(title: string, subtitle: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#09141d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, canvas.width, 16);
    ctx.fillRect(0, canvas.height - 10, canvas.width, 10);

    ctx.textAlign = 'center';
    ctx.shadowColor = accentHex;
    ctx.shadowBlur = 18;
    ctx.font = 'bold 54px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#f4f7fa';
    ctx.fillText(title, canvas.width / 2, 96);

    ctx.shadowBlur = 8;
    ctx.font = '700 26px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = accentHex;
    ctx.fillText(subtitle, canvas.width / 2, 146);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Upgraded bevelled PBR obstacle manager using RoundedBoxGeometry, ExtrudeGeometry,
 * brushed metal, chipped hazard textures, glowing neon signs, and Kestrel Express parcels.
 */
export class ObstacleManager {
  readonly group = new THREE.Group();
  readonly obstacles: ActiveObstacle[] = [];
  readonly coins: ActiveCoin[] = [];
  private nextId = 1;
  private readonly lib: MaterialLibrary;

  private readonly barrierMat: THREE.MeshStandardMaterial;
  private readonly darkMetalMat: THREE.MeshStandardMaterial;
  private readonly lightMetalMat: THREE.MeshStandardMaterial;
  private readonly tramBodyMat: THREE.MeshStandardMaterial;
  private readonly tramRoofMat: THREE.MeshStandardMaterial;
  private readonly tramGlassMat: THREE.MeshStandardMaterial;
  private readonly headlampMat: THREE.MeshStandardMaterial;
  private readonly scaffoldMat: THREE.MeshStandardMaterial;
  private readonly cartMat: THREE.MeshStandardMaterial;
  private readonly parcelMat: THREE.MeshStandardMaterial;
  private readonly puddleMat: THREE.MeshStandardMaterial;
  private readonly railGlowMat: THREE.MeshStandardMaterial;
  private readonly wallPanelMat: THREE.MeshStandardMaterial;
  private readonly warnMat: THREE.MeshStandardMaterial;
  private readonly cableMat: THREE.MeshStandardMaterial;
  private readonly coinGeo: THREE.CylinderGeometry;
  private readonly coinMat: THREE.MeshStandardMaterial;

  private readonly coinPool: THREE.Mesh[] = [];
  private readonly sharedWallExtrude: THREE.ExtrudeGeometry;

  constructor(lib: MaterialLibrary) {
    this.lib = lib;
    this.group.name = 'obstacles_group';

    this.barrierMat = new THREE.MeshStandardMaterial({
      map: lib.hazard.map,
      normalMap: lib.hazard.normalMap,
      roughnessMap: lib.hazard.roughnessMap,
      roughness: 0.65,
      metalness: 0.3,
    });
    this.darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x202d38,
      map: lib.metal.map,
      normalMap: lib.metal.normalMap,
      roughnessMap: lib.metal.roughnessMap,
      roughness: 0.45,
      metalness: 0.78,
    });
    this.lightMetalMat = new THREE.MeshStandardMaterial({
      color: 0xc2d4e3,
      map: lib.metal.map,
      normalMap: lib.metal.normalMap,
      roughnessMap: lib.metal.roughnessMap,
      roughness: 0.25,
      metalness: 0.88,
    });
    this.tramBodyMat = new THREE.MeshStandardMaterial({
      color: 0xe66f2c,
      normalMap: lib.metal.normalMap,
      roughnessMap: lib.metal.roughnessMap,
      roughness: 0.28,
      metalness: 0.48,
    });
    this.tramRoofMat = new THREE.MeshStandardMaterial({
      color: 0x243340,
      normalMap: lib.metal.normalMap,
      roughness: 0.48,
      metalness: 0.58,
    });
    this.tramGlassMat = new THREE.MeshStandardMaterial({
      color: 0x52fff4,
      emissive: 0x1ac7be,
      emissiveIntensity: 1.15,
      roughness: 0.08,
      metalness: 0.85,
    });
    this.headlampMat = new THREE.MeshStandardMaterial({
      color: 0xfff5d6,
      emissive: 0xffd288,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    });
    this.scaffoldMat = new THREE.MeshStandardMaterial({
      color: 0xdda432,
      normalMap: lib.metal.normalMap,
      roughness: 0.42,
      metalness: 0.55,
    });
    this.cartMat = new THREE.MeshStandardMaterial({
      color: 0x2d7f8e,
      normalMap: lib.metal.normalMap,
      roughness: 0.4,
      metalness: 0.48,
    });
    this.parcelMat = new THREE.MeshStandardMaterial({
      map: lib.parcel.map,
      normalMap: lib.parcel.normalMap,
      roughnessMap: lib.parcel.roughnessMap,
      roughness: 0.82,
      metalness: 0.05,
    });
    this.puddleMat = new THREE.MeshStandardMaterial({
      color: 0x1e7e99,
      emissive: 0x0b3a4a,
      emissiveIntensity: 0.45,
      roughness: 0.025,
      metalness: 0.94,
      transparent: true,
      opacity: 0.68,
      envMapIntensity: 2.1,
    });
    this.railGlowMat = new THREE.MeshStandardMaterial({
      color: 0x4afff3,
      emissive: 0x1de6d9,
      emissiveIntensity: 1.6,
      roughness: 0.2,
      metalness: 0.8,
    });
    this.wallPanelMat = new THREE.MeshStandardMaterial({
      color: 0x163d4b,
      normalMap: lib.metal.normalMap,
      emissive: 0x107f94,
      emissiveIntensity: 0.55,
      roughness: 0.26,
      metalness: 0.55,
    });
    this.warnMat = new THREE.MeshStandardMaterial({
      color: 0xff6b3d,
      emissive: 0xff461a,
      emissiveIntensity: 1.85,
      roughness: 0.25,
    });
    this.cableMat = new THREE.MeshStandardMaterial({
      color: 0xffc661,
      emissive: 0xe68b1e,
      emissiveIntensity: 1.35,
      roughness: 0.25,
      metalness: 0.72,
    });

    this.coinGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.09, 16);
    this.coinGeo.rotateX(Math.PI / 2);
    this.coinMat = new THREE.MeshStandardMaterial({
      color: 0xffd564,
      emissive: 0xd98a00,
      emissiveIntensity: 0.95,
      roughness: 0.16,
      metalness: 0.92,
    });

    // Shared ExtrudeGeometry angled grip panel profile for wall-runs
    const wallShape = new THREE.Shape();
    wallShape.moveTo(0, 0);
    wallShape.lineTo(0.24, 0);
    wallShape.lineTo(0.36, 0.45);
    wallShape.lineTo(0.36, 2.75);
    wallShape.lineTo(0.18, 3.15);
    wallShape.lineTo(0, 3.15);
    wallShape.closePath();
    this.sharedWallExtrude = new THREE.ExtrudeGeometry(wallShape, {
      depth: 15,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    this.sharedWallExtrude.center();

    for (let i = 0; i < 120; i++) {
      const m = new THREE.Mesh(this.coinGeo, this.coinMat);
      m.visible = false;
      this.group.add(m);
      this.coinPool.push(m);
    }
  }

  private laneX(lane: LaneIndex): number {
    return lane * WORLD_CONFIG.LANE_WIDTH;
  }

  private acquireCoinMesh(): THREE.Mesh {
    const existing = this.coinPool.pop();
    if (existing) {
      existing.visible = true;
      return existing;
    }
    const created = new THREE.Mesh(this.coinGeo, this.coinMat);
    this.group.add(created);
    return created;
  }

  private releaseCoinMesh(mesh: THREE.Mesh): void {
    mesh.visible = false;
    this.coinPool.push(mesh);
  }

  spawnCoinLine(lane: LaneIndex, startZ: number, count: number, spacing: number, baseY = 1.05, arcHeight = 0): void {
    for (let i = 0; i < count; i++) {
      const t = count > 1 ? i / (count - 1) : 0.5;
      const y = baseY + Math.sin(t * Math.PI) * arcHeight;
      const z = startZ - i * spacing;
      const mesh = this.acquireCoinMesh();
      const x = this.laneX(lane);
      mesh.position.set(x, y, z);
      this.coins.push({ mesh, lane, x, y, z, collected: false, phase: i * 0.45 });
    }
  }

  private addObstacle(obs: ActiveObstacle): void {
    this.group.add(obs.mesh);
    this.obstacles.push(obs);
  }

  private spawnTram(lane: LaneIndex, z: number, moving: boolean): void {
    const g = new THREE.Group();
    const length = 9.6;
    const width = 2.48;
    const height = WORLD_CONFIG.TRAM_ROOF_HEIGHT;

    // Bevelled tram shell matched cleanly to TRAM_ROOF_HEIGHT
    const body = new THREE.Mesh(new RoundedBoxGeometry(width, 2.32, length, 3, 0.16), this.tramBodyMat);
    body.position.y = 1.46;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Brushed metal skirt stripe
    const stripe = new THREE.Mesh(new RoundedBoxGeometry(width + 0.06, 0.24, length + 0.04, 2, 0.04), this.lightMetalMat);
    stripe.position.y = 1.02;
    g.add(stripe);

    // Aerodynamic roof deck & AC pods
    const roof = new THREE.Mesh(new RoundedBoxGeometry(width - 0.18, 0.28, length - 0.35, 3, 0.1), this.tramRoofMat);
    roof.position.y = height - 0.14;
    roof.castShadow = true;
    roof.receiveShadow = true;
    g.add(roof);

    for (const az of [-2.4, 2.2]) {
      const acPod = new THREE.Mesh(new RoundedBoxGeometry(1.15, 0.22, 1.5, 2, 0.05), this.darkMetalMat);
      acPod.position.set(0, height + 0.04, az);
      g.add(acPod);
    }

    // Panoramic glowing windshield + side windows
    const windshield = new THREE.Mesh(new RoundedBoxGeometry(width - 0.32, 0.82, 0.16, 2, 0.04), this.tramGlassMat);
    windshield.position.set(0, 1.92, length / 2 - 0.02);
    g.add(windshield);

    const sideWinGeo = new RoundedBoxGeometry(0.1, 0.68, 1.65, 1, 0.02);
    for (const sx of [-width / 2 - 0.01, width / 2 + 0.01]) {
      for (const sz of [-2.6, 0, 2.6]) {
        const win = new THREE.Mesh(sideWinGeo, this.tramGlassMat);
        win.position.set(sx, 1.88, sz);
        g.add(win);
      }
    }

    // Front glowing amber headlamps & bumper
    const bumper = new THREE.Mesh(new RoundedBoxGeometry(width + 0.04, 0.28, 0.32, 2, 0.06), this.darkMetalMat);
    bumper.position.set(0, 0.45, length / 2 + 0.04);
    g.add(bumper);

    const lampGeo = new RoundedBoxGeometry(0.42, 0.22, 0.12, 2, 0.04);
    const lLamp = new THREE.Mesh(lampGeo, this.headlampMat);
    lLamp.position.set(-0.76, 0.8, length / 2 + 0.04);
    g.add(lLamp);
    const rLamp = lLamp.clone();
    rLamp.position.x = 0.76;
    g.add(rLamp);

    // Roof LED destination strip
    const destBar = new THREE.Mesh(new RoundedBoxGeometry(1.4, 0.18, 0.1, 2, 0.02), this.railGlowMat);
    destBar.position.set(0, 2.48, length / 2 - 0.08);
    g.add(destBar);

    const wheels = new THREE.Mesh(new RoundedBoxGeometry(width - 0.44, 0.42, length - 1.3, 2, 0.06), this.darkMetalMat);
    wheels.position.y = 0.21;
    g.add(wheels);

    g.position.set(this.laneX(lane), 0, z);
    this.addObstacle({
      id: this.nextId++,
      kind: 'tram',
      lane,
      mesh: g,
      z,
      halfWidth: width * 0.5,
      halfLength: length * 0.5,
      minY: 0,
      maxY: height,
      moveSpeed: moving ? 4.0 : 0,
    });
  }

  private spawnLowBarrier(lane: LaneIndex, z: number): void {
    const g = new THREE.Group();
    const width = 2.58;
    const height = 1.12;

    const board = new THREE.Mesh(new RoundedBoxGeometry(width, 0.56, 0.34, 2, 0.05), this.barrierMat);
    board.position.y = 0.8;
    board.castShadow = true;
    board.receiveShadow = true;
    g.add(board);

    const legGeo = new RoundedBoxGeometry(0.2, 0.72, 0.54, 2, 0.04);
    const lLeg = new THREE.Mesh(legGeo, this.darkMetalMat);
    lLeg.position.set(-0.98, 0.36, 0);
    lLeg.castShadow = true;
    g.add(lLeg);
    const rLeg = lLeg.clone();
    rLeg.position.x = 0.98;
    g.add(rLeg);

    // Dual glowing warning beacons
    const beaconGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.16, 12);
    const bL = new THREE.Mesh(beaconGeo, this.warnMat);
    bL.position.set(-0.95, 1.14, 0);
    g.add(bL);
    const bR = bL.clone();
    bR.position.x = 0.95;
    g.add(bR);

    g.position.set(this.laneX(lane), 0, z);
    this.addObstacle({
      id: this.nextId++,
      kind: 'barrier_low',
      lane,
      mesh: g,
      z,
      halfWidth: width * 0.48,
      halfLength: 0.35,
      minY: 0,
      maxY: height,
      moveSpeed: 0,
    });
  }

  private spawnHighBarrier(lane: LaneIndex, z: number): void {
    const g = new THREE.Group();
    const width = 2.75;

    const beam = new THREE.Mesh(new RoundedBoxGeometry(width, 0.94, 0.38, 2, 0.05), this.barrierMat);
    beam.position.y = 1.9;
    beam.castShadow = true;
    g.add(beam);

    const postGeo = new RoundedBoxGeometry(0.24, 2.72, 0.32, 2, 0.04);
    const lPost = new THREE.Mesh(postGeo, this.darkMetalMat);
    lPost.position.set(-1.32, 1.36, 0);
    lPost.castShadow = true;
    g.add(lPost);
    const rPost = lPost.clone();
    rPost.position.x = 1.32;
    g.add(rPost);

    const strip = new THREE.Mesh(new RoundedBoxGeometry(width - 0.12, 0.11, 0.42, 2, 0.02), this.railGlowMat);
    strip.position.y = 1.42;
    g.add(strip);

    g.position.set(this.laneX(lane), 0, z);
    this.addObstacle({
      id: this.nextId++,
      kind: 'barrier_high',
      lane,
      mesh: g,
      z,
      halfWidth: width * 0.48,
      halfLength: 0.35,
      minY: 1.15,
      maxY: 2.65,
      moveSpeed: 0,
    });
  }

  private spawnScaffolding(lane: LaneIndex, z: number): void {
    const g = new THREE.Group();
    const width = 2.86;
    const length = 3.25;

    const deck = new THREE.Mesh(new RoundedBoxGeometry(width, 0.24, length, 2, 0.04), this.scaffoldMat);
    deck.position.y = 1.5;
    deck.castShadow = true;
    g.add(deck);

    const plank = new THREE.Mesh(new RoundedBoxGeometry(width - 0.24, 0.14, length - 0.24, 2, 0.03), this.parcelMat);
    plank.position.y = 1.69;
    g.add(plank);

    const postGeo = new THREE.CylinderGeometry(0.08, 0.08, 3.35, 10);
    for (const sx of [-1.32, 1.32]) {
      for (const sz of [-1.45, 1.45]) {
        const post = new THREE.Mesh(postGeo, this.scaffoldMat);
        post.position.set(sx, 1.675, sz);
        post.castShadow = true;
        g.add(post);
      }
    }

    const railFront = new THREE.Mesh(new RoundedBoxGeometry(width, 0.1, 0.12, 2, 0.02), this.warnMat);
    railFront.position.set(0, 1.32, length * 0.5);
    g.add(railFront);

    g.position.set(this.laneX(lane), 0, z);
    this.addObstacle({
      id: this.nextId++,
      kind: 'scaffolding',
      lane,
      mesh: g,
      z,
      halfWidth: width * 0.48,
      halfLength: length * 0.48,
      minY: 1.18,
      maxY: 2.95,
      moveSpeed: 0,
    });
  }

  private spawnPuddle(lane: LaneIndex, z: number): void {
    const g = new THREE.Group();
    const geo = new THREE.CylinderGeometry(1.18, 1.28, 0.035, 24);
    geo.scale(1.0, 1, 2.25);
    const mesh = new THREE.Mesh(geo, this.puddleMat);
    mesh.position.y = 0.022;
    mesh.receiveShadow = true;
    g.add(mesh);

    g.position.set(this.laneX(lane), 0, z);
    this.addObstacle({
      id: this.nextId++,
      kind: 'puddle',
      lane,
      mesh: g,
      z,
      halfWidth: 1.05,
      halfLength: 2.4,
      minY: 0,
      maxY: 0.25,
      moveSpeed: 0,
    });
  }

  private spawnDeliveryCart(lane: LaneIndex, z: number): void {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new RoundedBoxGeometry(1.78, 0.58, 2.18, 3, 0.07), this.cartMat);
    body.position.y = 0.54;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const wheelGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.12, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const wx of [-0.78, 0.78]) {
      for (const wz of [-0.78, 0.78]) {
        const w = new THREE.Mesh(wheelGeo, this.darkMetalMat);
        w.position.set(wx, 0.18, wz);
        g.add(w);
      }
    }

    const crateA = new THREE.Mesh(new RoundedBoxGeometry(0.76, 0.54, 0.8, 2, 0.05), this.parcelMat);
    crateA.position.set(-0.34, 1.06, -0.2);
    crateA.castShadow = true;
    g.add(crateA);

    const crateB = new THREE.Mesh(new RoundedBoxGeometry(0.66, 0.44, 0.68, 2, 0.05), this.tramBodyMat);
    crateB.position.set(0.38, 1.01, 0.28);
    crateB.castShadow = true;
    g.add(crateB);

    const handle = new THREE.Mesh(new RoundedBoxGeometry(1.42, 0.09, 0.09, 2, 0.03), this.lightMetalMat);
    handle.position.set(0, 1.14, 1.08);
    g.add(handle);

    g.position.set(this.laneX(lane), 0, z);
    this.addObstacle({
      id: this.nextId++,
      kind: 'delivery_cart',
      lane,
      mesh: g,
      z,
      halfWidth: 0.95,
      halfLength: 1.1,
      minY: 0,
      maxY: 1.25,
      moveSpeed: 0,
    });
  }

  private spawnCollapsingSign(lane: LaneIndex, z: number): void {
    const g = new THREE.Group();
    const sideDir = lane === 1 ? 1 : -1;

    const pivot = new THREE.Group();
    pivot.position.set(sideDir * 1.48, 0.05, 0);
    g.add(pivot);

    const pole = new THREE.Mesh(CylinderLikeBox(0.18, 3.6), this.darkMetalMat);
    pole.position.y = 1.8;
    pole.castShadow = true;
    pivot.add(pole);

    const signDef = this.lib.neonSigns[this.nextId % this.lib.neonSigns.length];
    const signFaceMat = new THREE.MeshStandardMaterial({
      map: signDef.texture,
      emissiveMap: signDef.texture,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 1.45,
      roughness: 0.25,
    });
    const signBoard = new THREE.Mesh(new RoundedBoxGeometry(1.88, 0.78, 0.22, 2, 0.04), [
      this.darkMetalMat,
      this.darkMetalMat,
      this.darkMetalMat,
      this.darkMetalMat,
      signFaceMat,
      signFaceMat,
    ]);
    signBoard.position.set(-sideDir * 0.78, 3.05, 0);
    signBoard.castShadow = true;
    pivot.add(signBoard);

    const strobe = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.14, 0.24, 2, 0.03), this.warnMat);
    strobe.position.set(-sideDir * 0.78, 3.52, 0);
    pivot.add(strobe);

    g.position.set(this.laneX(lane), 0, z);
    this.addObstacle({
      id: this.nextId++,
      kind: 'collapsing_sign',
      lane,
      mesh: g,
      z,
      halfWidth: 1.25,
      halfLength: 0.45,
      minY: 0,
      maxY: 1.25,
      moveSpeed: 0,
      triggered: false,
      collapseProgress: 0,
      collapsePivot: pivot,
    });
  }

  private spawnGrindRail(lane: LaneIndex, z: number, length = 14): void {
    const g = new THREE.Group();
    const railY = WORLD_CONFIG.RAIL_HEIGHT;

    const beam = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.16, length, 2, 0.04), this.railGlowMat);
    beam.position.y = railY;
    g.add(beam);

    const baseSupport = new THREE.Mesh(CylinderLikeBox(0.16, railY), this.darkMetalMat);
    for (const sz of [-length * 0.42, 0, length * 0.42]) {
      const s = baseSupport.clone();
      s.position.set(0, railY * 0.5, sz);
      g.add(s);
    }

    const ramp = new THREE.Mesh(new RoundedBoxGeometry(0.75, 0.12, 1.55, 2, 0.03), this.cableMat);
    ramp.position.set(0, railY * 0.46, length * 0.5 + 0.65);
    ramp.rotation.x = 0.55;
    g.add(ramp);

    g.position.set(this.laneX(lane), 0, z);
    this.addObstacle({
      id: this.nextId++,
      kind: 'grind_rail',
      lane,
      mesh: g,
      z,
      halfWidth: 0.9,
      halfLength: length * 0.5 + 0.65,
      minY: railY - 0.5,
      maxY: railY + 0.5,
      moveSpeed: 0,
    });
    this.spawnCoinLine(lane, z + length * 0.35, 5, 2.2, railY + 1.0);
  }

  private spawnWallPanel(side: 'left' | 'right', z: number, length = 15): void {
    const lane: LaneIndex = side === 'left' ? -1 : 1;
    const xOffset = side === 'left' ? -1.42 : 1.42;
    const g = new THREE.Group();

    const panel = new THREE.Mesh(this.sharedWallExtrude, this.wallPanelMat);
    panel.position.set(xOffset, 1.95, 0);
    if (side === 'right') panel.rotation.y = Math.PI;
    panel.scale.set(1, 1, length / 15);
    g.add(panel);

    const runnerStrip = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.18, length - 0.5, 2, 0.04), this.railGlowMat);
    runnerStrip.position.set(xOffset, WORLD_CONFIG.WALL_RUN_HEIGHT + 0.1, 0);
    g.add(runnerStrip);

    const topStrip = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.12, length - 0.5, 2, 0.03), this.cableMat);
    topStrip.position.set(xOffset, 3.32, 0);
    g.add(topStrip);

    g.position.set(this.laneX(lane), 0, z);
    this.addObstacle({
      id: this.nextId++,
      kind: 'wall_panel',
      lane,
      mesh: g,
      z,
      halfWidth: 1.15,
      halfLength: length * 0.5,
      minY: 0.2,
      maxY: 3.4,
      moveSpeed: 0,
      wallSide: side,
    });
    this.spawnCoinLine(lane, z + length * 0.35, 5, 2.4, WORLD_CONFIG.WALL_RUN_HEIGHT + 0.85);
  }

  private spawnZipline(lane: LaneIndex, z: number, length = 18): void {
    const g = new THREE.Group();
    const y = WORLD_CONFIG.ZIPLINE_HEIGHT;

    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, length, 10), this.cableMat);
    cable.rotation.x = Math.PI / 2;
    cable.position.y = y;
    g.add(cable);

    const postGeo = new RoundedBoxGeometry(0.24, y + 0.55, 0.24, 2, 0.04);
    for (const sz of [length * 0.5, -length * 0.5]) {
      const pL = new THREE.Mesh(postGeo, this.darkMetalMat);
      pL.position.set(-1.35, (y + 0.55) * 0.5, sz);
      g.add(pL);
      const pR = pL.clone();
      pR.position.x = 1.35;
      g.add(pR);
      const crossbar = new THREE.Mesh(new RoundedBoxGeometry(3.0, 0.18, 0.26, 2, 0.04), this.railGlowMat);
      crossbar.position.set(0, y + 0.25, sz);
      g.add(crossbar);
    }

    const grabRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.065, 10, 20), this.cableMat);
    grabRing.position.set(0, y - 0.38, length * 0.5);
    g.add(grabRing);

    g.position.set(this.laneX(lane), 0, z);
    this.addObstacle({
      id: this.nextId++,
      kind: 'zipline',
      lane,
      mesh: g,
      z,
      halfWidth: 1.1,
      halfLength: length * 0.5,
      minY: y - 1.75,
      maxY: y + 0.4,
      moveSpeed: 0,
    });
    this.spawnCoinLine(lane, z + length * 0.36, 6, 2.5, y - 1.15);
  }

  spawnRouteGate(z: number, routes: [RouteType, RouteType, RouteType]): void {
    const g = new THREE.Group();
    const pillarGeo = new RoundedBoxGeometry(0.56, 6.25, 0.56, 2, 0.08);

    const leftPillar = new THREE.Mesh(pillarGeo, this.darkMetalMat);
    leftPillar.position.set(-5.3, 3.125, 0);
    g.add(leftPillar);
    const rightPillar = leftPillar.clone();
    rightPillar.position.x = 5.3;
    g.add(rightPillar);

    const crossbar = new THREE.Mesh(new RoundedBoxGeometry(11.3, 0.6, 0.78, 2, 0.08), this.darkMetalMat);
    crossbar.position.set(0, 5.8, 0);
    g.add(crossbar);

    routes.forEach((route, idx) => {
      const lane = (idx - 1) as LaneIndex;
      const meta = ROUTE_META[route];
      const tex = createGateLabelTexture(meta.label.toUpperCase(), meta.subtitle, meta.accentHex);
      const signMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 1.25,
        roughness: 0.25,
      });
      const sign = new THREE.Mesh(new RoundedBoxGeometry(2.96, 1.18, 0.22, 2, 0.05), [
        this.darkMetalMat,
        this.darkMetalMat,
        this.darkMetalMat,
        this.darkMetalMat,
        signMat,
        signMat,
      ]);
      sign.position.set(this.laneX(lane), 4.85, 0);
      g.add(sign);

      const stripMat = new THREE.MeshBasicMaterial({ color: meta.accentColor, transparent: true, opacity: 0.65 });
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 5.6), stripMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(this.laneX(lane), 0.04, 1.2);
      g.add(strip);
    });

    g.position.set(0, 0, z);
    this.addObstacle({
      id: this.nextId++,
      kind: 'route_gate',
      lane: 0,
      mesh: g,
      z,
      halfWidth: 5.5,
      halfLength: 0.85,
      minY: 0,
      maxY: 6.2,
      moveSpeed: 0,
      gateRoutes: routes,
      passed: false,
    });
  }

  populateSegment(centerZ: number, route: RouteType, rng: SeededRng, distance: number): void {
    const lanes: LaneIndex[] = [-1, 0, 1];
    const allowMovingTrams = distance > 120 || route === 'metro';
    const roll = rng.next();

    if (route === 'rooftops') {
      if (roll < 0.34) {
        const zipLane = rng.pick(lanes);
        this.spawnZipline(zipLane, centerZ, 18);
        this.spawnLowBarrier(zipLane, centerZ + 4);
        this.spawnDeliveryCart(zipLane, centerZ - 4);
        const other = lanes.filter((l) => l !== zipLane);
        this.spawnLowBarrier(other[0], centerZ + 6);
        this.spawnCoinLine(other[1], centerZ + 6, 4, 2.5, 1.0);
        return;
      }
      if (roll < 0.68) {
        const railLane = rng.pick(lanes);
        this.spawnGrindRail(railLane, centerZ, 16);
        const blocked = lanes.find((l) => l !== railLane)!;
        this.spawnHighBarrier(blocked, centerZ - 2);
        return;
      }
      const side = rng.chance(0.5) ? 'left' : 'right';
      const wallLane: LaneIndex = side === 'left' ? -1 : 1;
      this.spawnWallPanel(side, centerZ, 16);
      this.spawnLowBarrier(wallLane, centerZ - 1);
      this.spawnPuddle(0, centerZ + 4);
      this.spawnDeliveryCart(side === 'left' ? 1 : -1, centerZ - 8);
      return;
    }

    if (route === 'metro') {
      if (roll < 0.42) {
        const safeLane = rng.pick(lanes);
        for (const l of lanes) {
          if (l !== safeLane) {
            this.spawnTram(l, centerZ + rng.range(-5, 5), allowMovingTrams && rng.chance(0.55));
          }
        }
        this.spawnCoinLine(safeLane, centerZ + 8, 5, 2.6, 1.05);
        return;
      }
      if (roll < 0.72) {
        const railLane = rng.pick(lanes);
        this.spawnGrindRail(railLane, centerZ + 4, 15);
        const tramLane = rng.pick(lanes.filter((l) => l !== railLane));
        this.spawnTram(tramLane, centerZ - 6, false);
        const openLane = lanes.find((l) => l !== railLane && l !== tramLane)!;
        this.spawnHighBarrier(openLane, centerZ + 5);
        return;
      }
      const scafLane = rng.pick(lanes);
      this.spawnScaffolding(scafLane, centerZ);
      this.spawnLowBarrier(rng.pick(lanes.filter((l) => l !== scafLane)), centerZ - 10);
      this.spawnPuddle(rng.pick(lanes), centerZ + 11);
      return;
    }

    // Market Street
    if (roll < 0.22) {
      const jumpLane = rng.pick(lanes);
      this.spawnLowBarrier(jumpLane, centerZ + 6);
      this.spawnCoinLine(jumpLane, centerZ + 9, 5, 1.5, 1.0, 1.7);
      const otherLanes = lanes.filter((l) => l !== jumpLane);
      this.spawnDeliveryCart(otherLanes[0], centerZ + 6);
      this.spawnCollapsingSign(otherLanes[1], centerZ - 9);
    } else if (roll < 0.42) {
      const slideLane = rng.pick(lanes);
      this.spawnScaffolding(slideLane, centerZ + 2);
      const others = lanes.filter((l) => l !== slideLane);
      this.spawnPuddle(others[0], centerZ + 5);
      this.spawnHighBarrier(others[1], centerZ - 9);
      this.spawnCoinLine(slideLane, centerZ + 6, 4, 2.2, 0.55);
    } else if (roll < 0.62) {
      const side = rng.chance(0.5) ? 'left' : 'right';
      const wallLane: LaneIndex = side === 'left' ? -1 : 1;
      const oppLane: LaneIndex = side === 'left' ? 1 : -1;
      this.spawnWallPanel(side, centerZ, 15);
      this.spawnDeliveryCart(wallLane, centerZ + 2);
      this.spawnLowBarrier(0, centerZ - 7);
      this.spawnPuddle(oppLane, centerZ + 8);
    } else if (roll < 0.8) {
      const safeLane = rng.pick(lanes);
      const others = lanes.filter((l) => l !== safeLane);
      this.spawnTram(others[0], centerZ - 2, allowMovingTrams && rng.chance(0.35));
      this.spawnGrindRail(others[1], centerZ + 2, 14);
      this.spawnCoinLine(safeLane, centerZ + 8, 4, 2.5, 1.0);
    } else {
      const signLane = rng.pick(lanes);
      this.spawnCollapsingSign(signLane, centerZ + 4);
      const zipLane = rng.pick(lanes.filter((l) => l !== signLane));
      this.spawnZipline(zipLane, centerZ - 5, 15);
      this.spawnHighBarrier(lanes.find((l) => l !== signLane && l !== zipLane)!, centerZ + 5);
    }
  }

  update(dt: number, worldSpeed: number, elapsed: number): void {
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      let relSpeed = obs.moveSpeed;

      // Prevent a moving tram from clipping through obstacles ahead in the same lane
      if (obs.kind === 'tram' && relSpeed > 0) {
        const frontZ = obs.z + obs.halfLength;
        for (let j = 0; j < this.obstacles.length; j++) {
          if (i === j) continue;
          const other = this.obstacles[j];
          if (other.lane !== obs.lane || other.kind === 'puddle' || other.kind === 'route_gate') continue;
          const otherBackZ = other.z - other.halfLength;
          if (otherBackZ >= frontZ - 0.5 && otherBackZ - frontZ < 4.5) {
            relSpeed = 0;
            obs.moveSpeed = 0;
            break;
          }
        }
      }

      obs.z += (worldSpeed + relSpeed) * dt;
      obs.mesh.position.z = obs.z;

      if (obs.kind === 'collapsing_sign' && obs.collapsePivot) {
        if (!obs.triggered && obs.z > -22) obs.triggered = true;
        if (obs.triggered && (obs.collapseProgress ?? 0) < 1) {
          obs.collapseProgress = Math.min(1, (obs.collapseProgress ?? 0) + dt * 2.1);
          const eased = 1 - Math.pow(1 - obs.collapseProgress, 3);
          const sideDir = obs.lane === 1 ? -1 : 1;
          obs.collapsePivot.rotation.z = sideDir * -1.42 * eased;
        }
      }

      if (obs.z > 28) {
        this.disposeObstacle(obs);
        this.obstacles.splice(i, 1);
      }
    }

    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      c.z += worldSpeed * dt;
      if (c.collected || c.z > 14) {
        this.releaseCoinMesh(c.mesh);
        this.coins.splice(i, 1);
        continue;
      }
      c.mesh.position.z = c.z;
      c.mesh.position.y = c.y + Math.sin(elapsed * 4.5 + c.phase) * 0.14;
      c.mesh.rotation.y += dt * 3.8;
    }
  }

  private disposeObstacle(obs: ActiveObstacle): void {
    this.group.remove(obs.mesh);
    obs.mesh.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.geometry !== this.sharedWallExtrude && obj.geometry !== this.coinGeo) {
          obj.geometry.dispose();
        }
        if (obs.kind === 'route_gate') {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            if (m !== this.darkMetalMat && m !== this.warnMat && m !== this.lightMetalMat) {
              if (m instanceof THREE.MeshStandardMaterial && m.map) {
                m.map.dispose();
              }
              if (m instanceof THREE.MeshBasicMaterial && m.map) {
                m.map.dispose();
              }
              m.dispose();
            }
          });
        } else if (obs.kind === 'collapsing_sign') {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            // Dispose only the cloned MeshStandardMaterial wrapper, NEVER shared neon sign textures
            if (m !== this.darkMetalMat && m !== this.warnMat && m !== this.lightMetalMat) {
              m.dispose();
            }
          });
        }
      }
    });
  }

  reset(): void {
    for (const obs of this.obstacles) {
      this.disposeObstacle(obs);
    }
    this.obstacles.length = 0;

    for (const c of this.coins) {
      this.releaseCoinMesh(c.mesh);
    }
    this.coins.length = 0;
  }

  dispose(): void {
    this.reset();
    this.sharedWallExtrude.dispose();
    this.coinGeo.dispose();
    this.barrierMat.dispose();
    this.darkMetalMat.dispose();
    this.lightMetalMat.dispose();
    this.tramBodyMat.dispose();
    this.tramRoofMat.dispose();
    this.tramGlassMat.dispose();
    this.headlampMat.dispose();
    this.scaffoldMat.dispose();
    this.cartMat.dispose();
    this.parcelMat.dispose();
    this.puddleMat.dispose();
    this.railGlowMat.dispose();
    this.wallPanelMat.dispose();
    this.warnMat.dispose();
    this.cableMat.dispose();
    this.coinMat.dispose();
  }
}

function CylinderLikeBox(size: number, height: number): RoundedBoxGeometry {
  return new RoundedBoxGeometry(size, height, size, 2, size * 0.2);
}
