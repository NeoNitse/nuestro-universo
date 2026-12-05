import * as THREE from 'three';
import { GALAXY_CONFIG } from '../config/galaxyConfig';

const STARFIELD_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;

  attribute vec3 aColor;
  attribute float aScale;
  attribute float aPhase;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float twinkle = 0.8 + 0.2 * sin(uTime * 1.35 + aPhase);
    float rawSize = (280.0 + aScale * 480.0) * uPixelRatio / max(-mvPosition.z, 1.0);
    gl_PointSize = clamp(rawSize, 2.0 * uPixelRatio, 8.5 * uPixelRatio);

    vColor = aColor;
    vAlpha = (0.55 + 0.45 * aScale) * twinkle;
  }
`;

const STARFIELD_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float core = exp(-dist * 8.5);
    float halo = pow(1.0 - dist * 2.0, 2.0) * 0.45;
    float strength = core + halo;
    float alpha = clamp(strength * vAlpha, 0.0, 1.0);

    gl_FragColor = vec4(vColor * (0.85 + strength * 0.4), alpha);
    #include <colorspace_fragment>
  }
`;

export class Starfield {
  public readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    const { count, minRadius, maxRadius } = GALAXY_CONFIG.starfield;

    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const phases = new Float32Array(count);

    const spectralPalette = [
      new THREE.Color('#eef5ff'),
      new THREE.Color('#cfe6ff'),
      new THREE.Color(GALAXY_CONFIG.palette.coreInner),
      new THREE.Color(GALAXY_CONFIG.palette.coreOuter),
      new THREE.Color(GALAXY_CONFIG.palette.armInner),
      new THREE.Color('#6f82d9'),
    ];

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const radius = minRadius + (maxRadius - minRadius) * Math.pow(Math.random(), 0.75);

      const sinPhi = Math.sin(phi);
      positions[i3] = radius * sinPhi * Math.cos(theta);
      positions[i3 + 1] = radius * Math.cos(phi);
      positions[i3 + 2] = radius * sinPhi * Math.sin(theta);

      const starColor = spectralPalette[Math.floor(Math.random() * spectralPalette.length)];
      colors[i3] = starColor.r;
      colors[i3 + 1] = starColor.g;
      colors[i3 + 2] = starColor.b;

      scales[i] = Math.pow(Math.random(), 2.5);
      phases[i] = Math.random() * Math.PI * 2;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    this.geometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    this.geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this.material = new THREE.ShaderMaterial({
      vertexShader: STARFIELD_VERTEX_SHADER,
      fragmentShader: STARFIELD_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: {
          value: Math.min(window.devicePixelRatio || 1, GALAXY_CONFIG.renderer.maxPixelRatio),
        },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
  }

  public setPixelRatio(pixelRatio: number): void {
    this.material.uniforms.uPixelRatio.value = pixelRatio;
  }

  public update(elapsedTime: number, deltaTime: number): void {
    this.material.uniforms.uTime.value = elapsedTime;
    this.points.rotation.y += deltaTime * GALAXY_CONFIG.starfield.rotationSpeed;
  }

  public dispose(): void {
    this.points.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
