import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { WORLD_CONFIG, ROUTE_META, type QualityPreset, type RouteType } from './types';
import { SeededRng } from './utils/rng';
import type { ObstacleManager } from './obstacles';
import type { MaterialLibrary } from './materials';
import type { EffectsPool } from './effects';

interface SteamVentRef {
  x: number;
  localZ: number;
}

interface TrackSegment {
  group: THREE.Group;
  z: number;
  route: RouteType;
  decorGroup: THREE.Group;
  steamVents: SteamVentRef[];
}

/**
 * Rich procedural endless track generator with PBR road/facade/metro maps,
 * bevelled architecture, catenary hanging cables, neon signs, shop stalls,
 * striped awnings, parked scooters, streetlamps, AC units, and steam vents.
 */
export class TrackManager {
  readonly group = new THREE.Group();
  private readonly segments: TrackSegment[] = [];
  private readonly rng: SeededRng;
  private readonly lib: MaterialLibrary;

  private currentRoute: RouteType = 'market';
  private gatePending = false;
  private steamEmitTimer = 0;

  private readonly roadMats: Record<RouteType, THREE.MeshStandardMaterial>;
  private readonly curbMat: THREE.MeshStandardMaterial;
  private readonly facadeMarketMat: THREE.MeshStandardMaterial;
  private readonly facadeRooftopMat: THREE.MeshStandardMaterial;
  private readonly metroWallMat: THREE.MeshStandardMaterial;
  private readonly metalMat: THREE.MeshStandardMaterial;
  private readonly awningMat: THREE.MeshStandardMaterial;
  private readonly lineMat: THREE.MeshBasicMaterial;
  private readonly accentMats: Record<RouteType, THREE.MeshStandardMaterial>;
  private readonly tealGlowMat: THREE.MeshStandardMaterial;
  private readonly warmLampMat: THREE.MeshStandardMaterial;
  private readonly scooterBodyMat: THREE.MeshStandardMaterial;
  private readonly taillightMat: THREE.MeshStandardMaterial;
  private readonly cableMat: THREE.MeshStandardMaterial;

  private readonly metroArchGeo: THREE.ExtrudeGeometry;
  private readonly signMats: THREE.MeshStandardMaterial[] = [];

  constructor(lib: MaterialLibrary, quality: QualityPreset, seed: number = 1337) {
    this.lib = lib;
    this.group.name = 'track_manager';
    this.rng = new SeededRng(seed);

    const makeRoadMat = (set: MaterialLibrary['road'], tint: number, envInt: number) =>
      new THREE.MeshStandardMaterial({
        color: tint,
        map: set.map,
        normalMap: set.normalMap,
        normalScale: new THREE.Vector2(0.24, 0.24),
        roughnessMap: set.roughnessMap,
        metalnessMap: set.metalnessMap,
        aoMap: set.aoMap,
        aoMapIntensity: 0.75,
        roughness: 0.92,
        metalness: 0.42,
        envMapIntensity: envInt,
        transparent: quality === 'high',
        opacity: quality === 'high' ? 0.8 : 1.0,
      });

    this.roadMats = {
      market: makeRoadMat(lib.road, 0xcadce8, 1.55),
      rooftops: makeRoadMat(lib.rooftop, 0xbdd0dc, 1.25),
      metro: makeRoadMat(lib.metroRoad, 0xa8bac7, 1.4),
    };

    this.curbMat = new THREE.MeshStandardMaterial({
      color: 0x3b4d5c,
      normalMap: lib.rooftop.normalMap,
      roughnessMap: lib.rooftop.roughnessMap,
      roughness: 0.65,
      metalness: 0.18,
    });

    this.facadeMarketMat = new THREE.MeshStandardMaterial({
      map: lib.facadeMarket.map,
      normalMap: lib.facadeMarket.normalMap,
      roughnessMap: lib.facadeMarket.roughnessMap,
      aoMap: lib.facadeMarket.aoMap,
      emissiveMap: lib.facadeMarket.emissiveMap,
      emissive: new THREE.Color(0xffeed8),
      emissiveIntensity: 1.35,
      roughness: 0.85,
      metalness: 0.25,
      envMapIntensity: 1.2,
    });

    this.facadeRooftopMat = new THREE.MeshStandardMaterial({
      map: lib.facadeRooftop.map,
      normalMap: lib.facadeRooftop.normalMap,
      roughnessMap: lib.facadeRooftop.roughnessMap,
      aoMap: lib.facadeRooftop.aoMap,
      emissiveMap: lib.facadeRooftop.emissiveMap,
      emissive: new THREE.Color(0xcffaff),
      emissiveIntensity: 1.15,
      roughness: 0.72,
      metalness: 0.45,
      envMapIntensity: 1.35,
    });

    this.metroWallMat = new THREE.MeshStandardMaterial({
      map: lib.metroWall.map,
      normalMap: lib.metroWall.normalMap,
      roughnessMap: lib.metroWall.roughnessMap,
      aoMap: lib.metroWall.aoMap,
      roughness: 0.78,
      metalness: 0.28,
    });

    this.metalMat = new THREE.MeshStandardMaterial({
      color: 0x2a3946,
      map: lib.metal.map,
      normalMap: lib.metal.normalMap,
      roughnessMap: lib.metal.roughnessMap,
      roughness: 0.42,
      metalness: 0.75,
    });

    this.awningMat = new THREE.MeshStandardMaterial({
      map: lib.awning.map,
      normalMap: lib.awning.normalMap,
      roughnessMap: lib.awning.roughnessMap,
      roughness: 0.72,
      metalness: 0.08,
    });

    this.lineMat = new THREE.MeshBasicMaterial({ color: 0x7fa5b8, transparent: true, opacity: 0.62 });

    this.accentMats = {
      market: new THREE.MeshStandardMaterial({
        color: ROUTE_META.market.accentColor,
        emissive: ROUTE_META.market.accentColor,
        emissiveIntensity: 1.75,
        roughness: 0.22,
      }),
      rooftops: new THREE.MeshStandardMaterial({
        color: ROUTE_META.rooftops.accentColor,
        emissive: ROUTE_META.rooftops.accentColor,
        emissiveIntensity: 1.7,
        roughness: 0.22,
      }),
      metro: new THREE.MeshStandardMaterial({
        color: ROUTE_META.metro.accentColor,
        emissive: ROUTE_META.metro.accentColor,
        emissiveIntensity: 1.9,
        roughness: 0.2,
      }),
    };

    this.tealGlowMat = new THREE.MeshStandardMaterial({
      color: 0x4af7ec,
      emissive: 0x1ee6d8,
      emissiveIntensity: 1.75,
      roughness: 0.2,
    });
    this.warmLampMat = new THREE.MeshStandardMaterial({
      color: 0xffd79e,
      emissive: 0xffa64d,
      emissiveIntensity: 2.35,
      roughness: 0.15,
    });
    this.scooterBodyMat = new THREE.MeshStandardMaterial({
      color: 0x1c7985,
      normalMap: lib.metal.normalMap,
      roughness: 0.24,
      metalness: 0.6,
    });
    this.taillightMat = new THREE.MeshStandardMaterial({
      color: 0xff4c36,
      emissive: 0xff2b17,
      emissiveIntensity: 2.1,
      roughness: 0.2,
    });
    this.cableMat = new THREE.MeshStandardMaterial({
      color: 0x0c141c,
      roughness: 0.6,
      metalness: 0.4,
    });

    // Cached neon sign materials
    for (const s of lib.neonSigns) {
      this.signMats.push(
        new THREE.MeshStandardMaterial({
          map: s.texture,
          emissiveMap: s.texture,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 1.55,
          roughness: 0.2,
        }),
      );
    }

    // Extruded beveled arch rib for Metro Tunnel
    const arch = new THREE.Shape();
    arch.moveTo(-7.2, 0);
    arch.lineTo(-7.2, 5.2);
    arch.quadraticCurveTo(-7.2, 8.9, 0, 8.9);
    arch.quadraticCurveTo(7.2, 8.9, 7.2, 5.2);
    arch.lineTo(7.2, 0);
    arch.lineTo(6.2, 0);
    arch.lineTo(6.2, 5.1);
    arch.quadraticCurveTo(6.2, 7.9, 0, 7.9);
    arch.quadraticCurveTo(-6.2, 7.9, -6.2, 5.1);
    arch.lineTo(-6.2, 0);
    arch.closePath();
    this.metroArchGeo = new THREE.ExtrudeGeometry(arch, {
      depth: 0.72,
      bevelEnabled: true,
      bevelThickness: 0.1,
      bevelSize: 0.08,
      bevelSegments: 2,
    });
    this.metroArchGeo.center();

    this.buildPool();
  }

  setQuality(quality: QualityPreset): void {
    const isHigh = quality === 'high';
    Object.values(this.roadMats).forEach((m) => {
      m.transparent = isHigh;
      m.opacity = isHigh ? 0.78 : 1.0;
      m.needsUpdate = true;
    });
  }

  private buildPool(): void {
    const total = WORLD_CONFIG.VISIBLE_SEGMENTS_AHEAD + WORLD_CONFIG.VISIBLE_SEGMENTS_BEHIND + 1;
    const len = WORLD_CONFIG.SEGMENT_LENGTH;
    const trackW = WORLD_CONFIG.TRACK_WIDTH;

    for (let i = 0; i < total; i++) {
      const segGroup = new THREE.Group();

      const road = new THREE.Mesh(new THREE.PlaneGeometry(trackW, len), this.roadMats.market);
      road.rotation.x = -Math.PI / 2;
      road.position.y = 0.0;
      road.receiveShadow = true;
      road.name = 'road_slab';
      segGroup.add(road);

      // Bevelled raised curbs
      const curbGeo = new RoundedBoxGeometry(1.4, 0.44, len, 2, 0.06);
      const lCurb = new THREE.Mesh(curbGeo, this.curbMat);
      lCurb.position.set(-(trackW * 0.5 + 0.7), 0.12, 0);
      lCurb.receiveShadow = true;
      segGroup.add(lCurb);
      const rCurb = lCurb.clone();
      rCurb.position.x = trackW * 0.5 + 0.7;
      segGroup.add(rCurb);

      // Dashed reflective lane dividers
      const dashGeo = new THREE.PlaneGeometry(0.14, 3.8);
      for (const divX of [-WORLD_CONFIG.LANE_WIDTH * 0.5, WORLD_CONFIG.LANE_WIDTH * 0.5]) {
        for (let d = -len * 0.42; d <= len * 0.42; d += 8) {
          const dash = new THREE.Mesh(dashGeo, this.lineMat);
          dash.rotation.x = -Math.PI / 2;
          dash.position.set(divX, 0.016, d);
          segGroup.add(dash);
        }
      }

      const decorGroup = new THREE.Group();
      decorGroup.name = 'decor_group';
      segGroup.add(decorGroup);

      const z = (WORLD_CONFIG.VISIBLE_SEGMENTS_BEHIND - i) * len;
      segGroup.position.z = z;
      this.group.add(segGroup);
      this.segments.push({ group: segGroup, z, route: 'market', decorGroup, steamVents: [] });
    }
  }

  private clearDecor(decorGroup: THREE.Group): void {
    while (decorGroup.children.length > 0) {
      const child = decorGroup.children.pop()!;
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.geometry !== this.metroArchGeo) {
          obj.geometry.dispose();
        }
      });
    }
  }

  private addScooter(parent: THREE.Group, x: number, z: number, facing: number): void {
    const sc = new THREE.Group();
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.55, 0.65, 1.35, 2, 0.09), this.scooterBodyMat);
    body.position.y = 0.58;
    body.castShadow = true;
    sc.add(body);
    const seat = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.16, 0.72, 2, 0.05), this.cableMat);
    seat.position.set(0, 0.94, 0.16);
    sc.add(seat);
    const stem = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.75, 0.16, 2, 0.03), this.metalMat);
    stem.position.set(0, 1.0, -0.45);
    sc.add(stem);
    const bar = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.08, 0.08, 2, 0.02), this.metalMat);
    bar.position.set(0, 1.34, -0.45);
    sc.add(bar);
    const tail = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.1, 0.06, 1, 0.02), this.taillightMat);
    tail.position.set(0, 0.72, 0.68);
    sc.add(tail);
    sc.position.set(x, 0.25, z);
    sc.rotation.y = facing;
    parent.add(sc);
  }

  private addHangingCable(parent: THREE.Group, yLeft: number, yRight: number, z: number, sag: number): void {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-6.9, yLeft, z),
      new THREE.Vector3(0, Math.min(yLeft, yRight) - sag, z + (this.rng.next() - 0.5) * 1.6),
      new THREE.Vector3(6.9, yRight, z),
    );
    const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.032, 6, false), this.cableMat);
    parent.add(cable);
  }

  private addStreetLamp(parent: THREE.Group, side: -1 | 1, z: number): void {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.8, 8), this.metalMat);
    pole.position.set(side * 6.0, 2.9, z);
    parent.add(pole);

    const arm = new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.12, 0.14, 2, 0.03), this.metalMat);
    arm.position.set(side * 5.25, 5.72, z);
    parent.add(arm);

    const lamp = new THREE.Mesh(new RoundedBoxGeometry(0.55, 0.12, 0.26, 2, 0.03), this.warmLampMat);
    lamp.position.set(side * 4.75, 5.6, z);
    parent.add(lamp);
  }

  private buildDecorForRoute(seg: TrackSegment, route: RouteType): void {
    seg.route = route;
    seg.steamVents.length = 0;
    const roadMesh = seg.group.getObjectByName('road_slab') as THREE.Mesh | undefined;
    if (roadMesh) roadMesh.material = this.roadMats[route];

    this.clearDecor(seg.decorGroup);
    const len = WORLD_CONFIG.SEGMENT_LENGTH;
    const aMat = this.accentMats[route];

    if (route === 'metro') {
      // Tiled concrete tunnel walls + extruded bevelled structural arch ribs + warm strip lights
      const wallGeo = new THREE.BoxGeometry(1.2, 8.6, len);
      const lWall = new THREE.Mesh(wallGeo, this.metroWallMat);
      lWall.position.set(-7.1, 4.3, 0);
      lWall.receiveShadow = true;
      seg.decorGroup.add(lWall);
      const rWall = lWall.clone();
      rWall.position.x = 7.1;
      seg.decorGroup.add(rWall);

      const ceiling = new THREE.Mesh(new THREE.BoxGeometry(16, 1.0, len), this.metalMat);
      ceiling.position.set(0, 8.95, 0);
      seg.decorGroup.add(ceiling);

      for (let dz = -len * 0.4; dz <= len * 0.4; dz += 10) {
        const arch = new THREE.Mesh(this.metroArchGeo, this.curbMat);
        arch.position.set(0, 4.45, dz);
        seg.decorGroup.add(arch);

        const strip = new THREE.Mesh(new RoundedBoxGeometry(6.8, 0.14, 0.36, 2, 0.03), aMat);
        strip.position.set(0, 7.62, dz);
        seg.decorGroup.add(strip);
      }

      seg.steamVents.push({ x: -5.4, localZ: -6 });
      seg.steamVents.push({ x: 5.4, localZ: 10 });
      return;
    }

    if (route === 'rooftops') {
      const parapetGeo = new RoundedBoxGeometry(0.75, 1.25, len, 2, 0.08);
      const lPar = new THREE.Mesh(parapetGeo, this.curbMat);
      lPar.position.set(-6.15, 0.625, 0);
      seg.decorGroup.add(lPar);
      const rPar = lPar.clone();
      rPar.position.x = 6.15;
      seg.decorGroup.add(rPar);

      const edgeGlow = new RoundedBoxGeometry(0.18, 0.14, len - 1.5, 2, 0.03);
      const lEdge = new THREE.Mesh(edgeGlow, aMat);
      lEdge.position.set(-5.78, 1.28, 0);
      seg.decorGroup.add(lEdge);
      const rEdge = lEdge.clone();
      rEdge.position.x = 5.78;
      seg.decorGroup.add(rEdge);

      // Rooftop AC units, vents & hanging power lines
      for (const side of [-1, 1]) {
        const ac = new THREE.Mesh(new RoundedBoxGeometry(1.5, 1.15, 1.9, 2, 0.07), this.metalMat);
        ac.position.set(side * 6.95, 0.9, this.rng.range(-12, 12));
        seg.decorGroup.add(ac);

        for (let k = 0; k < 2; k++) {
          const w = this.rng.range(6.8, 10.5);
          const h = this.rng.range(16, 36);
          const d = this.rng.range(13, 17);
          const tower = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.15), this.facadeRooftopMat);
          tower.position.set(side * this.rng.range(13, 17.5), h * 0.5 - 12, -10 + k * 20);
          seg.decorGroup.add(tower);

          const beacon = new THREE.Mesh(new RoundedBoxGeometry(w * 0.65, 0.38, 0.45, 2, 0.06), k % 2 === 0 ? aMat : this.tealGlowMat);
          beacon.position.set(tower.position.x, h - 12.6, tower.position.z + d * 0.45);
          seg.decorGroup.add(beacon);
        }
      }
      this.addHangingCable(seg.decorGroup, 7.6, 8.2, -8, 1.1);
      this.addHangingCable(seg.decorGroup, 8.4, 7.4, 12, 1.25);
      seg.steamVents.push({ x: -5.9, localZ: 0 });
      return;
    }

    // Market Street: PBR lit facades, bevelled cornices, striped awnings, original neon signs,
    // hanging cables, warm streetlamps, lanterns, scooters & sidewalk steam vents!
    for (const side of [-1, 1]) {
      for (let zOff = -13; zOff <= 13; zOff += 13) {
        const w = this.rng.range(6.0, 8.6);
        const h = this.rng.range(11, 24);
        const d = this.rng.range(11.2, 12.6);
        const bx = side * (7.1 + w * 0.5);

        const building = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.12), this.facadeMarketMat);
        building.position.set(bx, h * 0.5, zOff);
        building.receiveShadow = true;
        seg.decorGroup.add(building);

        // Bevelled roofline cornice
        const cornice = new THREE.Mesh(new RoundedBoxGeometry(w + 0.35, 0.48, d + 0.35, 2, 0.06), this.curbMat);
        cornice.position.set(bx, h + 0.12, zOff);
        seg.decorGroup.add(cornice);

        // Striped beveled shop awning
        const awning = new THREE.Mesh(new RoundedBoxGeometry(2.15, 0.24, d * 0.72, 2, 0.05), this.awningMat);
        awning.position.set(side * 6.55, 3.38, zOff);
        awning.rotation.z = side * 0.22;
        awning.castShadow = true;
        seg.decorGroup.add(awning);

        // Glowing warm lantern pod under awning
        const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), this.warmLampMat);
        lantern.scale.set(0.85, 1.25, 0.85);
        lantern.position.set(side * 5.95, 2.75, zOff + this.rng.range(-2.2, 2.2));
        seg.decorGroup.add(lantern);

        // Original cantilevered neon sign board
        const signIdx = this.rng.int(0, this.lib.neonSigns.length - 1);
        const signDef = this.lib.neonSigns[signIdx];
        const signMat = this.signMats[signIdx];
        const isSquare = signDef.aspect < 1.5;
        const sw = isSquare ? 1.65 : 2.85;
        const sh = isSquare ? 1.65 : 1.1;
        const signMesh = new THREE.Mesh(new RoundedBoxGeometry(0.22, sh, sw, 2, 0.04), [
          signMat,
          signMat,
          this.metalMat,
          this.metalMat,
          this.metalMat,
          this.metalMat,
        ]);
        const sy = this.rng.range(4.8, 7.8);
        signMesh.position.set(side * 6.38, sy, zOff + this.rng.range(-2.5, 2.5));
        seg.decorGroup.add(signMesh);

        // Occasionally park a delivery scooter cleanly along the curb
        if (this.rng.chance(0.45)) {
          this.addScooter(seg.decorGroup, side * 6.15, zOff + this.rng.range(-2.2, 2.2), side === 1 ? -0.15 : Math.PI + 0.15);
        }
      }

      // Streetlamp
      this.addStreetLamp(seg.decorGroup, side as -1 | 1, side === -1 ? -6 : 6);
    }

    // Sidewalk steam vents
    const ventGeo = new THREE.PlaneGeometry(1.1, 1.8);
    for (const side of [-1, 1]) {
      const vz = this.rng.range(-10, 10);
      const vent = new THREE.Mesh(ventGeo, this.metalMat);
      vent.rotation.x = -Math.PI / 2;
      vent.position.set(side * 5.95, 0.35, vz);
      seg.decorGroup.add(vent);
      seg.steamVents.push({ x: side * 5.95, localZ: vz });
    }

    // Catenary hanging power cables swooping across Market Street
    this.addHangingCable(seg.decorGroup, 7.4, 7.8, -11, 1.15);
    this.addHangingCable(seg.decorGroup, 8.2, 7.5, 8, 1.35);
  }

  getRoute(): RouteType {
    return this.currentRoute;
  }

  setRoute(route: RouteType): void {
    this.currentRoute = route;
  }

  queueRouteGate(): void {
    this.gatePending = true;
  }

  reset(obstacles: ObstacleManager, initialRoute: RouteType = 'market'): void {
    this.rng.reseed(Date.now() & 0xfffffff);
    this.currentRoute = initialRoute;
    this.gatePending = false;
    obstacles.reset();

    const len = WORLD_CONFIG.SEGMENT_LENGTH;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      seg.z = (WORLD_CONFIG.VISIBLE_SEGMENTS_BEHIND - i) * len;
      seg.group.position.z = seg.z;
      this.buildDecorForRoute(seg, initialRoute);
      if (i >= 3) {
        obstacles.populateSegment(seg.z, initialRoute, this.rng, i * len);
      }
    }
  }

  update(dt: number, worldSpeed: number, distance: number, obstacles: ObstacleManager, effects: EffectsPool): void {
    const len = WORLD_CONFIG.SEGMENT_LENGTH;
    const retireZ = WORLD_CONFIG.VISIBLE_SEGMENTS_BEHIND * len + len;

    for (const seg of this.segments) {
      seg.z += worldSpeed * dt;
      seg.group.position.z = seg.z;
    }

    // Emit rising sidewalk steam plumes from nearby grates
    this.steamEmitTimer += dt;
    if (this.steamEmitTimer >= 0.22) {
      this.steamEmitTimer = 0;
      for (const seg of this.segments) {
        for (const v of seg.steamVents) {
          const wz = seg.z + v.localZ;
          if (wz < 4 && wz > -58 && Math.random() < 0.45) {
            effects.emitSteam(v.x, 0.35, wz);
          }
        }
      }
    }

    for (const seg of this.segments) {
      if (seg.z > retireZ) {
        let minZ = Infinity;
        for (const other of this.segments) {
          if (other !== seg && other.z < minZ) minZ = other.z;
        }
        seg.z = minZ - len;
        seg.group.position.z = seg.z;
        this.buildDecorForRoute(seg, this.currentRoute);

        if (this.gatePending) {
          this.gatePending = false;
          const options: [RouteType, RouteType, RouteType] = ['rooftops', 'market', 'metro'];
          obstacles.spawnRouteGate(seg.z, options);
        } else {
          obstacles.populateSegment(seg.z, this.currentRoute, this.rng, distance + Math.abs(seg.z));
        }
      }
    }
  }

  dispose(): void {
    for (const seg of this.segments) {
      this.clearDecor(seg.decorGroup);
      seg.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.geometry !== this.metroArchGeo) {
          obj.geometry.dispose();
        }
      });
    }
    this.metroArchGeo.dispose();
    this.curbMat.dispose();
    this.facadeMarketMat.dispose();
    this.facadeRooftopMat.dispose();
    this.metroWallMat.dispose();
    this.metalMat.dispose();
    this.awningMat.dispose();
    this.lineMat.dispose();
    this.tealGlowMat.dispose();
    this.warmLampMat.dispose();
    this.scooterBodyMat.dispose();
    this.taillightMat.dispose();
    this.cableMat.dispose();
    this.signMats.forEach((m) => m.dispose());
    Object.values(this.roadMats).forEach((m) => m.dispose());
    Object.values(this.accentMats).forEach((m) => m.dispose());
  }
}
