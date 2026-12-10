import * as THREE from 'three';
import { GALAXY_CONFIG } from '../config/galaxyConfig';

const STREAK_VERTEX_SHADER = /* glsl */ `
  uniform float uProgress;

  attribute vec3 aTunnelSeed;
  attribute vec2 aCorner;
  attribute vec3 aColor;
  attribute float aSpeed;

  varying vec3 vColor;
  varying vec2 vUv;
  varying float vFade;

  void main() {
    float accelCurve = smoothstep(0.0, 0.22, uProgress) * (1.0 - smoothstep(0.62, 0.94, uProgress));
    float travel = pow(uProgress, 1.45) * 3.1 * aSpeed;
    float zNorm = fract(aTunnelSeed.z + travel);

    float headZ = mix(-92.0, 4.5, zNorm);
    float streakLength = (1.5 + accelCurve * 22.0 * aSpeed) * (0.35 + 0.65 * zNorm);
    float z = headZ - aCorner.y * streakLength;

    float radialExpand = mix(1.0, 1.38, smoothstep(0.55, 1.0, uProgress));
    float radius = aTunnelSeed.x * radialExpand;
    float angle = aTunnelSeed.y;

    vec2 radialDir = vec2(cos(angle), sin(angle));
    vec2 tangentDir = vec2(-radialDir.y, radialDir.x);

    float halfWidth = mix(0.032, 0.014, aCorner.y) * (0.7 + 0.5 * aSpeed);
    vec2 xy = radialDir * radius + tangentDir * (aCorner.x * halfWidth);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(xy, z, 1.0);

    float depthFade = smoothstep(-92.0, -48.0, headZ) * (1.0 - smoothstep(0.5, 4.5, headZ));
    float timelineFade = smoothstep(0.0, 0.1, uProgress) * (1.0 - smoothstep(0.7, 0.96, uProgress));

    vColor = aColor;
    vUv = vec2(aCorner.x * 0.5 + 0.5, aCorner.y);
    vFade = depthFade * timelineFade;
  }
`;

const STREAK_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying vec2 vUv;
  varying float vFade;

  void main() {
    if (vFade <= 0.001) discard;

    float crossGlow = 1.0 - abs(vUv.x * 2.0 - 1.0);
    crossGlow = pow(crossGlow, 1.75);

    float tailFade = pow(1.0 - vUv.y, 1.65);
    float headBoost = exp(-vUv.y * 7.0) * 0.55;

    float intensity = crossGlow * (tailFade + headBoost);
    float alpha = clamp(intensity * vFade * 0.92, 0.0, 1.0);

    gl_FragColor = vec4(vColor * (0.9 + headBoost), alpha);
    #include <colorspace_fragment>
  }
`;

const RING_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAGMENT_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform vec3 uColorCore;
  uniform vec3 uColorRose;
  uniform vec3 uColorDeep;

  varying vec2 vUv;

  void main() {
    float burstT = clamp((uProgress - 0.52) / 0.48, 0.0, 1.0);
    if (burstT <= 0.001 || burstT >= 0.999) discard;

    float dist = length(vUv);
    float ringRadius = pow(burstT, 0.72) * 1.15;
    float ringWidth = mix(0.055, 0.22, burstT);

    float ring = exp(-pow((dist - ringRadius) / ringWidth, 2.0));
    float centerFlash = exp(-dist * 4.2) * (1.0 - smoothstep(0.0, 0.52, burstT));

    float envelope = sin(burstT * 3.14159265);
    float fadeOut = 1.0 - smoothstep(0.55, 1.0, burstT);

    vec3 ringColor = mix(uColorCore, uColorRose, smoothstep(0.0, 0.52, dist));
    ringColor = mix(ringColor, uColorDeep, smoothstep(0.52, 1.08, dist));

    float strength = (ring * 0.8 + centerFlash * 0.64) * envelope * (0.45 + 0.55 * fadeOut);
    float alpha = clamp(strength, 0.0, 1.0);

    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(ringColor * (0.85 + strength * 0.4), alpha);
    #include <colorspace_fragment>
  }
`;

const STREAK_COUNT = 820;

export class WarpIntro {
  public static readonly DURATION_SEC = 2.2;

  public readonly group: THREE.Group;

  private readonly streakGeometry: THREE.BufferGeometry;
  private readonly streakMaterial: THREE.ShaderMaterial;
  private readonly ringGeometry: THREE.PlaneGeometry;
  private readonly ringMaterial: THREE.ShaderMaterial;

  private elapsed = 0;
  private active = false;
  private finished = false;
  private isDisposed = false;

  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;

    const palette = GALAXY_CONFIG.palette;
    const colorPool = [
      new THREE.Color(palette.champagneGold),
      new THREE.Color(palette.roseGold),
      new THREE.Color(palette.armInner),
      new THREE.Color(palette.armMid),
      new THREE.Color(palette.armOuter),
    ];

    const vertexCount = STREAK_COUNT * 4;
    const indexCount = STREAK_COUNT * 6;

    const dummyPositions = new Float32Array(vertexCount * 3);
    const tunnelSeeds = new Float32Array(vertexCount * 3);
    const corners = new Float32Array(vertexCount * 2);
    const colors = new Float32Array(vertexCount * 3);
    const speeds = new Float32Array(vertexCount);
    const indices = new Uint16Array(indexCount);

    const cornerCoords: readonly [number, number][] = [
      [-1, 0],
      [1, 0],
      [-1, 1],
      [1, 1],
    ];

    for (let i = 0; i < STREAK_COUNT; i++) {
      const radius = 1.35 + Math.pow(Math.random(), 0.82) * 21.5;
      const angle = Math.random() * Math.PI * 2;
      const zSeed = Math.random();
      const speed = 0.68 + Math.random() * 0.72;
      const streakColor = colorPool[i % colorPool.length];

      for (let c = 0; c < 4; c++) {
        const vIdx = i * 4 + c;
        const v3 = vIdx * 3;
        const v2 = vIdx * 2;

        tunnelSeeds[v3] = radius;
        tunnelSeeds[v3 + 1] = angle;
        tunnelSeeds[v3 + 2] = zSeed;

        corners[v2] = cornerCoords[c][0];
        corners[v2 + 1] = cornerCoords[c][1];

        colors[v3] = streakColor.r;
        colors[v3 + 1] = streakColor.g;
        colors[v3 + 2] = streakColor.b;

        speeds[vIdx] = speed;
      }

      const i6 = i * 6;
      const baseV = i * 4;
      indices[i6] = baseV;
      indices[i6 + 1] = baseV + 1;
      indices[i6 + 2] = baseV + 2;
      indices[i6 + 3] = baseV + 2;
      indices[i6 + 4] = baseV + 1;
      indices[i6 + 5] = baseV + 3;
    }

    this.streakGeometry = new THREE.BufferGeometry();
    this.streakGeometry.setAttribute('position', new THREE.BufferAttribute(dummyPositions, 3));
    this.streakGeometry.setAttribute('aTunnelSeed', new THREE.BufferAttribute(tunnelSeeds, 3));
    this.streakGeometry.setAttribute('aCorner', new THREE.BufferAttribute(corners, 2));
    this.streakGeometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    this.streakGeometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    this.streakGeometry.setIndex(new THREE.BufferAttribute(indices, 1));

    this.streakMaterial = new THREE.ShaderMaterial({
      vertexShader: STREAK_VERTEX_SHADER,
      fragmentShader: STREAK_FRAGMENT_SHADER,
      uniforms: {
        uProgress: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    const streakMesh = new THREE.Mesh(this.streakGeometry, this.streakMaterial);
    streakMesh.frustumCulled = false;
    streakMesh.renderOrder = 20;
    this.group.add(streakMesh);

    this.ringGeometry = new THREE.PlaneGeometry(18, 18);
    this.ringMaterial = new THREE.ShaderMaterial({
      vertexShader: RING_VERTEX_SHADER,
      fragmentShader: RING_FRAGMENT_SHADER,
      uniforms: {
        uProgress: { value: 0 },
        uColorCore: { value: new THREE.Color(palette.champagneGold) },
        uColorRose: { value: new THREE.Color(palette.roseGold) },
        uColorDeep: { value: new THREE.Color(palette.accretionEdge) },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });

    const ringMesh = new THREE.Mesh(this.ringGeometry, this.ringMaterial);
    ringMesh.position.z = -7.5;
    ringMesh.frustumCulled = false;
    ringMesh.renderOrder = 21;
    this.group.add(ringMesh);
  }

  public start(): void {
    if (this.isDisposed || this.finished || this.active) return;
    this.elapsed = 0;
    this.active = true;
    this.group.visible = true;
  }

  public isRunning(): boolean {
    return this.active && !this.finished;
  }

  public update(deltaTime: number, camera: THREE.PerspectiveCamera): boolean {
    if (!this.active || this.finished || this.isDisposed) return false;

    this.elapsed += deltaTime;
    const progress = THREE.MathUtils.clamp(this.elapsed / WarpIntro.DURATION_SEC, 0, 1);

    this.group.position.copy(camera.position);
    this.group.quaternion.copy(camera.quaternion);

    this.streakMaterial.uniforms.uProgress.value = progress;
    this.ringMaterial.uniforms.uProgress.value = progress;

    if (progress >= 1) {
      this.active = false;
      this.finished = true;
      this.group.visible = false;
      return true;
    }

    return false;
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.active = false;

    this.group.removeFromParent();
    this.streakGeometry.dispose();
    this.streakMaterial.dispose();
    this.ringGeometry.dispose();
    this.ringMaterial.dispose();
  }
}
