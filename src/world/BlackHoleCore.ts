import * as THREE from 'three';
import { GALAXY_CONFIG } from '../config/galaxyConfig';

const ACCRETION_VERTEX_SHADER = /* glsl */ `
  varying vec2 vLocalPos;

  void main() {
    vLocalPos = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ACCRETION_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uInnerRadius;
  uniform float uOuterRadius;
  uniform vec3 uColorHot;
  uniform vec3 uColorGold;
  uniform vec3 uColorCyan;

  varying vec2 vLocalPos;

  void main() {
    float r = length(vLocalPos);
    float radialT = clamp((r - uInnerRadius) / (uOuterRadius - uInnerRadius), 0.0, 1.0);

    float innerEdge = smoothstep(0.0, 0.06, radialT);
    float outerEdge = 1.0 - smoothstep(0.22, 1.0, radialT);
    float envelope = innerEdge * pow(outerEdge, 1.75);

    if (envelope <= 0.001) discard;

    float angle = atan(vLocalPos.y, vLocalPos.x);
    float shearA = sin(angle * 4.0 + 13.5 / (r + 0.3) - uTime * 1.85);
    float shearB = cos(angle * 9.0 + 8.5 / (r + 0.22) - uTime * 2.65);
    float shearC = sin(r * 14.0 - uTime * 1.2 + shearA * 1.5);
    float plasma = 0.72 + 0.28 * (shearA * 0.45 + shearB * 0.3 + shearC * 0.25);

    float innerRingBoost = exp(-radialT * 9.0) * 0.62;

    vec3 color = mix(uColorHot, uColorGold, smoothstep(0.0, 0.32, radialT));
    color = mix(color, uColorCyan, smoothstep(0.45, 0.96, radialT));

    float intensity = (envelope * plasma + innerRingBoost * innerEdge) * 0.92;
    float alpha = clamp(intensity * 0.85, 0.0, 1.0);

    gl_FragColor = vec4(color * intensity, alpha);
    #include <colorspace_fragment>
  }
`;

const POLAR_JETS_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uStartOffset;
  uniform float uJetHeight;
  uniform float uBaseRadius;
  uniform float uSpreadRadius;

  attribute float aDirection;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aAngle;
  attribute float aRadial;
  attribute float aScale;
  attribute float aColorMix;

  varying float vAlpha;
  varying float vColorMix;
  varying float vProgress;

  void main() {
    float progress = fract(aPhase + uTime * aSpeed);
    float y = aDirection * (uStartOffset + progress * uJetHeight);

    float coneRadius = mix(uBaseRadius, uSpreadRadius, pow(progress, 0.78)) * aRadial;
    float twist = aAngle + (progress * 3.4 - uTime * 0.42) * aDirection;

    vec3 pos = vec3(
      cos(twist) * coneRadius,
      y,
      sin(twist) * coneRadius
    );

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float sizeByLife = mix(1.0, 1.75, progress);
    float rawSize = aScale * sizeByLife * 62.0 * uPixelRatio / max(-mvPosition.z, 1.0);
    gl_PointSize = clamp(rawSize, 1.2, 18.0 * uPixelRatio);

    float fadeIn = smoothstep(0.0, 0.14, progress);
    float fadeOut = pow(1.0 - progress, 1.75);

    vAlpha = fadeIn * fadeOut * 0.44;
    vColorMix = aColorMix;
    vProgress = progress;
  }
`;

const POLAR_JETS_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorCore;
  uniform vec3 uColorWarm;
  uniform vec3 uColorCool;

  varying float vAlpha;
  varying float vColorMix;
  varying float vProgress;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float softGlow = pow(1.0 - dist * 2.0, 2.2);
    vec3 baseWarm = mix(uColorCore, uColorWarm, vColorMix);
    vec3 color = mix(baseWarm, uColorCool, smoothstep(0.15, 0.85, vProgress));

    float alpha = softGlow * vAlpha;
    gl_FragColor = vec4(color * (0.85 + softGlow * 0.45), alpha);
    #include <colorspace_fragment>
  }
`;

export class BlackHoleCore {
  public readonly group: THREE.Group;

  private readonly horizonGeometry: THREE.SphereGeometry;
  private readonly horizonMaterial: THREE.MeshBasicMaterial;
  private readonly accretionGeometry: THREE.RingGeometry;
  private readonly accretionMaterial: THREE.ShaderMaterial;
  private readonly photonRingTexture: THREE.CanvasTexture;
  private readonly photonRingMaterial: THREE.SpriteMaterial;
  private readonly coreGlowTexture: THREE.CanvasTexture;
  private readonly coreGlowMaterial: THREE.SpriteMaterial;
  private readonly jetsGeometry: THREE.BufferGeometry;
  private readonly jetsMaterial: THREE.ShaderMaterial;

  constructor() {
    this.group = new THREE.Group();

    const cfg = GALAXY_CONFIG.blackHole;
    const palette = GALAXY_CONFIG.palette;

    this.horizonGeometry = new THREE.SphereGeometry(cfg.horizonRadius, 40, 32);
    this.horizonMaterial = new THREE.MeshBasicMaterial({
      color: 0x000000,
      depthWrite: true,
      depthTest: true,
    });
    const horizonMesh = new THREE.Mesh(this.horizonGeometry, this.horizonMaterial);
    horizonMesh.renderOrder = 0;
    this.group.add(horizonMesh);

    this.photonRingTexture = this.createRadialTexture([
      [0.0, 'rgba(255, 244, 214, 0.0)'],
      [0.51, 'rgba(255, 244, 214, 0.15)'],
      [0.555, 'rgba(255, 244, 214, 0.95)'],
      [0.63, 'rgba(255, 210, 138, 0.58)'],
      [0.78, 'rgba(112, 214, 255, 0.16)'],
      [1.0, 'rgba(0, 0, 0, 0.0)'],
    ]);
    this.photonRingMaterial = new THREE.SpriteMaterial({
      map: this.photonRingTexture,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      opacity: 0.72,
    });
    const photonSprite = new THREE.Sprite(this.photonRingMaterial);
    photonSprite.scale.setScalar(cfg.photonHaloScale);
    photonSprite.renderOrder = 1;
    this.group.add(photonSprite);

    this.coreGlowTexture = this.createRadialTexture([
      [0.0, 'rgba(255, 244, 214, 0.36)'],
      [0.24, 'rgba(255, 210, 138, 0.22)'],
      [0.52, 'rgba(77, 166, 255, 0.08)'],
      [1.0, 'rgba(0, 0, 0, 0.0)'],
    ]);
    this.coreGlowMaterial = new THREE.SpriteMaterial({
      map: this.coreGlowTexture,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      opacity: 0.55,
    });
    const coreGlowSprite = new THREE.Sprite(this.coreGlowMaterial);
    coreGlowSprite.scale.setScalar(cfg.coreGlowScale);
    coreGlowSprite.renderOrder = 1;
    this.group.add(coreGlowSprite);

    this.accretionGeometry = new THREE.RingGeometry(
      cfg.accretionInnerRadius,
      cfg.accretionOuterRadius,
      96,
      3
    );
    this.accretionMaterial = new THREE.ShaderMaterial({
      vertexShader: ACCRETION_VERTEX_SHADER,
      fragmentShader: ACCRETION_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uInnerRadius: { value: cfg.accretionInnerRadius },
        uOuterRadius: { value: cfg.accretionOuterRadius },
        uColorHot: { value: new THREE.Color(palette.coreInner) },
        uColorGold: { value: new THREE.Color(palette.coreOuter) },
        uColorCyan: { value: new THREE.Color(palette.armInner) },
      },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    const accretionMesh = new THREE.Mesh(this.accretionGeometry, this.accretionMaterial);
    accretionMesh.rotation.x = -Math.PI * 0.5;
    accretionMesh.renderOrder = 2;
    this.group.add(accretionMesh);

    const jetCount = cfg.jetParticleCount;
    const dummyPositions = new Float32Array(jetCount * 3);
    const directions = new Float32Array(jetCount);
    const phases = new Float32Array(jetCount);
    const speeds = new Float32Array(jetCount);
    const angles = new Float32Array(jetCount);
    const radials = new Float32Array(jetCount);
    const scales = new Float32Array(jetCount);
    const colorMixes = new Float32Array(jetCount);

    for (let i = 0; i < jetCount; i++) {
      directions[i] = i % 2 === 0 ? 1.0 : -1.0;
      phases[i] = Math.random();
      speeds[i] = 0.045 + Math.random() * 0.065;
      angles[i] = Math.random() * Math.PI * 2;
      radials[i] = Math.pow(Math.random(), 0.65);
      scales[i] = 0.55 + Math.random() * 0.95;
      colorMixes[i] = Math.random();
    }

    this.jetsGeometry = new THREE.BufferGeometry();
    this.jetsGeometry.setAttribute('position', new THREE.BufferAttribute(dummyPositions, 3));
    this.jetsGeometry.setAttribute('aDirection', new THREE.BufferAttribute(directions, 1));
    this.jetsGeometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    this.jetsGeometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    this.jetsGeometry.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
    this.jetsGeometry.setAttribute('aRadial', new THREE.BufferAttribute(radials, 1));
    this.jetsGeometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    this.jetsGeometry.setAttribute('aColorMix', new THREE.BufferAttribute(colorMixes, 1));

    this.jetsMaterial = new THREE.ShaderMaterial({
      vertexShader: POLAR_JETS_VERTEX_SHADER,
      fragmentShader: POLAR_JETS_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: {
          value: Math.min(window.devicePixelRatio || 1, GALAXY_CONFIG.renderer.maxPixelRatio),
        },
        uStartOffset: { value: cfg.horizonRadius * 0.95 },
        uJetHeight: { value: cfg.jetHeight },
        uBaseRadius: { value: cfg.jetBaseRadius },
        uSpreadRadius: { value: cfg.jetSpreadRadius },
        uColorCore: { value: new THREE.Color(palette.coreInner) },
        uColorWarm: { value: new THREE.Color(palette.coreOuter) },
        uColorCool: { value: new THREE.Color(palette.armInner) },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    const polarJets = new THREE.Points(this.jetsGeometry, this.jetsMaterial);
    polarJets.frustumCulled = false;
    polarJets.renderOrder = 3;
    this.group.add(polarJets);
  }

  private createRadialTexture(stops: ReadonlyArray<readonly [number, string]>): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      const half = size * 0.5;
      const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
      for (const [offset, color] of stops) {
        gradient.addColorStop(offset, color);
      }
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  }

  public setPixelRatio(pixelRatio: number): void {
    this.jetsMaterial.uniforms.uPixelRatio.value = pixelRatio;
  }

  public update(elapsedTime: number): void {
    this.accretionMaterial.uniforms.uTime.value = elapsedTime;
    this.jetsMaterial.uniforms.uTime.value = elapsedTime;
  }

  public dispose(): void {
    this.group.removeFromParent();
    this.horizonGeometry.dispose();
    this.horizonMaterial.dispose();
    this.accretionGeometry.dispose();
    this.accretionMaterial.dispose();
    this.photonRingTexture.dispose();
    this.photonRingMaterial.dispose();
    this.coreGlowTexture.dispose();
    this.coreGlowMaterial.dispose();
    this.jetsGeometry.dispose();
    this.jetsMaterial.dispose();
  }
}
