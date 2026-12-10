import * as THREE from 'three';
import { GALAXY_CONFIG } from '../config/galaxyConfig';

const GALAXY_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uMaxPointSize;

  attribute vec3 aColor;
  attribute float aScale;
  attribute float aAlpha;
  attribute float aSoftness;
  attribute float aTwinkle;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vSoftness;

  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float twinkle = 1.0 + (1.0 - aSoftness) * 0.14 * sin(uTime * 1.9 + aTwinkle);
    float rawSize = aScale * uPixelRatio / max(-mvPosition.z, 0.8);
    gl_PointSize = clamp(rawSize, 1.8 * uPixelRatio, uMaxPointSize * uPixelRatio);

    vColor = aColor;
    vAlpha = aAlpha * twinkle;
    vSoftness = aSoftness;
  }
`;

const GALAXY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uDim;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vSoftness;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float starCore = exp(-dist * 10.5);
    float starHalo = pow(1.0 - dist * 2.0, 2.2) * 0.48;
    float starProfile = starCore + starHalo;

    float nebulaProfile = pow(1.0 - dist * 2.0, 2.35);

    float profile = mix(starProfile, nebulaProfile, vSoftness);
    float alpha = clamp(profile * vAlpha * uDim, 0.0, 1.0);

    gl_FragColor = vec4(vColor * (0.78 + profile * 0.48), alpha);
    #include <colorspace_fragment>
  }
`;

export class SpiralGalaxy {
  public readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private currentDim = 1;

  constructor() {
    const cfg = GALAXY_CONFIG.galaxy;
    const palette = GALAXY_CONFIG.palette;
    const count = cfg.particleCount;

    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const alphas = new Float32Array(count);
    const softness = new Float32Array(count);
    const twinkles = new Float32Array(count);

    const cCoreInner = new THREE.Color(palette.coreInner);
    const cCoreOuter = new THREE.Color(palette.coreOuter);
    const cStarBridge = new THREE.Color(palette.starBridge);
    const cArmInner = new THREE.Color(palette.armInner);
    const cArmMid = new THREE.Color(palette.armMid);
    const cArmOuter = new THREE.Color(palette.armOuter);
    const cNebulaOuter = new THREE.Color(palette.nebulaOuter);
    const tempColor = new THREE.Color();

    const radiusSpan = cfg.outerRadius - cfg.innerRadius;
    const bulgeLimit = Math.floor(count * 0.16);
    const armLimit = Math.floor(count * 0.80);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const isBulge = i < bulgeLimit;
      const isNebula = i >= armLimit;

      let normalizedR: number;
      if (isBulge) {
        normalizedR = Math.pow(Math.random(), 1.9) * 0.22;
      } else if (isNebula) {
        normalizedR = 0.08 + Math.pow(Math.random(), 1.08) * 0.92;
      } else {
        normalizedR = Math.pow(Math.random(), 1.38);
      }

      const radius = cfg.innerRadius + normalizedR * radiusSpan;
      const branchIndex = i % cfg.branches;
      const baseBranchAngle = (branchIndex / cfg.branches) * Math.PI * 2;
      const logSpinAngle = Math.log(1.0 + normalizedR * 4.4) * cfg.spin;
      const organicWave = Math.sin(normalizedR * 9.5 + branchIndex * 1.57) * 0.09;

      let angularSpread: number;
      if (isBulge) {
        angularSpread = this.gaussianRandom() * 1.35;
      } else if (isNebula) {
        angularSpread = this.gaussianRandom() * (cfg.armSpread * 1.65 + normalizedR * 0.35);
      } else {
        const trailingBias = Math.pow(Math.random(), 2.2) * 0.18;
        angularSpread =
          this.gaussianRandom() * (cfg.armSpread * (0.42 + normalizedR * 0.68)) - trailingBias;
      }

      const finalAngle = baseBranchAngle + logSpinAngle + organicWave + angularSpread;
      const radialJitter = this.gaussianRandom() * (0.12 + normalizedR * 0.32);
      const finalRadius = Math.max(cfg.innerRadius * 0.96, radius + radialJitter);

      const corePlaneFlatten = THREE.MathUtils.smoothstep(normalizedR, 0.0, 0.09);
      const verticalSigma =
        THREE.MathUtils.lerp(
          cfg.verticalThicknessOuter,
          cfg.verticalThicknessCore,
          Math.exp(-normalizedR * 2.8)
        ) * THREE.MathUtils.lerp(0.18, 1.0, corePlaneFlatten);
      const ySpread = this.gaussianRandom() * verticalSigma * (isNebula ? 1.25 : 0.72);

      positions[i3] = Math.cos(finalAngle) * finalRadius;
      positions[i3 + 1] = ySpread;
      positions[i3 + 2] = Math.sin(finalAngle) * finalRadius;

      this.sampleGalaxyColor(
        normalizedR,
        Math.min(Math.abs(angularSpread) / 0.85, 1.0),
        isNebula,
        cCoreInner,
        cCoreOuter,
        cStarBridge,
        cArmInner,
        cArmMid,
        cArmOuter,
        cNebulaOuter,
        tempColor
      );

      colors[i3] = tempColor.r;
      colors[i3 + 1] = tempColor.g;
      colors[i3 + 2] = tempColor.b;

      if (isNebula) {
        scales[i] = 215.0 + Math.random() * 235.0;
        alphas[i] = 0.07 + Math.random() * 0.095;
        softness[i] = 1.0;
      } else if (isBulge) {
        scales[i] = 42.0 + Math.pow(Math.random(), 2.3) * 95.0;
        alphas[i] = 0.38 + Math.random() * 0.42;
        softness[i] = 0.15;
      } else {
        const isBrightClusterStar = Math.random() < 0.08;
        scales[i] = isBrightClusterStar
          ? 95.0 + Math.random() * 90.0
          : 34.0 + Math.pow(Math.random(), 2.1) * 76.0;
        alphas[i] = isBrightClusterStar ? 0.78 + Math.random() * 0.22 : 0.44 + Math.random() * 0.42;
        softness[i] = 0.0;
      }

      twinkles[i] = Math.random() * Math.PI * 2;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    this.geometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    this.geometry.setAttribute('aSoftness', new THREE.BufferAttribute(softness, 1));
    this.geometry.setAttribute('aTwinkle', new THREE.BufferAttribute(twinkles, 1));

    this.material = new THREE.ShaderMaterial({
      vertexShader: GALAXY_VERTEX_SHADER,
      fragmentShader: GALAXY_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: {
          value: Math.min(window.devicePixelRatio || 1, GALAXY_CONFIG.renderer.maxPixelRatio),
        },
        uMaxPointSize: { value: cfg.maxPointSize },
        uDim: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.renderOrder = 4;
  }

  private gaussianRandom(): number {
    let u = 0;
    let v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    const normal = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
    return THREE.MathUtils.clamp(normal * 0.5, -1.65, 1.65);
  }

  private sampleGalaxyColor(
    t: number,
    offSpine: number,
    isNebula: boolean,
    cCoreInner: THREE.Color,
    cCoreOuter: THREE.Color,
    cStarBridge: THREE.Color,
    cArmInner: THREE.Color,
    cArmMid: THREE.Color,
    cArmOuter: THREE.Color,
    cNebulaOuter: THREE.Color,
    out: THREE.Color
  ): void {
    if (t < 0.11) {
      out.lerpColors(cCoreInner, cCoreOuter, t / 0.11);
    } else if (t < 0.21) {
      out.lerpColors(cCoreOuter, cStarBridge, (t - 0.11) / 0.10);
    } else if (t < 0.42) {
      out.lerpColors(cStarBridge, cArmInner, (t - 0.21) / 0.21);
    } else if (t < 0.66) {
      out.lerpColors(cArmInner, cArmMid, (t - 0.42) / 0.24);
    } else if (t < 0.86) {
      out.lerpColors(cArmMid, cArmOuter, (t - 0.66) / 0.20);
    } else {
      out.lerpColors(cArmOuter, cNebulaOuter, (t - 0.86) / 0.14);
    }

    if (t > 0.18) {
      if (isNebula) {
        const nebulaTint = t > 0.55 ? cNebulaOuter : cArmOuter;
        out.lerp(nebulaTint, 0.35 + offSpine * 0.35);
      } else if (offSpine > 0.35) {
        out.lerp(cArmOuter, (offSpine - 0.35) * 0.52);
      } else if (t < 0.68 && Math.random() < 0.25) {
        out.lerp(cArmInner, 0.35);
      }
    }
  }

  public setPixelRatio(pixelRatio: number): void {
    this.material.uniforms.uPixelRatio.value = pixelRatio;
  }

  public update(
    elapsedTime: number,
    deltaTime: number,
    galaxyRotationY: number,
    hasFocus: boolean
  ): void {
    const targetDim = hasFocus ? 0.62 : 1.0;
    this.currentDim = THREE.MathUtils.lerp(
      this.currentDim,
      targetDim,
      1 - Math.exp(-5 * deltaTime)
    );

    this.material.uniforms.uTime.value = elapsedTime;
    this.material.uniforms.uDim.value = this.currentDim;
    this.points.rotation.set(0, galaxyRotationY, 0);
  }

  public dispose(): void {
    this.points.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
