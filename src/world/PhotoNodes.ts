import * as THREE from 'three';
import { GALAXY_CONFIG } from '../config/galaxyConfig';
import {
  PHOTO_MEMORIES,
  PhotoMemory,
  polarToCartesian,
  resolvePublicAssetPath,
} from '../data/memories';

export interface PhotoNodeEntry {
  readonly memory: PhotoMemory;
  readonly index: number;
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  readonly material: THREE.ShaderMaterial;
  readonly basePosition: THREE.Vector3;
  readonly floatPhase: number;
  readonly floatSpeed: number;
  currentScale: number;
  focusMix: number;
  brightness: number;
}

const CARD_CANVAS_WIDTH = 768;
const CARD_CANVAS_HEIGHT = 960;
const ORBIT_DUST_COUNT = 36;

const CARD_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CARD_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uFocusMix;
  uniform float uBrightness;
  uniform vec2 uTilt;

  varying vec2 vUv;

  void main() {
    vec4 texel = texture2D(uMap, vUv);
    if (texel.a <= 0.004) discard;

    vec3 color = texel.rgb * uBrightness;

    if (uFocusMix > 0.005) {
      bool inPhotoArea = vUv.x > 0.09 && vUv.x < 0.91 && vUv.y > 0.255 && vUv.y < 0.928;

      float sweepPhase = sin(uTime * 0.72) * 0.26 + uTilt.x * 0.48 - uTilt.y * 0.34;
      float diag = (vUv.x - 0.5) * 1.12 + (vUv.y - 0.5) * 0.78 - sweepPhase;

      float sharpSheen = exp(-pow(diag * 5.6, 2.0));
      float softSheen = exp(-pow(diag * 2.2, 2.0)) * 0.38;
      float sheenWeight = inPhotoArea ? 0.032 : 0.14;

      vec3 sheenColor = mix(vec3(1.0, 0.92, 0.76), vec3(0.44, 0.84, 1.0), clamp(vUv.x, 0.0, 1.0));
      color += sheenColor * (sharpSheen + softSheen) * sheenWeight * uFocusMix * texel.a;

      vec2 edgeDist = abs(vUv - 0.5) * 2.0;
      float rim = smoothstep(0.84, 0.96, max(edgeDist.x, edgeDist.y));
      color += vec3(0.45, 0.82, 1.0) * rim * 0.08 * uFocusMix * texel.a;
    }

    gl_FragColor = vec4(color, texel.a);
    #include <colorspace_fragment>
  }
`;

const AURA_HALO_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AURA_HALO_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColorWarm;
  uniform vec3 uColorCyan;
  uniform vec3 uColorDeep;

  varying vec2 vUv;

  void main() {
    if (uOpacity <= 0.002) discard;

    vec2 scaledUv = vec2(vUv.x * 1.08, vUv.y * 0.94);
    float dist = length(scaledUv);
    if (dist >= 1.0) discard;

    float radialGlow = pow(1.0 - dist, 2.25);
    float pulse = 0.92 + 0.08 * sin(uTime * 1.4);

    vec3 col = mix(uColorWarm, uColorCyan, smoothstep(0.12, 0.55, dist));
    col = mix(col, uColorDeep, smoothstep(0.52, 0.95, dist));

    float alpha = radialGlow * pulse * 0.52 * uOpacity;
    gl_FragColor = vec4(col * (0.85 + radialGlow * 0.4), alpha);
    #include <colorspace_fragment>
  }
`;

const ASTROLABE_RING_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColorGold;
  uniform vec3 uColorCyan;

  varying vec2 vUv;

  void main() {
    if (uOpacity <= 0.002) discard;

    float r = length(vUv);
    if (r > 0.99 || r < 0.42) discard;

    float angle = atan(vUv.y, vUv.x);

    float innerRing = exp(-pow((r - 0.72) / 0.009, 2.0));
    float arcMaskA = smoothstep(-0.15, 0.35, sin(angle * 2.0 - uTime * 0.48));
    float innerContribution = innerRing * (0.28 + 0.72 * arcMaskA);

    float outerRing = exp(-pow((r - 0.86) / 0.007, 2.0));
    float arcMaskB = smoothstep(0.1, 0.55, cos(angle * 3.0 + uTime * 0.36));
    float ticks = exp(-pow((r - 0.86) / 0.022, 2.0)) * pow(max(0.0, cos(angle * 24.0 + uTime * 0.36)), 18.0);
    float outerContribution = outerRing * (0.2 + 0.8 * arcMaskB) + ticks * 0.55;

    float softBand = exp(-pow((r - 0.79) / 0.085, 2.0)) * 0.12;

    vec3 color = uColorGold * innerContribution + uColorCyan * (outerContribution + softBand);
    float alpha = clamp((innerContribution * 0.72 + outerContribution * 0.65 + softBand) * uOpacity, 0.0, 1.0);

    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

const PARALLAX_FRAME_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColorGold;
  uniform vec3 uColorCyan;

  varying vec2 vUv;

  void main() {
    if (uOpacity <= 0.002) discard;

    vec2 p = abs(vUv) - vec2(0.79, 0.81);
    float roundBox = length(max(p, 0.0)) + min(max(p.x, p.y), 0.0) - 0.085;

    float borderLine = exp(-pow(roundBox / 0.014, 2.0));
    float softInner = smoothstep(0.02, -0.08, roundBox) * 0.14;

    vec3 col = mix(uColorGold, uColorCyan, clamp(vUv.x * 0.5 + 0.5, 0.0, 1.0));
    float alpha = clamp((borderLine * 0.58 + softInner) * uOpacity, 0.0, 1.0);

    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

const ORBIT_DUST_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uOpacity;

  attribute vec3 aOrbitParams;
  attribute float aScale;
  attribute float aColorMix;

  varying float vAlpha;
  varying float vColorMix;

  void main() {
    float radius = aOrbitParams.x;
    float baseAngle = aOrbitParams.y;
    float speed = aOrbitParams.z;

    float angle = baseAngle + uTime * speed;
    vec3 pos = vec3(
      cos(angle) * radius * 0.92,
      sin(angle) * radius * 1.08,
      sin(angle * 2.0 + baseAngle) * 0.09
    );

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float rawSize = aScale * 34.0 * uPixelRatio / max(-mvPosition.z, 0.8);
    gl_PointSize = clamp(rawSize, 1.6 * uPixelRatio, 12.0 * uPixelRatio);

    float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + baseAngle * 3.0);
    vAlpha = twinkle * uOpacity * 0.85;
    vColorMix = aColorMix;
  }
`;

const ORBIT_DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorGold;
  uniform vec3 uColorCyan;

  varying float vAlpha;
  varying float vColorMix;

  void main() {
    if (vAlpha <= 0.002) discard;

    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float glow = pow(1.0 - dist * 2.0, 2.1);
    vec3 col = mix(uColorGold, uColorCyan, vColorMix);

    gl_FragColor = vec4(col * (0.85 + glow * 0.45), glow * vAlpha);
    #include <colorspace_fragment>
  }
`;

export class PhotoNodes {
  public static readonly CARD_WORLD_WIDTH = 1.48;
  public static readonly CARD_WORLD_HEIGHT = 1.85;

  public readonly group: THREE.Group;

  private readonly sharedGeometry: THREE.PlaneGeometry;
  private readonly entries: PhotoNodeEntry[] = [];
  private readonly interactiveMeshes: THREE.Mesh[] = [];
  private readonly meshToEntry = new Map<THREE.Object3D, PhotoNodeEntry>();
  private readonly abortController = new AbortController();

  private readonly auraGroup: THREE.Group;
  private readonly haloGeometry: THREE.PlaneGeometry;
  private readonly haloMaterial: THREE.ShaderMaterial;
  private readonly ringGeometry: THREE.PlaneGeometry;
  private readonly ringMaterial: THREE.ShaderMaterial;
  private readonly backingGeometry: THREE.PlaneGeometry;
  private readonly backingMaterial: THREE.ShaderMaterial;
  private readonly backingMesh: THREE.Mesh;
  private readonly dustGeometry: THREE.BufferGeometry;
  private readonly dustMaterial: THREE.ShaderMaterial;

  private readonly invGroupQuaternion = new THREE.Quaternion();
  private readonly targetLocalQuaternion = new THREE.Quaternion();
  private readonly tiltEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tiltQuaternion = new THREE.Quaternion();
  private readonly halfTiltQuaternion = new THREE.Quaternion();
  private readonly composedCardQuaternion = new THREE.Quaternion();
  private readonly localForwardOffset = new THREE.Vector3();

  private readonly targetPointerTilt = new THREE.Vector2(0, 0);
  private readonly smoothPointerTilt = new THREE.Vector2(0, 0);

  private activeMemoryId: string | null = null;
  private lastFocusedEntry: PhotoNodeEntry | null = null;
  private auraOpacity = 0;
  private initializedBillboards = false;
  private isDisposed = false;

  constructor(maxAnisotropy: number) {
    this.group = new THREE.Group();
    this.sharedGeometry = new THREE.PlaneGeometry(
      PhotoNodes.CARD_WORLD_WIDTH,
      PhotoNodes.CARD_WORLD_HEIGHT
    );

    const safeAnisotropy = Math.min(4, Math.max(1, maxAnisotropy));

    PHOTO_MEMORIES.forEach((memory, index) => {
      const canvas = document.createElement('canvas');
      canvas.width = CARD_CANVAS_WIDTH;
      canvas.height = CARD_CANVAS_HEIGHT;

      this.renderCardCanvas(canvas, memory, index, null);

      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.anisotropy = safeAnisotropy;
      texture.needsUpdate = true;

      const material = new THREE.ShaderMaterial({
        vertexShader: CARD_VERTEX_SHADER,
        fragmentShader: CARD_FRAGMENT_SHADER,
        uniforms: {
          uMap: { value: texture },
          uTime: { value: 0 },
          uFocusMix: { value: 0 },
          uBrightness: { value: 1 },
          uTilt: { value: new THREE.Vector2(0, 0) },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
      });

      const mesh = new THREE.Mesh(this.sharedGeometry, material);
      const basePosition = polarToCartesian(memory.polar);
      mesh.position.copy(basePosition);
      mesh.renderOrder = 8;

      const entry: PhotoNodeEntry = {
        memory,
        index,
        mesh,
        canvas,
        texture,
        material,
        basePosition,
        floatPhase: index * 1.17 + 0.4,
        floatSpeed: 0.92 + (index % 3) * 0.14,
        currentScale: 1,
        focusMix: 0,
        brightness: 1,
      };

      this.entries.push(entry);
      this.interactiveMeshes.push(mesh);
      this.meshToEntry.set(mesh, entry);
      this.group.add(mesh);

      void this.loadMemoryImage(entry);
    });

    const palette = GALAXY_CONFIG.palette;
    const colorWarm = new THREE.Color(palette.coreOuter);
    const colorGold = new THREE.Color(palette.coreInner);
    const colorCyan = new THREE.Color(palette.armInner);
    const colorDeep = new THREE.Color(palette.armOuter);

    this.auraGroup = new THREE.Group();
    this.auraGroup.visible = false;

    this.haloGeometry = new THREE.PlaneGeometry(3.6, 4.1);
    this.haloMaterial = new THREE.ShaderMaterial({
      vertexShader: AURA_HALO_VERTEX_SHADER,
      fragmentShader: AURA_HALO_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uColorWarm: { value: colorWarm },
        uColorCyan: { value: colorCyan },
        uColorDeep: { value: colorDeep },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    const haloMesh = new THREE.Mesh(this.haloGeometry, this.haloMaterial);
    haloMesh.position.z = -0.12;
    haloMesh.renderOrder = 5;
    this.auraGroup.add(haloMesh);

    this.ringGeometry = new THREE.PlaneGeometry(3.05, 3.05);
    this.ringMaterial = new THREE.ShaderMaterial({
      vertexShader: AURA_HALO_VERTEX_SHADER,
      fragmentShader: ASTROLABE_RING_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uColorGold: { value: colorGold },
        uColorCyan: { value: colorCyan },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    const ringMesh = new THREE.Mesh(this.ringGeometry, this.ringMaterial);
    ringMesh.position.z = -0.075;
    ringMesh.renderOrder = 6;
    this.auraGroup.add(ringMesh);

    this.backingGeometry = new THREE.PlaneGeometry(1.82, 2.22);
    this.backingMaterial = new THREE.ShaderMaterial({
      vertexShader: AURA_HALO_VERTEX_SHADER,
      fragmentShader: PARALLAX_FRAME_FRAGMENT_SHADER,
      uniforms: {
        uOpacity: { value: 0 },
        uColorGold: { value: colorWarm },
        uColorCyan: { value: colorCyan },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this.backingMesh = new THREE.Mesh(this.backingGeometry, this.backingMaterial);
    this.backingMesh.position.z = -0.04;
    this.backingMesh.renderOrder = 7;
    this.auraGroup.add(this.backingMesh);

    const dummyDustPos = new Float32Array(ORBIT_DUST_COUNT * 3);
    const orbitParams = new Float32Array(ORBIT_DUST_COUNT * 3);
    const dustScales = new Float32Array(ORBIT_DUST_COUNT);
    const dustColorMix = new Float32Array(ORBIT_DUST_COUNT);

    for (let i = 0; i < ORBIT_DUST_COUNT; i++) {
      const i3 = i * 3;
      orbitParams[i3] = 1.02 + Math.random() * 0.46;
      orbitParams[i3 + 1] = (i / ORBIT_DUST_COUNT) * Math.PI * 2 + Math.random() * 0.25;
      orbitParams[i3 + 2] = (i % 2 === 0 ? 1 : -1) * (0.18 + Math.random() * 0.24);
      dustScales[i] = 0.55 + Math.random() * 0.85;
      dustColorMix[i] = i % 3 === 0 ? 0.15 : 0.85;
    }

    this.dustGeometry = new THREE.BufferGeometry();
    this.dustGeometry.setAttribute('position', new THREE.BufferAttribute(dummyDustPos, 3));
    this.dustGeometry.setAttribute('aOrbitParams', new THREE.BufferAttribute(orbitParams, 3));
    this.dustGeometry.setAttribute('aScale', new THREE.BufferAttribute(dustScales, 1));
    this.dustGeometry.setAttribute('aColorMix', new THREE.BufferAttribute(dustColorMix, 1));

    this.dustMaterial = new THREE.ShaderMaterial({
      vertexShader: ORBIT_DUST_VERTEX_SHADER,
      fragmentShader: ORBIT_DUST_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: {
          value: Math.min(window.devicePixelRatio || 1, GALAXY_CONFIG.renderer.maxPixelRatio),
        },
        uOpacity: { value: 0 },
        uColorGold: { value: colorGold },
        uColorCyan: { value: colorCyan },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    const dustPoints = new THREE.Points(this.dustGeometry, this.dustMaterial);
    dustPoints.frustumCulled = false;
    dustPoints.renderOrder = 7;
    this.auraGroup.add(dustPoints);

    this.group.add(this.auraGroup);
  }

  public getCount(): number {
    return this.entries.length;
  }

  public getEntryByIndex(index: number): PhotoNodeEntry | undefined {
    const count = this.entries.length;
    if (count === 0) return undefined;
    const wrapped = ((index % count) + count) % count;
    return this.entries[wrapped];
  }

  public getInteractiveMeshes(): THREE.Mesh[] {
    return this.interactiveMeshes;
  }

  public getEntryByObject(object: THREE.Object3D): PhotoNodeEntry | undefined {
    return this.meshToEntry.get(object);
  }

  public setActiveMemoryId(id: string | null): void {
    this.activeMemoryId = id;
    if (id !== null) {
      const found = this.entries.find((item) => item.memory.id === id);
      if (found) {
        this.lastFocusedEntry = found;
      }
    } else {
      this.targetPointerTilt.set(0, 0);
    }
  }

  public setPointerTilt(nx: number, ny: number): void {
    this.targetPointerTilt.set(
      THREE.MathUtils.clamp(nx, -1, 1),
      THREE.MathUtils.clamp(ny, -1, 1)
    );
  }

  public setPixelRatio(pixelRatio: number): void {
    this.dustMaterial.uniforms.uPixelRatio.value = pixelRatio;
  }

  public update(
    elapsedTime: number,
    deltaTime: number,
    cameraQuaternion: THREE.Quaternion,
    galaxyRotationY: number
  ): void {
    this.group.rotation.y = galaxyRotationY;
    this.group.quaternion.setFromEuler(this.group.rotation);

    this.invGroupQuaternion.copy(this.group.quaternion).invert();
    this.targetLocalQuaternion.multiplyQuaternions(this.invGroupQuaternion, cameraQuaternion);

    const billboardLerp = 1 - Math.exp(-10 * deltaTime);
    const focusLerp = 1 - Math.exp(-6.5 * deltaTime);
    const tiltLerp = 1 - Math.exp(-8 * deltaTime);

    this.smoothPointerTilt.lerp(this.targetPointerTilt, tiltLerp);

    const idleTiltX = Math.sin(elapsedTime * 0.85) * 0.16;
    const idleTiltY = Math.cos(elapsedTime * 0.68) * 0.12;
    const combinedTiltX = this.smoothPointerTilt.x * 0.82 + idleTiltX;
    const combinedTiltY = this.smoothPointerTilt.y * 0.82 + idleTiltY;

    this.tiltEuler.set(-combinedTiltY * 0.15, combinedTiltX * 0.17, 0);
    this.tiltQuaternion.setFromEuler(this.tiltEuler);

    this.tiltEuler.set(-combinedTiltY * 0.075, combinedTiltX * 0.085, 0);
    this.halfTiltQuaternion.setFromEuler(this.tiltEuler);

    const hasAnyFocus = this.activeMemoryId !== null;

    for (const entry of this.entries) {
      const isFocused = entry.memory.id === this.activeMemoryId;
      const targetFocusMix = isFocused ? 1 : 0;
      entry.focusMix = THREE.MathUtils.lerp(entry.focusMix, targetFocusMix, focusLerp);

      const targetBrightness = !hasAnyFocus || isFocused ? 1.0 : 0.44;
      entry.brightness = THREE.MathUtils.lerp(entry.brightness, targetBrightness, focusLerp);

      const floatAmplitude = THREE.MathUtils.lerp(0.13, 0.032, entry.focusMix);
      const floatOffset =
        Math.sin(elapsedTime * entry.floatSpeed + entry.floatPhase) * floatAmplitude;

      entry.mesh.position.set(
        entry.basePosition.x,
        entry.basePosition.y + floatOffset,
        entry.basePosition.z
      );

      if (entry.focusMix > 0.01) {
        this.localForwardOffset
          .set(0, 0, 0.055 * entry.focusMix)
          .applyQuaternion(this.targetLocalQuaternion);
        entry.mesh.position.add(this.localForwardOffset);
      }

      this.composedCardQuaternion.copy(this.targetLocalQuaternion);
      if (entry.focusMix > 0.005) {
        this.composedCardQuaternion.multiply(this.composedTilt(entry.focusMix));
      }

      if (!this.initializedBillboards) {
        entry.mesh.quaternion.copy(this.composedCardQuaternion);
      } else {
        entry.mesh.quaternion.slerp(this.composedCardQuaternion, billboardLerp);
      }

      const targetScale = isFocused ? 1.12 : 1.0;
      entry.currentScale = THREE.MathUtils.lerp(entry.currentScale, targetScale, focusLerp);
      entry.mesh.scale.setScalar(entry.currentScale);

      entry.material.uniforms.uTime.value = elapsedTime;
      entry.material.uniforms.uFocusMix.value = entry.focusMix;
      entry.material.uniforms.uBrightness.value = entry.brightness;
      (entry.material.uniforms.uTilt.value as THREE.Vector2).set(combinedTiltX, combinedTiltY);
    }

    const targetAuraOpacity = hasAnyFocus ? 1 : 0;
    this.auraOpacity = THREE.MathUtils.lerp(this.auraOpacity, targetAuraOpacity, focusLerp);

    if (this.auraOpacity > 0.005 && this.lastFocusedEntry) {
      this.auraGroup.visible = true;
      const host = this.lastFocusedEntry;
      const hostFloat =
        Math.sin(elapsedTime * host.floatSpeed + host.floatPhase) *
        THREE.MathUtils.lerp(0.13, 0.032, host.focusMix);

      this.auraGroup.position.set(
        host.basePosition.x,
        host.basePosition.y + hostFloat,
        host.basePosition.z
      );
      this.auraGroup.quaternion.copy(this.targetLocalQuaternion);
      this.backingMesh.quaternion.copy(this.halfTiltQuaternion);

      const auraScale = 0.92 + 0.08 * this.auraOpacity;
      this.auraGroup.scale.setScalar(auraScale);

      this.haloMaterial.uniforms.uTime.value = elapsedTime;
      this.haloMaterial.uniforms.uOpacity.value = this.auraOpacity;
      this.ringMaterial.uniforms.uTime.value = elapsedTime;
      this.ringMaterial.uniforms.uOpacity.value = this.auraOpacity;
      this.backingMaterial.uniforms.uOpacity.value = this.auraOpacity;
      this.dustMaterial.uniforms.uTime.value = elapsedTime;
      this.dustMaterial.uniforms.uOpacity.value = this.auraOpacity;
    } else {
      this.auraGroup.visible = false;
    }

    this.initializedBillboards = true;
  }

  private readonly tempIdentityQuat = new THREE.Quaternion();
  private readonly tempBlendedTiltQuat = new THREE.Quaternion();

  private composedTilt(amount: number): THREE.Quaternion {
    return this.tempBlendedTiltQuat
      .copy(this.tempIdentityQuat)
      .slerp(this.tiltQuaternion, amount);
  }

  private async loadMemoryImage(entry: PhotoNodeEntry): Promise<void> {
    const resolvedUrl = resolvePublicAssetPath(entry.memory.imagePath);

    try {
      const response = await fetch(resolvedUrl, { signal: this.abortController.signal });
      if (!response.ok) return;

      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.startsWith('image/')) return;

      const blob = await response.blob();
      if (this.isDisposed) return;

      const image = await this.decodeImageFromBlob(blob);
      if (this.isDisposed || !image) return;

      this.renderCardCanvas(entry.canvas, entry.memory, entry.index, image);
      entry.texture.needsUpdate = true;
    } catch {
      // Fallback placeholder already rendered cleanly
    }
  }

  private decodeImageFromBlob(blob: Blob): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      const objectUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.decoding = 'async';

      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      };

      img.src = objectUrl;
    });
  }

  private renderCardCanvas(
    canvas: HTMLCanvasElement,
    memory: PhotoMemory,
    index: number,
    image: HTMLImageElement | null
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, CARD_CANVAS_WIDTH, CARD_CANVAS_HEIGHT);

    const cardX = 38;
    const cardY = 38;
    const cardW = CARD_CANVAS_WIDTH - 76;
    const cardH = CARD_CANVAS_HEIGHT - 76;
    const cardRadius = 34;

    // Outer glass shadow & frosted sapphire body
    ctx.save();
    ctx.shadowColor = 'rgba(112, 214, 255, 0.4)';
    ctx.shadowBlur = 28;
    this.traceRoundedRect(ctx, cardX, cardY, cardW, cardH, cardRadius);
    const glassGradient = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
    glassGradient.addColorStop(0, 'rgba(9, 16, 38, 0.96)');
    glassGradient.addColorStop(0.5, 'rgba(13, 23, 54, 0.97)');
    glassGradient.addColorStop(1, 'rgba(18, 19, 50, 0.97)');
    ctx.fillStyle = glassGradient;
    ctx.fill();
    ctx.restore();

    // Primary luminous outer border
    ctx.save();
    this.traceRoundedRect(ctx, cardX, cardY, cardW, cardH, cardRadius);
    const borderGradient = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
    borderGradient.addColorStop(0, 'rgba(255, 244, 214, 0.85)');
    borderGradient.addColorStop(0.35, 'rgba(112, 214, 255, 0.85)');
    borderGradient.addColorStop(0.75, 'rgba(77, 166, 255, 0.65)');
    borderGradient.addColorStop(1, 'rgba(107, 63, 160, 0.72)');
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = borderGradient;
    ctx.stroke();
    ctx.restore();

    // Subtle museum inner bevel
    ctx.save();
    this.traceRoundedRect(ctx, cardX + 10, cardY + 10, cardW - 20, cardH - 20, cardRadius - 8);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 244, 214, 0.1)';
    ctx.stroke();
    ctx.restore();

    const photoX = 68;
    const photoY = 68;
    const photoW = CARD_CANVAS_WIDTH - 136;
    const photoH = 648;
    const photoRadius = 20;

    ctx.save();
    this.traceRoundedRect(ctx, photoX, photoY, photoW, photoH, photoRadius);
    ctx.clip();

    if (image) {
      this.drawCoverImage(ctx, image, photoX, photoY, photoW, photoH);
    } else {
      this.drawCosmicPlaceholder(ctx, index, photoX, photoY, photoW, photoH);
    }

    ctx.restore();

    // Crisp inner photo frame & subtle golden corner accents
    ctx.save();
    this.traceRoundedRect(ctx, photoX, photoY, photoW, photoH, photoRadius);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(228, 242, 255, 0.26)';
    ctx.stroke();
    this.drawPhotoCornerAccents(ctx, photoX, photoY, photoW, photoH);
    ctx.restore();

    const centerX = CARD_CANVAS_WIDTH * 0.5;
    const indexBadgeY = photoY + photoH + 38;
    const indexLabel = String(index + 1).padStart(2, '0');

    // Fine astronomical index divider (─── 01 ───)
    ctx.save();
    const leftGrad = ctx.createLinearGradient(centerX - 150, indexBadgeY, centerX - 30, indexBadgeY);
    leftGrad.addColorStop(0, 'rgba(112, 214, 255, 0)');
    leftGrad.addColorStop(1, 'rgba(255, 210, 138, 0.62)');
    ctx.strokeStyle = leftGrad;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(centerX - 150, indexBadgeY);
    ctx.lineTo(centerX - 32, indexBadgeY);
    ctx.stroke();

    const rightGrad = ctx.createLinearGradient(centerX + 30, indexBadgeY, centerX + 150, indexBadgeY);
    rightGrad.addColorStop(0, 'rgba(255, 210, 138, 0.62)');
    rightGrad.addColorStop(1, 'rgba(112, 214, 255, 0)');
    ctx.strokeStyle = rightGrad;
    ctx.beginPath();
    ctx.moveTo(centerX + 32, indexBadgeY);
    ctx.lineTo(centerX + 150, indexBadgeY);
    ctx.stroke();

    ctx.font = '500 19px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 218, 158, 0.85)';
    ctx.fillText(indexLabel, centerX, indexBadgeY + 1);
    ctx.restore();

    this.drawWrappedCaption(ctx, memory.caption, centerX, indexBadgeY + 52, cardW - 80);
  }

  private drawPhotoCornerAccents(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    const pad = 6;
    const len = 18;
    ctx.strokeStyle = 'rgba(255, 244, 214, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';

    const corners: ReadonlyArray<readonly [number, number, number, number]> = [
      [x - pad, y - pad, 1, 1],
      [x + w + pad, y - pad, -1, 1],
      [x - pad, y + h + pad, 1, -1],
      [x + w + pad, y + h + pad, -1, -1],
    ];

    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * len, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * len);
      ctx.stroke();
    }
  }

  private drawCoverImage(
    ctx: CanvasRenderingContext2D,
    image: HTMLImageElement,
    dstX: number,
    dstY: number,
    dstW: number,
    dstH: number
  ): void {
    const imgW = image.naturalWidth;
    const imgH = image.naturalHeight;
    const imgAspect = imgW / imgH;
    const dstAspect = dstW / dstH;

    let srcX = 0;
    let srcY = 0;
    let srcW = imgW;
    let srcH = imgH;

    if (imgAspect > dstAspect) {
      srcW = imgH * dstAspect;
      srcX = (imgW - srcW) * 0.5;
    } else {
      srcH = imgW / dstAspect;
      srcY = (imgH - srcH) * 0.5;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, srcX, srcY, srcW, srcH, dstX, dstY, dstW, dstH);
  }

  private drawCosmicPlaceholder(
    ctx: CanvasRenderingContext2D,
    index: number,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    const bgGrad = ctx.createLinearGradient(x, y, x + w, y + h);
    bgGrad.addColorStop(0, '#050919');
    bgGrad.addColorStop(0.5, '#0e1d47');
    bgGrad.addColorStop(1, '#1c1842');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(x, y, w, h);

    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    const nebulaGlow = ctx.createRadialGradient(cx, cy, 8, cx, cy, w * 0.46);
    nebulaGlow.addColorStop(0, 'rgba(255, 244, 214, 0.22)');
    nebulaGlow.addColorStop(0.32, 'rgba(112, 214, 255, 0.18)');
    nebulaGlow.addColorStop(0.7, 'rgba(43, 58, 153, 0.12)');
    nebulaGlow.addColorStop(1, 'rgba(5, 9, 25, 0)');
    ctx.fillStyle = nebulaGlow;
    ctx.fillRect(x, y, w, h);

    const numberText = String(index + 1).padStart(2, '0');
    ctx.save();
    ctx.font = '300 72px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(244, 248, 255, 0.88)';
    ctx.shadowColor = 'rgba(112, 214, 255, 0.55)';
    ctx.shadowBlur = 18;
    ctx.fillText(numberText, cx, cy - 14);

    ctx.font = '500 20px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillStyle = 'rgba(154, 223, 255, 0.78)';
    ctx.shadowBlur = 8;
    ctx.fillText('RECUERDO', cx, cy + 44);
    ctx.restore();
  }

  private drawWrappedCaption(
    ctx: CanvasRenderingContext2D,
    text: string,
    centerX: number,
    startY: number,
    maxWidth: number
  ): void {
    ctx.save();
    ctx.font = '500 33px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f6f9ff';
    ctx.shadowColor = 'rgba(6, 12, 30, 0.9)';
    ctx.shadowBlur = 8;

    const words = text.trim().split(/\s+/);
    const lines: string[] = [];
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth || !currentLine) {
        currentLine = candidate;
      } else {
        lines.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) lines.push(currentLine);

    const visibleLines = lines.slice(0, 2);
    const lineHeight = 40;
    const offsetStart = visibleLines.length === 2 ? startY - 14 : startY + 2;

    visibleLines.forEach((line, idx) => {
      ctx.fillText(line, centerX, offsetStart + idx * lineHeight);
    });

    ctx.restore();
  }

  private traceRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    this.abortController.abort();
    this.group.removeFromParent();
    this.sharedGeometry.dispose();

    for (const entry of this.entries) {
      entry.texture.dispose();
      entry.material.dispose();
    }

    this.haloGeometry.dispose();
    this.haloMaterial.dispose();
    this.ringGeometry.dispose();
    this.ringMaterial.dispose();
    this.backingGeometry.dispose();
    this.backingMaterial.dispose();
    this.dustGeometry.dispose();
    this.dustMaterial.dispose();

    this.entries.length = 0;
    this.interactiveMeshes.length = 0;
    this.meshToEntry.clear();
    this.lastFocusedEntry = null;
  }
}
