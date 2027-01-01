# Parcel Panic: Neon Monsoon

A 3D endless-runner browser game built with **Three.js (WebGL2)**, **TypeScript**, **Vite**, **pmndrs `postprocessing`**, and **`N8AO`**.

Dash through a rain-drenched city across **Market Street**, **Rooftops**, and **Metro Tunnel** as a Kestrel Express courier. Steer, jump, slide, wall-run, grind rails, and zipline under procedural HDRI neon lighting and cinematic teal-and-orange color grading.

## Features

- **Core Gameplay**: 3-lane endless runner with keyboard (`WASD` / Arrows / `Space`) and touch/pointer swipe controls, coyote time, jump buffering, fast-fall, sliding, wall-running, rail grinding, ziplining, and roof-runnable express trams.
- **Obstacles & Branching Routes**: Trams (moving and parked), low/high barriers, scaffolding, puddles, delivery carts, collapsing neon signs, and overhead Route Gate forks every 30–45 seconds.
- **Procedural Geometry & PBR Materials**: `RoundedBoxGeometry` and `ExtrudeGeometry` models with offline-generated albedo, Sobel normal, roughness, metalness, AO, and emissive maps, plus original neon signs (`VOLT BIKE`, `NOODLE LAB`, `BLUE KOI`, `MONSOON TEA`, `SOLAR RAMEN`, `PULSE`, `KESTREL`, `NIGHT POST`).
- **Lighting, Shadows & Reflections**: Procedural equirectangular HDRI sky dome (`PMREMGenerator`), Cascaded Shadow Maps (`CSM`), and planar `Reflector` wet-road reflections on High quality.
- **Atmosphere & Particles**: Monsoon rain streaks, wet asphalt ripples, sidewalk steam plumes, grind/wall-run sparks, puddle splashes, coin bursts, crash debris, near-miss wind streaks, skyline beacons, and circling rooftop birds.
- **Post-Processing & Camera**: `N8AOPostPass` ambient occlusion, menu-only Depth of Field, custom GLSL speed-based radial motion blur, selective bloom, procedural teal-and-orange 3D LUT, vignette, film grain, ACES Filmic tone mapping, dynamic speed-widening FOV, lane lean, landing shake, and near-miss slow-motion.
- **Persistence & Audio**: Procedural Web Audio SFX, `localStorage` save for best score/distance/coins/settings, and `Low` / `Medium` / `High` quality presets with toggles for camera shake, motion blur, film grain, and mute.

## Controls

| Action | Keys / Touch |
| --- | --- |
| Move Lane | `A` / `D`, `←` / `→`, or swipe left/right |
| Jump / Latch (rail, wall-run, zipline) | `W`, `↑`, `Space`, or swipe up |
| Slide / Fast-fall | `S`, `↓`, or swipe down |
| Pause | `P` or `Esc` |
| Quick Restart (Game Over) | `R`, `Space`, or `Enter` |

## Getting Started

```bash
npm install
npm run dev
```

To type-check and build for production:

```bash
npm run build
npm run preview
```

## Project Structure

- `src/main.ts` — Async boot and loading screen wiring
- `src/game.ts` — Main Three.js loop, CSM shadows, collisions, camera, and input
- `src/player.ts` — Articulated courier controller and animations
- `src/track.ts` — Endless pooled track segments, route architecture, and street props
- `src/obstacles.ts` — Pooled obstacles, coins, route gates, and guaranteed-beatable patterns
- `src/materials.ts` — Procedural PBR textures, neon signs, HDRI sky dome, and 3D LUT
- `src/environment.ts` — Rain streaks, ripples, distant skyline, birds, and planar wet-road reflector
- `src/postprocessing.ts` — `EffectComposer`, `N8AO`, motion blur, bloom, DoF, LUT, and ACES
- `src/effects.ts` — Pooled spark, splash, dust, steam, coin, and streak particles
- `src/audio.ts` — Procedural Web Audio SFX synthesizer
- `src/ui.ts` & `src/style.css` — Loading screen, menu, HUD, pause, game over, and settings modal
- `src/save.ts` — `localStorage` persistence manager
- `src/types.ts` — Shared configuration constants and TypeScript types
- `src/utils/rng.ts` — Seeded Mulberry32 PRNG
