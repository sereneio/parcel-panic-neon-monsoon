import * as THREE from 'three';
import type { QualityPreset } from './types';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap?: THREE.CanvasTexture;
  aoMap?: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

export interface NeonSignDef {
  texture: THREE.CanvasTexture;
  emissiveColor: number;
  aspect: number;
}

export interface MaterialLibrary {
  envMap: THREE.Texture;
  colorLut: THREE.Data3DTexture;
  road: PbrTextureSet;
  rooftop: PbrTextureSet;
  metroRoad: PbrTextureSet;
  facadeMarket: PbrTextureSet;
  facadeRooftop: PbrTextureSet;
  metroWall: PbrTextureSet;
  metal: PbrTextureSet;
  hazard: PbrTextureSet;
  parcel: PbrTextureSet;
  awning: PbrTextureSet;
  neonSigns: NeonSignDef[];
  resolution: number;
  dispose: () => void;
}

/** Fast deterministic hash for tileable procedural noise. */
function hash2(x: number, y: number, period: number, seed: number): number {
  const px = ((x % period) + period) % period;
  const py = ((y % period) + period) % period;
  let n = Math.imul(px, 374761393) + Math.imul(py, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileableValueNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = hash2(ix, iy, freq, seed);
  const n10 = hash2(ix + 1, iy, freq, seed);
  const n01 = hash2(ix, iy + 1, freq, seed);
  const n11 = hash2(ix + 1, iy + 1, freq, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function tileableFbm(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += tileableValueNoise(u, v, f, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** Converts a scalar height buffer (0..1) into a crisp tangent-space RGB normal map. */
function buildNormalFromHeight(height: Float32Array, size: number, strength: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = height[ym * size + xm];
      const t = height[ym * size + x];
      const tr = height[ym * size + xp];
      const l = height[y * size + xm];
      const r = height[y * size + xp];
      const bl = height[yp * size + xm];
      const b = height[yp * size + x];
      const br = height[yp * size + xp];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function configureTexture(tex: THREE.CanvasTexture, isColor: boolean, maxAniso: number, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createRoadSet(size: number, maxAniso: number, variant: 'market' | 'rooftop' | 'metro'): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [aoC, aoCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const aoImg = aoCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const height = new Float32Array(size * size);

  const seed = variant === 'market' ? 11 : variant === 'rooftop' ? 47 : 89;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const p = idx * 4;

      const macro = tileableFbm(u, v, 6, 4, seed);
      const fine = tileableFbm(u, v, 32, 3, seed + 17);
      const puddleMask = tileableFbm(u, v, 4, 3, seed + 101);
      const isPuddle = THREE.MathUtils.smoothstep(puddleMask, 0.46, 0.74);

      // Subtle tire track darkening along lane centers
      const lanePos = Math.abs(((u * 3) % 1) - 0.5);
      const trackWear = THREE.MathUtils.smoothstep(0.32, 0.08, Math.abs(lanePos - 0.16));

      let baseR = 20;
      let baseG = 26;
      let baseB = 33;
      let h = fine * 0.25 + macro * 0.15;
      let ao = 0.88 + macro * 0.12;
      let rough = 0.5 + fine * 0.22 - trackWear * 0.14;
      let metal = 0.1;

      if (variant === 'rooftop') {
        // Concrete roof slab grid with beveled expansion joints
        const gx = Math.min((u * 4) % 1, 1 - ((u * 4) % 1));
        const gy = Math.min((v * 4) % 1, 1 - ((v * 4) % 1));
        const seam = Math.min(gx, gy) < 0.022 ? 1 : 0;
        baseR = 40 + macro * 18;
        baseG = 49 + macro * 20;
        baseB = 58 + macro * 22;
        if (seam) {
          h *= 0.2;
          ao = 0.42;
          baseR *= 0.58;
          baseG *= 0.58;
          baseB *= 0.58;
          rough = 0.74;
        }
        rough = THREE.MathUtils.lerp(rough + 0.08, 0.06, isPuddle);
        metal = THREE.MathUtils.lerp(0.06, 0.42, isPuddle);
      } else if (variant === 'metro') {
        // Dark ribbed railbed concrete with recessed sleepers
        const sleeper = Math.sin(v * Math.PI * 16) > 0.72 ? 1 : 0;
        baseR = 20 + macro * 12;
        baseG = 25 + macro * 14;
        baseB = 32 + macro * 16;
        if (sleeper) {
          h = 0.68 + fine * 0.08;
          baseR += 10;
          baseG += 10;
          baseB += 12;
        } else {
          h *= 0.5;
          ao *= 0.82;
        }
        rough = THREE.MathUtils.lerp(0.38 + fine * 0.18, 0.05, isPuddle);
        metal = THREE.MathUtils.lerp(0.14, 0.48, isPuddle);
      } else {
        // Rain-slicked monsoon asphalt with fine aggregate grain & subtle hairline cracks
        const crackNoise = Math.abs(tileableFbm(u, v, 8, 3, seed + 211) - 0.5);
        const crack = crackNoise < 0.008 ? 1 - crackNoise / 0.008 : 0;
        baseR = 16 + macro * 12 + fine * 8 - trackWear * 4;
        baseG = 22 + macro * 14 + fine * 9 - trackWear * 4;
        baseB = 28 + macro * 16 + fine * 10 - trackWear * 3;
        if (crack > 0) {
          h -= crack * 0.25;
          ao *= 1 - crack * 0.35;
          baseR *= 0.7;
          baseG *= 0.7;
          baseB *= 0.7;
        }
        rough = THREE.MathUtils.lerp(rough, 0.06, isPuddle);
        metal = THREE.MathUtils.lerp(0.08, 0.44, isPuddle);
        // Darken wet puddle zones subtly while flattening puddle height cleanly
        baseR *= 1 - isPuddle * 0.22;
        baseG *= 1 - isPuddle * 0.18;
        baseB *= 1 - isPuddle * 0.12;
        h = THREE.MathUtils.lerp(h, 0.2, isPuddle);
      }

      // Edge curb grime AO
      const edgeDist = Math.min(u, 1 - u);
      const curbAo = THREE.MathUtils.smoothstep(edgeDist, 0.0, 0.09);
      ao *= 0.58 + curbAo * 0.42;

      height[idx] = h;
      aImg.data[p] = Math.min(255, Math.max(0, Math.round(baseR)));
      aImg.data[p + 1] = Math.min(255, Math.max(0, Math.round(baseG)));
      aImg.data[p + 2] = Math.min(255, Math.max(0, Math.round(baseB)));
      aImg.data[p + 3] = 255;

      const rv = Math.min(255, Math.max(0, Math.round(rough * 255)));
      rImg.data[p] = rv;
      rImg.data[p + 1] = rv;
      rImg.data[p + 2] = rv;
      rImg.data[p + 3] = 255;

      const av = Math.min(255, Math.max(0, Math.round(ao * 255)));
      aoImg.data[p] = av;
      aoImg.data[p + 1] = av;
      aoImg.data[p + 2] = av;
      aoImg.data[p + 3] = 255;

      const mv = Math.min(255, Math.max(0, Math.round(metal * 255)));
      mImg.data[p] = mv;
      mImg.data[p + 1] = mv;
      mImg.data[p + 2] = mv;
      mImg.data[p + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);

  const normalMap = buildNormalFromHeight(height, size, variant === 'rooftop' ? 3.2 : 2.5);
  normalMap.anisotropy = maxAniso;
  normalMap.repeat.set(1, 3);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedoC), true, maxAniso, 1, 3),
    normalMap,
    roughnessMap: configureTexture(new THREE.CanvasTexture(roughC), false, maxAniso, 1, 3),
    aoMap: configureTexture(new THREE.CanvasTexture(aoC), false, maxAniso, 1, 3),
    metalnessMap: configureTexture(new THREE.CanvasTexture(metalC), false, maxAniso, 1, 3),
  };
}

function createFacadeSet(size: number, maxAniso: number, variant: 'market' | 'rooftop'): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [emC, eCtx] = makeCanvas(size);
  const [aoC, aoCtx] = makeCanvas(size);

  const height = new Float32Array(size * size);
  const cols = variant === 'market' ? 6 : 8;
  const rows = variant === 'market' ? 8 : 12;
  const cellW = size / cols;
  const cellH = size / rows;

  // Base concrete / glass cladding
  aCtx.fillStyle = variant === 'market' ? '#1c2b36' : '#122230';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = variant === 'market' ? '#b8b8b8' : '#707070';
  rCtx.fillRect(0, 0, size, size);
  aoCtx.fillStyle = '#e5e5e5';
  aoCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Subtle architectural horizontal banding & rain streaks
  for (let i = 0; i < 64; i++) {
    const sx = ((i * 73) % 100) * 0.01 * size;
    const sw = size * (0.008 + ((i * 19) % 10) * 0.002);
    const alpha = 0.06 + ((i * 13) % 10) * 0.01;
    aCtx.fillStyle = `rgba(6, 12, 18, ${alpha})`;
    aCtx.fillRect(sx, 0, sw, size);
    rCtx.fillStyle = `rgba(40, 40, 40, ${alpha * 1.4})`;
    rCtx.fillRect(sx, 0, sw, size);
  }

  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor(r * cellH);
    // Floor ledge divider
    aCtx.fillStyle = '#111c24';
    aCtx.fillRect(0, y0, size, Math.max(2, Math.floor(cellH * 0.12)));
    aoCtx.fillStyle = '#707070';
    aoCtx.fillRect(0, y0, size, Math.max(2, Math.floor(cellH * 0.14)));

    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor(c * cellW);
      const padX = Math.floor(cellW * (variant === 'market' ? 0.16 : 0.09));
      const padY = Math.floor(cellH * (variant === 'market' ? 0.22 : 0.16));
      const wx = x0 + padX;
      const wy = y0 + padY;
      const ww = Math.max(4, Math.floor(cellW - padX * 2));
      const wh = Math.max(4, Math.floor(cellH - padY * 2));

      // Recessed sill shadow
      aoCtx.fillStyle = '#505050';
      aoCtx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
      rCtx.fillStyle = '#181818'; // Glossy rain-washed window pane
      rCtx.fillRect(wx, wy, ww, wh);

      const hSeed = hash2(c, r, 64, variant === 'market' ? 3 : 91);
      if (hSeed > 0.42) {
        // Lit interior apartment / office window
        const warm = hash2(c + 13, r + 5, 64, 7) > 0.36;
        const grad = eCtx.createLinearGradient(wx, wy, wx, wy + wh);
        if (warm) {
          grad.addColorStop(0, hSeed > 0.78 ? '#ffd091' : '#e69445');
          grad.addColorStop(1, '#613314');
          aCtx.fillStyle = '#b9783e';
        } else {
          grad.addColorStop(0, hSeed > 0.8 ? '#72f7ee' : '#2bc4c0');
          grad.addColorStop(1, '#0c4347');
          aCtx.fillStyle = '#257d80';
        }
        aCtx.fillRect(wx, wy, ww, wh);
        eCtx.fillStyle = grad;
        eCtx.fillRect(wx, wy, ww, wh);

        // Interior blinds / mullions for rich close-up detail
        if (hash2(c, r, 64, 29) > 0.5) {
          eCtx.fillStyle = 'rgba(0,0,0,0.42)';
          eCtx.fillRect(wx, wy, ww, wh * 0.36);
        }
        eCtx.fillStyle = '#070b0f';
        eCtx.fillRect(wx + ww * 0.48, wy, Math.max(2, ww * 0.06), wh);
      } else {
        // Dark reflective glass reflecting storm sky
        aCtx.fillStyle = '#0d1b26';
        aCtx.fillRect(wx, wy, ww, wh);
      }

      // Write recess height for normal map
      for (let py = Math.max(0, wy); py < Math.min(size, wy + wh); py++) {
        for (let px = Math.max(0, wx); px < Math.min(size, wx + ww); px++) {
          height[py * size + px] = 0.2;
        }
      }
      // Subtle frame lip
      for (let py = Math.max(0, y0); py < Math.min(size, y0 + Math.floor(cellH * 0.1)); py++) {
        for (let px = 0; px < size; px++) {
          height[py * size + px] = 0.92;
        }
      }
    }
  }

  // Fill non-window height with subtle concrete noise
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      if (height[idx] === 0) {
        height[idx] = 0.62 + tileableFbm(u, v, 16, 2, 13) * 0.18;
      }
    }
  }

  const normalMap = buildNormalFromHeight(height, size, 3.8);
  normalMap.anisotropy = maxAniso;

  return {
    map: configureTexture(new THREE.CanvasTexture(albedoC), true, maxAniso),
    normalMap,
    roughnessMap: configureTexture(new THREE.CanvasTexture(roughC), false, maxAniso),
    aoMap: configureTexture(new THREE.CanvasTexture(aoC), false, maxAniso),
    emissiveMap: configureTexture(new THREE.CanvasTexture(emC), true, maxAniso),
  };
}

function createMetroWallSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [aoC, aoCtx] = makeCanvas(size);
  const height = new Float32Array(size * size);

  const tilesX = 8;
  const tilesY = 16;
  const tw = size / tilesX;
  const th = size / tilesY;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const aoImg = aoCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = Math.floor(y / th);
    const ty = (y % th) / th;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const offset = row % 2 === 0 ? 0 : tw * 0.5;
      const tx = ((x + offset) % tw) / tw;
      const isGrout = tx < 0.055 || ty < 0.095;
      const grime = tileableFbm(u, v, 6, 3, 71);
      const damp = THREE.MathUtils.smoothstep(v, 0.55, 1.0);

      let r = 36 + grime * 24;
      let g = 47 + grime * 26;
      let b = 58 + grime * 30;
      let rough = 0.2 + grime * 0.16 - damp * 0.08;
      let ao = 0.94;
      let h = 0.8 + grime * 0.08;

      if (v > 0.62 && v < 0.68) {
        r = 196;
        g = 128;
        b = 52;
      }
      if (isGrout) {
        r *= 0.42;
        g *= 0.42;
        b *= 0.42;
        rough = 0.84;
        ao = 0.42;
        h = 0.18;
      }

      const idx = y * size + x;
      const p = idx * 4;
      height[idx] = h;
      aImg.data[p] = Math.round(r);
      aImg.data[p + 1] = Math.round(g);
      aImg.data[p + 2] = Math.round(b);
      aImg.data[p + 3] = 255;

      const rv = Math.round(Math.max(0.05, rough) * 255);
      rImg.data[p] = rv;
      rImg.data[p + 1] = rv;
      rImg.data[p + 2] = rv;
      rImg.data[p + 3] = 255;

      const av = Math.round(ao * 255);
      aoImg.data[p] = av;
      aoImg.data[p + 1] = av;
      aoImg.data[p + 2] = av;
      aoImg.data[p + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);

  const normalMap = buildNormalFromHeight(height, size, 3.2);
  normalMap.anisotropy = maxAniso;
  normalMap.repeat.set(3, 1);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedoC), true, maxAniso, 3, 1),
    normalMap,
    roughnessMap: configureTexture(new THREE.CanvasTexture(roughC), false, maxAniso, 3, 1),
    aoMap: configureTexture(new THREE.CanvasTexture(aoC), false, maxAniso, 3, 1),
  };
}

function createMetalSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const height = new Float32Array(size * size);

  aCtx.fillStyle = '#8b9dac';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#555555';
  rCtx.fillRect(0, 0, size, size);

  // Brushed horizontal micro-streaks
  for (let y = 0; y < size; y++) {
    const streak = hash2(0, y, size, 55);
    const tone = Math.round(115 + streak * 38);
    aCtx.fillStyle = `rgba(${tone}, ${tone + 12}, ${tone + 20}, 0.35)`;
    aCtx.fillRect(0, y, size, 1);
    const rTone = Math.round(58 + (1 - streak) * 58);
    rCtx.fillStyle = `rgb(${rTone},${rTone},${rTone})`;
    rCtx.fillRect(0, y, size, 1);
    for (let x = 0; x < size; x++) {
      height[y * size + x] = 0.5 + (streak - 0.5) * 0.28;
    }
  }

  // Panel seams + rivets
  const step = Math.floor(size / 2);
  aCtx.strokeStyle = 'rgba(20, 28, 36, 0.55)';
  aCtx.lineWidth = Math.max(2, size * 0.006);
  aCtx.strokeRect(2, 2, size - 4, size - 4);
  aCtx.beginPath();
  aCtx.moveTo(0, step);
  aCtx.lineTo(size, step);
  aCtx.stroke();

  const normalMap = buildNormalFromHeight(height, size, 1.8);
  normalMap.anisotropy = maxAniso;

  return {
    map: configureTexture(new THREE.CanvasTexture(albedoC), true, maxAniso),
    normalMap,
    roughnessMap: configureTexture(new THREE.CanvasTexture(roughC), false, maxAniso),
  };
}

function createHazardSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const height = new Float32Array(size * size);

  aCtx.fillStyle = '#182129';
  aCtx.fillRect(0, 0, size, size);
  aCtx.fillStyle = '#ff9234';
  const stripeW = size / 8;
  for (let x = -size; x < size * 2; x += stripeW * 2) {
    aCtx.beginPath();
    aCtx.moveTo(x, 0);
    aCtx.lineTo(x + stripeW, 0);
    aCtx.lineTo(x + stripeW - size * 0.45, size);
    aCtx.lineTo(x - size * 0.45, size);
    aCtx.closePath();
    aCtx.fill();
  }

  // Subtle scuff chips & wet streaks
  rCtx.fillStyle = '#606060';
  rCtx.fillRect(0, 0, size, size);
  for (let i = 0; i < 48; i++) {
    const sx = hash2(i, 1, 99, 17) * size;
    const sy = hash2(i, 2, 99, 17) * size;
    const sw = 8 + hash2(i, 3, 99, 17) * 28;
    aCtx.fillStyle = 'rgba(20, 26, 32, 0.35)';
    aCtx.fillRect(sx, sy, sw, 4);
    rCtx.fillStyle = '#c8c8c8';
    rCtx.fillRect(sx, sy, sw, 4);
  }
  for (let i = 0; i < height.length; i++) {
    height[i] = 0.5 + (i % 7) * 0.02;
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(albedoC), true, maxAniso),
    normalMap: buildNormalFromHeight(height, size, 1.2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(roughC), false, maxAniso),
  };
}

function createParcelSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const height = new Float32Array(size * size);

  aCtx.fillStyle = '#d99852';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, size, size);

  // Corrugated horizontal micro grain
  for (let y = 0; y < size; y += 2) {
    aCtx.fillStyle = y % 4 === 0 ? 'rgba(95, 58, 22, 0.14)' : 'rgba(255, 225, 185, 0.06)';
    aCtx.fillRect(0, y, size, 1);
  }

  // Tape strip
  aCtx.fillStyle = '#ff7d2e';
  aCtx.fillRect(size * 0.42, 0, size * 0.16, size);
  rCtx.fillStyle = '#404040'; // Glossy packing tape
  rCtx.fillRect(size * 0.42, 0, size * 0.16, size);

  // Shipping label (original brand: KESTREL EXPRESS)
  aCtx.fillStyle = '#eef3f6';
  aCtx.fillRect(size * 0.1, size * 0.14, size * 0.28, size * 0.34);
  aCtx.fillStyle = '#12202b';
  aCtx.font = `bold ${Math.floor(size * 0.055)}px system-ui, sans-serif`;
  aCtx.fillText('KESTREL', size * 0.125, size * 0.23);
  aCtx.fillStyle = '#ff7d2e';
  aCtx.font = `bold ${Math.floor(size * 0.036)}px system-ui, sans-serif`;
  aCtx.fillText('PRIORITY', size * 0.125, size * 0.28);
  // Barcode lines
  aCtx.fillStyle = '#12202b';
  for (let b = 0; b < 16; b++) {
    const bw = b % 3 === 0 ? 4 : 2;
    aCtx.fillRect(size * 0.125 + b * (size * 0.014), size * 0.32, bw, size * 0.12);
  }

  for (let i = 0; i < height.length; i++) {
    height[i] = 0.5 + Math.sin(Math.floor(i / size) * 0.8) * 0.12;
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(albedoC), true, maxAniso),
    normalMap: buildNormalFromHeight(height, size, 1.5),
    roughnessMap: configureTexture(new THREE.CanvasTexture(roughC), false, maxAniso),
  };
}

function createAwningSet(size: number, maxAniso: number): PbrTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const height = new Float32Array(size * size);

  const stripes = 8;
  const sw = size / stripes;
  for (let i = 0; i < stripes; i++) {
    aCtx.fillStyle = i % 2 === 0 ? '#d85f2c' : '#e6e8ea';
    aCtx.fillRect(i * sw, 0, sw, size);
  }
  rCtx.fillStyle = '#9c9c9c';
  rCtx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      height[y * size + x] = 0.5 + Math.sin((x / sw) * Math.PI * 2) * 0.25;
    }
  }
  return {
    map: configureTexture(new THREE.CanvasTexture(albedoC), true, maxAniso),
    normalMap: buildNormalFromHeight(height, size, 1.6),
    roughnessMap: configureTexture(new THREE.CanvasTexture(roughC), false, maxAniso),
  };
}

function createNeonSigns(): NeonSignDef[] {
  const defs = [
    { label: 'KESTREL', sub: 'PARCEL CO.', fg: '#ffaa54', bg: '#160d0a', border: '#ff7d30', aspect: 2.6 },
    { label: 'NOODLE LAB', sub: '24H HOT', fg: '#49f7eb', bg: '#071c20', border: '#22d9cc', aspect: 2.6 },
    { label: 'MONSOON TEA', sub: 'NIGHT BAR', fg: '#ff9360', bg: '#1c1012', border: '#ff6938', aspect: 2.6 },
    { label: 'VOLT BIKE', sub: 'E-CHARGE', fg: '#5bf5e4', bg: '#071a1f', border: '#2ee6d6', aspect: 2.6 },
    { label: 'BLUE KOI', sub: 'KITCHEN', fg: '#68e8ff', bg: '#081826', border: '#38bdf8', aspect: 2.6 },
    { label: 'SOLAR RAMEN', sub: 'EXPRESS', fg: '#ffd066', bg: '#1a1409', border: '#ffaa33', aspect: 2.6 },
    { label: 'PULSE', sub: 'ARCADE', fg: '#4cf7df', bg: '#071d1d', border: '#2ee6d6', aspect: 1.0 },
    { label: 'NIGHT POST', sub: 'DROP BOX', fg: '#ffaa4d', bg: '#18110b', border: '#ff8a2e', aspect: 2.6 },
  ];

  return defs.map((d) => {
    const w = 512;
    const h = Math.round(512 / d.aspect);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = d.bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = d.border;
    ctx.lineWidth = 10;
    ctx.shadowColor = d.border;
    ctx.shadowBlur = 18;
    ctx.strokeRect(12, 12, w - 24, h - 24);

    ctx.textAlign = 'center';
    ctx.fillStyle = d.fg;
    ctx.shadowColor = d.fg;
    ctx.shadowBlur = 22;
    ctx.font = `700 ${d.aspect < 1.5 ? 86 : 62}px system-ui, sans-serif`;
    ctx.fillText(d.label, w / 2, h * (d.aspect < 1.5 ? 0.52 : 0.54));

    ctx.shadowBlur = 10;
    ctx.fillStyle = '#e8f4f8';
    ctx.font = `600 ${d.aspect < 1.5 ? 36 : 26}px system-ui, sans-serif`;
    ctx.fillText(d.sub, w / 2, h * (d.aspect < 1.5 ? 0.72 : 0.8));

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return {
      texture: tex,
      emissiveColor: new THREE.Color(d.border).getHex(),
      aspect: d.aspect,
    };
  });
}

/**
 * Generates an HDR equirectangular sky & neon city reflection dome and converts it
 * through PMREMGenerator so every wet surface, puddle, rail, and visor receives rich reflections.
 */
function createProceduralHdriEnv(renderer: THREE.WebGLRenderer): THREE.Texture {
  const width = 512;
  const height = 256;
  const data = new Float32Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1); // 0 top, 1 bottom
    const theta = v * Math.PI;
    const elev = Math.cos(theta); // +1 zenith, 0 horizon, -1 nadir
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const phi = u * Math.PI * 2;
      const idx = (y * width + x) * 4;

      // Moody teal-slate monsoon sky gradient
      let r = 0.04;
      let g = 0.11;
      let b = 0.17;

      if (elev > 0) {
        const cloud = tileableFbm(u, v * 0.5 + 0.1, 6, 3, 23);
        const skyT = Math.pow(elev, 0.65);
        r = THREE.MathUtils.lerp(0.14, 0.025, skyT) + cloud * 0.06;
        g = THREE.MathUtils.lerp(0.28, 0.075, skyT) + cloud * 0.09;
        b = THREE.MathUtils.lerp(0.36, 0.14, skyT) + cloud * 0.11;

        // Soft diffused moon glow through storm clouds
        const moonDir = Math.max(0, Math.sin(theta) * Math.cos(phi - 0.85) * 0.72 + elev * 0.68);
        const moonGlow = Math.pow(moonDir, 22) * 3.6 + Math.pow(moonDir, 5) * 0.4;
        r += moonGlow * 0.55;
        g += moonGlow * 0.85;
        b += moonGlow * 1.0;
      } else {
        // Dark wet ground bounce
        r = 0.03;
        g = 0.06;
        b = 0.09;
      }

      // High-intensity horizon neon reflection strips (teal left / warm amber right!)
      const horizonBand = Math.exp(-Math.pow((elev - 0.03) / 0.11, 2));
      const neonLeft = Math.pow(Math.max(0, Math.sin(phi)), 3) * horizonBand * 4.5;
      const neonRight = Math.pow(Math.max(0, -Math.sin(phi)), 3) * horizonBand * 4.8;
      const signPulse = 0.6 + 0.4 * Math.sin(phi * 14);

      r += neonRight * signPulse * 1.45 + neonLeft * signPulse * 0.1;
      g += neonRight * signPulse * 0.62 + neonLeft * signPulse * 0.95;
      b += neonRight * signPulse * 0.18 + neonLeft * signPulse * 1.05;

      // Overhead warm streetlamp dots along street axis
      const lamp = Math.pow(Math.max(0, Math.cos(phi * 2)), 20) * Math.exp(-Math.pow((elev - 0.34) / 0.07, 2)) * 2.8;
      r += lamp * 1.25;
      g += lamp * 0.85;
      b += lamp * 0.45;

      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 1.0;
    }
  }

  const eqTex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  eqTex.mapping = THREE.EquirectangularReflectionMapping;
  eqTex.colorSpace = THREE.LinearSRGBColorSpace;
  eqTex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromEquirectangular(eqTex);
  eqTex.dispose();
  pmrem.dispose();
  return rt.texture;
}

/**
 * Generates a cinematic Teal-and-Orange 32x32x32 3D LUT texture for postprocessing.
 * Shadows shift subtly cool teal; highlights bloom warm amber-orange with filmic S-curve contrast.
 */
function createTealOrangeLut(): THREE.Data3DTexture {
  const size = 32;
  const data = new Uint8Array(size * size * size * 4);

  const sCurve = (x: number): number => {
    const c = Math.max(0, Math.min(1, x));
    return c * c * (3 - 2 * c);
  };

  let idx = 0;
  for (let b = 0; b < size; b++) {
    const bf = b / (size - 1);
    for (let g = 0; g < size; g++) {
      const gf = g / (size - 1);
      for (let r = 0; r < size; r++) {
        const rf = r / (size - 1);
        const luma = rf * 0.299 + gf * 0.587 + bf * 0.114;

        // Shadow mask (strong in lows) & highlight mask (strong in highs)
        const shadowW = Math.pow(1 - luma, 1.8);
        const highW = Math.pow(luma, 1.45);

        let nr = rf + highW * 0.095 - shadowW * 0.048;
        let ng = gf + highW * 0.022 + shadowW * 0.024;
        let nb = bf - highW * 0.075 + shadowW * 0.068;

        // Gentle filmic contrast blend
        nr = THREE.MathUtils.lerp(nr, sCurve(nr), 0.28);
        ng = THREE.MathUtils.lerp(ng, sCurve(ng), 0.24);
        nb = THREE.MathUtils.lerp(nb, sCurve(nb), 0.22);

        // Mild saturation polish
        const nl = nr * 0.299 + ng * 0.587 + nb * 0.114;
        nr = nl + (nr - nl) * 1.12;
        ng = nl + (ng - nl) * 1.08;
        nb = nl + (nb - nl) * 1.06;

        data[idx++] = Math.round(Math.max(0, Math.min(1, nr)) * 255);
        data[idx++] = Math.round(Math.max(0, Math.min(1, ng)) * 255);
        data[idx++] = Math.round(Math.max(0, Math.min(1, nb)) * 255);
        data[idx++] = 255;
      }
    }
  }

  const lut = new THREE.Data3DTexture(data, size, size, size);
  lut.format = THREE.RGBAFormat;
  lut.type = THREE.UnsignedByteType;
  lut.minFilter = THREE.LinearFilter;
  lut.magFilter = THREE.LinearFilter;
  lut.wrapS = THREE.ClampToEdgeWrapping;
  lut.wrapT = THREE.ClampToEdgeWrapping;
  lut.wrapR = THREE.ClampToEdgeWrapping;
  lut.unpackAlignment = 1;
  lut.needsUpdate = true;
  return lut;
}

/**
 * Builds the complete procedural PBR material texture library asynchronously so the loading
 * screen progress bar stays responsive on every device.
 */
export async function buildMaterialLibrary(
  renderer: THREE.WebGLRenderer,
  quality: QualityPreset,
  onProgress?: (pct: number, label: string) => void,
): Promise<MaterialLibrary> {
  const maxAniso = Math.min(quality === 'high' ? 8 : 4, renderer.capabilities.getMaxAnisotropy());
  const heroRes = quality === 'low' ? 512 : quality === 'medium' ? 1024 : 1024;
  const subRes = quality === 'low' ? 256 : 512;

  const report = async (pct: number, label: string) => {
    onProgress?.(pct, label);
    await tick();
  };

  await report(10, 'Synthesizing monsoon HDRI sky dome…');
  const envMap = createProceduralHdriEnv(renderer);

  await report(24, 'Baking wet asphalt albedo, normal, roughness & AO maps…');
  const road = createRoadSet(heroRes, maxAniso, 'market');

  await report(38, 'Generating rooftop concrete & metro railbed PBR sets…');
  const rooftop = createRoadSet(subRes, maxAniso, 'rooftop');
  const metroRoad = createRoadSet(subRes, maxAniso, 'metro');

  await report(52, 'Sculpting neon city facades & lit window emissive maps…');
  const facadeMarket = createFacadeSet(subRes, maxAniso, 'market');
  const facadeRooftop = createFacadeSet(subRes, maxAniso, 'rooftop');

  await report(66, 'Tiling subway ceramic walls & brushed steel maps…');
  const metroWall = createMetroWallSet(subRes, maxAniso);
  const metal = createMetalSet(subRes, maxAniso);

  await report(78, 'Painting hazard graphics, Kestrel Express parcels & awnings…');
  const hazard = createHazardSet(subRes, maxAniso);
  const parcel = createParcelSet(subRes, maxAniso);
  const awning = createAwningSet(256, maxAniso);

  await report(88, 'Illuminating original neon shop signs…');
  const neonSigns = createNeonSigns();

  await report(96, 'Grading cinematic teal-and-orange 3D LUT…');
  const colorLut = createTealOrangeLut();

  await report(100, 'Ready to run');

  const disposeSet = (set: PbrTextureSet) => {
    set.map.dispose();
    set.normalMap.dispose();
    set.roughnessMap.dispose();
    set.metalnessMap?.dispose();
    set.aoMap?.dispose();
    set.emissiveMap?.dispose();
  };

  return {
    envMap,
    colorLut,
    road,
    rooftop,
    metroRoad,
    facadeMarket,
    facadeRooftop,
    metroWall,
    metal,
    hazard,
    parcel,
    awning,
    neonSigns,
    resolution: heroRes,
    dispose: () => {
      envMap.dispose();
      colorLut.dispose();
      disposeSet(road);
      disposeSet(rooftop);
      disposeSet(metroRoad);
      disposeSet(facadeMarket);
      disposeSet(facadeRooftop);
      disposeSet(metroWall);
      disposeSet(metal);
      disposeSet(hazard);
      disposeSet(parcel);
      disposeSet(awning);
      neonSigns.forEach((s) => s.texture.dispose());
    },
  };
}
