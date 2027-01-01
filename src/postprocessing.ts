import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  DepthOfFieldEffect,
  Effect,
  EffectComposer,
  EffectPass,
  LUT3DEffect,
  NoiseEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import type { GameSettings, QualityPreset } from './types';

const SPEED_BLUR_FRAGMENT = /* glsl */ `
uniform float uStrength;
uniform vec2 uCenter;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (uStrength <= 0.001) {
    outputColor = inputColor;
    return;
  }
  vec2 dir = uv - uCenter;
  float dist = length(dir);
  vec2 offset = dir * uStrength * (0.045 * dist + 0.015);

  vec4 sum = inputColor;
  sum += texture2D(inputBuffer, uv - offset * 0.35);
  sum += texture2D(inputBuffer, uv - offset * 0.70);
  sum += texture2D(inputBuffer, uv - offset * 1.05);
  sum += texture2D(inputBuffer, uv - offset * 1.45);
  sum += texture2D(inputBuffer, uv - offset * 1.85);
  outputColor = sum / 6.0;
}
`;

class SpeedMotionBlurEffect extends Effect {
  constructor() {
    super('SpeedMotionBlurEffect', SPEED_BLUR_FRAGMENT, {
      uniforms: new Map<string, THREE.Uniform<unknown>>([
        ['uStrength', new THREE.Uniform(0)],
        ['uCenter', new THREE.Uniform(new THREE.Vector2(0.5, 0.44))],
      ]),
    });
  }

  setStrength(value: number): void {
    const u = this.uniforms.get('uStrength');
    if (u) u.value = value;
  }
}

/**
 * Full post-processing stack using pmndrs `postprocessing` + `N8AOPostPass`:
 * - Ambient occlusion (N8AO, half-res on Medium/High)
 * - Depth of Field in Main Menu only
 * - Speed-based radial Motion Blur (toggleable)
 * - Selective Bloom on neon signs, visor, rails, headlamps, sparks
 * - Cinematic Teal-and-Orange 3D LUT color grade
 * - Vignette + toggleable light Film Grain + ACES Filmic tone mapping
 */
export class PostProcessingPipeline {
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly n8aoPass: N8AOPostPass | null;
  private readonly bloom: BloomEffect;
  private readonly motionBlur: SpeedMotionBlurEffect;
  private readonly dof: DepthOfFieldEffect;
  private readonly lutEffect: LUT3DEffect;
  private readonly vignette: VignetteEffect;
  private readonly noise: NoiseEffect;
  private readonly toneMapping: ToneMappingEffect;
  private quality: QualityPreset;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    lutTexture: THREE.Data3DTexture,
    settings: GameSettings,
  ) {
    this.quality = settings.quality;

    renderer.toneMapping = THREE.NoToneMapping;
    this.composer = new EffectComposer(renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: settings.quality === 'high' ? 2 : 0,
    });

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    let aoPass: N8AOPostPass | null = null;
    try {
      aoPass = new N8AOPostPass(scene, camera, renderer.domElement.width, renderer.domElement.height);
      aoPass.autosetGamma = false;
      aoPass.configuration.gammaCorrection = false;
      aoPass.configuration.halfRes = true;
      aoPass.configuration.color = new THREE.Color(0x030c14);
      aoPass.configuration.aoRadius = 2.6;
      aoPass.configuration.distanceFalloff = 1.25;
      aoPass.configuration.intensity = 2.2;
      aoPass.configuration.aoSamples = settings.quality === 'high' ? 12 : 8;
      aoPass.configuration.denoiseSamples = 6;
      aoPass.configuration.denoiseIterations = 1;
      aoPass.enabled = settings.quality !== 'low';
      this.composer.addPass(aoPass);
    } catch {
      aoPass = null;
    }
    this.n8aoPass = aoPass;

    this.motionBlur = new SpeedMotionBlurEffect();

    this.dof = new DepthOfFieldEffect(camera, {
      worldFocusDistance: 8.6,
      focalLength: 0.045,
      bokehScale: 2.2,
      height: 360,
    });
    this.dof.blendMode.opacity.value = 0.0;

    this.bloom = new BloomEffect({
      blendFunction: BlendFunction.ADD,
      mipmapBlur: true,
      luminanceThreshold: 0.98,
      luminanceSmoothing: 0.28,
      intensity: settings.quality === 'low' ? 0.28 : 0.44,
    });

    this.lutEffect = new LUT3DEffect(lutTexture, {
      tetrahedralInterpolation: true,
    });

    this.vignette = new VignetteEffect({
      eskil: false,
      offset: 0.26,
      darkness: 0.44,
    });

    this.noise = new NoiseEffect({
      blendFunction: BlendFunction.OVERLAY,
      premultiply: false,
    });
    this.noise.blendMode.opacity.value = settings.filmGrain ? 0.055 : 0;

    this.toneMapping = new ToneMappingEffect({
      mode: ToneMappingMode.ACES_FILMIC,
    });

    const mainEffectPass = new EffectPass(
      camera,
      this.dof,
      this.motionBlur,
      this.bloom,
      this.lutEffect,
      this.vignette,
      this.noise,
      this.toneMapping,
    );
    this.composer.addPass(mainEffectPass);
  }

  applySettings(settings: GameSettings): void {
    this.quality = settings.quality;
    if (this.n8aoPass) {
      this.n8aoPass.enabled = settings.quality !== 'low';
      this.n8aoPass.configuration.aoSamples = settings.quality === 'high' ? 12 : 8;
      this.n8aoPass.configuration.halfRes = settings.quality !== 'high';
    }
    this.bloom.intensity = settings.quality === 'low' ? 0.28 : 0.44;
    this.noise.blendMode.opacity.value = settings.filmGrain ? 0.055 : 0;
    if (!settings.motionBlur) {
      this.motionBlur.setStrength(0);
    }
  }

  update(dt: number, isMenu: boolean, speedFactor: number, nearMissBoost: number, settings: GameSettings): void {
    // Depth of Field smoothly active in main menu only!
    const targetDof = isMenu && this.quality !== 'low' ? 0.72 : 0.0;
    const currDof = this.dof.blendMode.opacity.value;
    this.dof.blendMode.opacity.value = THREE.MathUtils.lerp(currDof, targetDof, Math.min(1, dt * 6));

    // Speed-based radial motion blur + crisp near-miss pulse
    if (settings.motionBlur && !isMenu) {
      const targetBlur = THREE.MathUtils.clamp(speedFactor * 0.65 + nearMissBoost * 0.45, 0, 1.0);
      this.motionBlur.setStrength(targetBlur);
    } else {
      this.motionBlur.setStrength(0);
    }
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height);
    this.n8aoPass?.setSize(width, height);
  }

  render(dt: number): void {
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
