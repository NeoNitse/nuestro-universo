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
  loadedImage: HTMLImageElement | null;
  currentScale: number;
  focusMix: number;
  brightness: number;
}

const CARD_CANVAS_WIDTH = 640;
const CARD_CANVAS_HEIGHT = 800;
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
      bool inPhotoArea = vUv.x > 0.094 && vUv.x < 0.906 && vUv.y > 0.232 && vUv.y < 0.925;

      float sweepPhase = sin(uTime * 0.72) * 0.26 + uTilt.x * 0.48 - uTilt.y * 0.34;
      float diag = (vUv.x - 0.5) * 1.12 + (vUv.y - 0.5) * 0.78 - sweepPhase;

      float sharpSheen = exp(-pow(diag * 5.6, 2.0));
      float softSheen = exp(-pow(diag * 2.2, 2.0)) * 0.36;
      float sheenWeight = inPhotoArea ? 0.024 : 0.042;

      vec3 sheenColor = mix(
        vec3(1.0, 0.94, 0.88),
        vec3(0.97, 0.66, 0.74),
        clamp(vUv.x, 0.0, 1.0)
      );
      color += sheenColor * (sharpSheen + softSheen) * sheenWeight * uFocusMix * texel.a;

      vec2 edgeDist = abs(vUv - 0.5) * 2.0;
      float rim = smoothstep(0.85, 0.96, max(edgeDist.x, edgeDist.y));
      color += vec3(0.97, 0.66, 0.72) * rim * 0.048 * uFocusMix * texel.a;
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
  uniform vec3 uColorRose;
  uniform vec3 uColorDeep;

  varying vec2 vUv;

  void main() {
    if (uOpacity <= 0.002) discard;

    vec2 scaledUv = vec2(vUv.x * 1.08, vUv.y * 0.94);
    float dist = length(scaledUv);
    if (dist >= 1.0) discard;

    float radialGlow = pow(1.0 - dist, 2.25);
    float pulse = 0.92 + 0.08 * sin(uTime * 1.4);

    vec3 col = mix(uColorWarm, uColorRose, smoothstep(0.12, 0.54, dist));
    col = mix(col, uColorDeep, smoothstep(0.52, 0.95, dist));

    float alpha = radialGlow * pulse * 0.48 * uOpacity;
    gl_FragColor = vec4(col * (0.82 + radialGlow * 0.35), alpha);
    #include <colorspace_fragment>
  }
`;

const ASTROLABE_RING_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColorChampagne;
  uniform vec3 uColorRose;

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

    vec3 color = uColorChampagne * innerContribution + uColorRose * (outerContribution + softBand);
    float alpha = clamp((innerContribution * 0.68 + outerContribution * 0.62 + softBand) * uOpacity, 0.0, 1.0);

    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

const PARALLAX_FRAME_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColorChampagne;
  uniform vec3 uColorRose;

  varying vec2 vUv;

  void main() {
    if (uOpacity <= 0.002) discard;

    vec2 p = abs(vUv) - vec2(0.79, 0.81);
    float roundBox = length(max(p, 0.0)) + min(max(p.x, p.y), 0.0) - 0.065;

    float borderLine = exp(-pow(roundBox / 0.014, 2.0));
    float softInner = smoothstep(0.02, -0.08, roundBox) * 0.13;

    vec3 col = mix(uColorChampagne, uColorRose, clamp(vUv.x * 0.5 + 0.5, 0.0, 1.0));
    float alpha = clamp((borderLine * 0.56 + softInner) * uOpacity, 0.0, 1.0);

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

    float rawSize = aScale * 38.0 * uPixelRatio / max(-mvPosition.z, 0.8);
    gl_PointSize = clamp(rawSize, 2.2 * uPixelRatio, 13.0 * uPixelRatio);

    float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + baseAngle * 3.0);
    vAlpha = twinkle * uOpacity * 0.86;
    vColorMix = aColorMix;
  }
`;

const ORBIT_DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorChampagne;
  uniform vec3 uColorRose;

  varying float vAlpha;
  varying float vColorMix;

  void main() {
    if (vAlpha <= 0.002) discard;

    vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
    float dist = length(uv);
    if (dist > 1.0) discard;

    vec2 absUv = abs(uv);
    float rays = (exp(-absUv.y * 13.0) * (1.0 - absUv.x) + exp(-absUv.x * 13.0) * (1.0 - absUv.y)) * 0.55;
    float glow = pow(1.0 - dist, 2.1) + rays;
    vec3 col = mix(uColorChampagne, uColorRose, vColorMix);

    gl_FragColor = vec4(col * (0.85 + glow * 0.35), clamp(glow * vAlpha, 0.0, 1.0));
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
  private readonly tempIdentityQuat = new THREE.Quaternion();
  private readonly tempBlendedTiltQuat = new THREE.Quaternion();

  private readonly targetPointerTilt = new THREE.Vector2(0, 0);
  private readonly smoothPointerTilt = new THREE.Vector2(0, 0);

  private activeMemoryId: string | null = null;
  private lastFocusedEntry: PhotoNodeEntry | null = null;
  private auraOpacity = 0;
  private initializedBillboards = false;
  private fontTimeoutId: number | null = null;
  private isDisposed = false;

  private readonly handleFontLoadingDone = (): void => {
    if (this.isDisposed) return;
    this.repaintAllCards();
  };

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
        loadedImage: null,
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

    if (typeof document !== 'undefined' && 'fonts' in document) {
      document.fonts.addEventListener('loadingdone', this.handleFontLoadingDone);
    }
    void this.ensureFontsAndRepaint();

    const palette = GALAXY_CONFIG.palette;
    const colorChampagne = new THREE.Color(palette.champagneGold);
    const colorRoseGold = new THREE.Color(palette.roseGold);
    const colorRoseVibrant = new THREE.Color(palette.armInner);
    const colorPlumDeep = new THREE.Color(palette.armOuter);

    this.auraGroup = new THREE.Group();
    this.auraGroup.visible = false;

    this.haloGeometry = new THREE.PlaneGeometry(3.6, 4.1);
    this.haloMaterial = new THREE.ShaderMaterial({
      vertexShader: AURA_HALO_VERTEX_SHADER,
      fragmentShader: AURA_HALO_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uColorWarm: { value: colorChampagne },
        uColorRose: { value: colorRoseGold },
        uColorDeep: { value: colorPlumDeep },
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
        uColorChampagne: { value: colorChampagne },
        uColorRose: { value: colorRoseVibrant },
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
        uColorChampagne: { value: colorChampagne },
        uColorRose: { value: colorRoseGold },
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
      dustColorMix[i] = i % 3 === 0 ? 0.15 : 0.82;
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
        uColorChampagne: { value: colorChampagne },
        uColorRose: { value: colorRoseVibrant },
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

  private repaintAllCards(): void {
    for (const entry of this.entries) {
      this.renderCardCanvas(entry.canvas, entry.memory, entry.index, entry.loadedImage);
      entry.texture.needsUpdate = true;
    }
  }

  public markTexturesNeedsUpdate(): void {
    for (const entry of this.entries) {
      entry.texture.needsUpdate = true;
    }
  }

  private async ensureFontsAndRepaint(): Promise<void> {
    if (typeof document === 'undefined' || !('fonts' in document)) return;

    const timeoutPromise = new Promise<void>((resolve) => {
      this.fontTimeoutId = window.setTimeout(() => {
        this.fontTimeoutId = null;
        resolve();
      }, 3000);
    });

    try {
      await Promise.race([
        Promise.allSettled([
          document.fonts.load('600 34px "Cormorant Garamond"'),
          document.fonts.ready,
        ]),
        timeoutPromise,
      ]);
    } catch {
      return;
    } finally {
      if (this.fontTimeoutId !== null) {
        window.clearTimeout(this.fontTimeoutId);
        this.fontTimeoutId = null;
      }
    }

    if (this.isDisposed) return;
    this.repaintAllCards();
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

      const targetBrightness = !hasAnyFocus || isFocused ? 1.0 : 0.46;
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

      entry.loadedImage = image;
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

    const cardX = 34;
    const cardY = 34;
    const cardW = CARD_CANVAS_WIDTH - 68;
    const cardH = CARD_CANVAS_HEIGHT - 68;
    const cardRadius = 18;

    // Soft rose-gold outer ambient glow + luxury ivory Polaroid cardstock
    ctx.save();
    ctx.shadowColor = 'rgba(247, 168, 184, 0.52)';
    ctx.shadowBlur = 28;
    this.traceRoundedRect(ctx, cardX, cardY, cardW, cardH, cardRadius);
    const ivoryGradient = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
    ivoryGradient.addColorStop(0, '#fdfaf6');
    ivoryGradient.addColorStop(0.55, '#fbf6f0');
    ivoryGradient.addColorStop(1, '#f4ebe1');
    ctx.fillStyle = ivoryGradient;
    ctx.fill();
    ctx.restore();

    // Warm champagne-rose outer edge whisper
    ctx.save();
    this.traceRoundedRect(ctx, cardX, cardY, cardW, cardH, cardRadius);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(255, 224, 206, 0.78)';
    ctx.stroke();
    ctx.restore();

    // Subtle rose-gold inner hairline (#e4b7b2)
    ctx.save();
    this.traceRoundedRect(ctx, cardX + 8, cardY + 8, cardW - 16, cardH - 16, cardRadius - 4);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(228, 183, 178, 0.72)';
    ctx.stroke();
    ctx.restore();

    const photoX = 60;
    const photoY = 60;
    const photoW = CARD_CANVAS_WIDTH - 120;
    const photoH = 554;
    const photoRadius = 8;

    ctx.save();
    this.traceRoundedRect(ctx, photoX, photoY, photoW, photoH, photoRadius);
    ctx.clip();

    if (image) {
      this.drawCoverImage(ctx, image, photoX, photoY, photoW, photoH);
    } else {
      this.drawEditorialPlaceholder(ctx, index, photoX, photoY, photoW, photoH);
    }

    ctx.restore();

    // Imperceptible inner photo frame
    ctx.save();
    this.traceRoundedRect(ctx, photoX, photoY, photoW, photoH, photoRadius);
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = 'rgba(182, 136, 138, 0.34)';
    ctx.stroke();
    ctx.restore();

    const centerX = CARD_CANVAS_WIDTH * 0.5;
    const chinTop = photoY + photoH;
    const chinBottom = cardY + cardH;
    const captionCenterY = chinTop + (chinBottom - chinTop) * 0.51;

    this.drawEditorialCaption(ctx, memory.caption, centerX, captionCenterY, cardW - 56);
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

  private drawEditorialPlaceholder(
    ctx: CanvasRenderingContext2D,
    index: number,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    const bgGrad = ctx.createLinearGradient(x, y, x + w, y + h);
    bgGrad.addColorStop(0, '#18071f');
    bgGrad.addColorStop(0.5, '#2e1038');
    bgGrad.addColorStop(1, '#1d0a26');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(x, y, w, h);

    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    const roseGlow = ctx.createRadialGradient(cx, cy, 8, cx, cy, w * 0.46);
    roseGlow.addColorStop(0, 'rgba(255, 229, 196, 0.24)');
    roseGlow.addColorStop(0.35, 'rgba(247, 168, 184, 0.18)');
    roseGlow.addColorStop(0.72, 'rgba(123, 44, 191, 0.12)');
    roseGlow.addColorStop(1, 'rgba(24, 7, 31, 0)');
    ctx.fillStyle = roseGlow;
    ctx.fillRect(x, y, w, h);

    const numberText = String(index + 1).padStart(2, '0');
    ctx.save();
    ctx.font = '500 64px "Cormorant Garamond", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 245, 247, 0.88)';
    ctx.shadowColor = 'rgba(247, 168, 184, 0.5)';
    ctx.shadowBlur = 16;
    ctx.fillText(numberText, cx, cy - 12);

    ctx.font = '500 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 214, 186, 0.78)';
    ctx.shadowBlur = 6;
    ctx.fillText('RECUERDO', cx, cy + 38);
    ctx.restore();
  }

  private drawEditorialCaption(
    ctx: CanvasRenderingContext2D,
    text: string,
    centerX: number,
    centerY: number,
    maxWidth: number
  ): void {
    const cleanText = text.trim();
    if (!cleanText) return;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let fontSize = 33;
    const minFontSize = 20;
    let textWidth = 0;
    let accentOffset = 18;

    while (fontSize >= minFontSize) {
      ctx.font = `600 ${fontSize}px "Cormorant Garamond", Georgia, serif`;
      textWidth = ctx.measureText(cleanText).width;
      accentOffset = Math.max(13, fontSize * 0.52);
      const totalSpan = textWidth + accentOffset * 2 + 20;
      if (totalSpan <= maxWidth || fontSize === minFontSize) {
        break;
      }
      fontSize -= 1;
    }

    ctx.fillStyle = '#2d142c';
    ctx.fillText(cleanText, centerX, centerY);

    const accentSize = Math.max(10, Math.round(fontSize * 0.42));
    ctx.font = `500 ${accentSize}px "Cormorant Garamond", Georgia, serif`;
    ctx.fillStyle = 'rgba(196, 132, 138, 0.82)';

    const halfText = textWidth * 0.5;
    ctx.fillText('✦', centerX - halfText - accentOffset, centerY + 1);
    ctx.fillText('✦', centerX + halfText + accentOffset, centerY + 1);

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

    if (this.fontTimeoutId !== null) {
      window.clearTimeout(this.fontTimeoutId);
      this.fontTimeoutId = null;
    }

    if (typeof document !== 'undefined' && 'fonts' in document) {
      document.fonts.removeEventListener('loadingdone', this.handleFontLoadingDone);
    }

    this.abortController.abort();
    this.group.removeFromParent();
    this.sharedGeometry.dispose();

    for (const entry of this.entries) {
      entry.texture.dispose();
      entry.material.dispose();
      entry.loadedImage = null;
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
