import * as THREE from 'three';
import { FLOATING_PHRASES, FloatingPhraseData, polarToCartesian } from '../data/memories';

interface PhraseSpriteEntry {
  readonly data: FloatingPhraseData;
  readonly sprite: THREE.Sprite;
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  readonly material: THREE.SpriteMaterial;
  readonly basePosition: THREE.Vector3;
  readonly floatPhase: number;
}

const PHRASE_CANVAS_WIDTH = 640;
const PHRASE_CANVAS_HEIGHT = 144;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

export class FloatingPhrases {
  public readonly group: THREE.Group;

  private readonly entries: PhraseSpriteEntry[] = [];
  private readonly tempWorldPos = new THREE.Vector3();
  private focusDimFactor = 1;
  private fontTimeoutId: number | null = null;
  private isDisposed = false;

  private readonly handleFontLoadingDone = (): void => {
    if (this.isDisposed) return;
    this.repaintAllPhrases();
  };

  constructor(maxAnisotropy: number) {
    this.group = new THREE.Group();
    const safeAnisotropy = Math.min(4, Math.max(1, maxAnisotropy));

    FLOATING_PHRASES.forEach((phraseData, index) => {
      const canvas = document.createElement('canvas');
      canvas.width = PHRASE_CANVAS_WIDTH;
      canvas.height = PHRASE_CANVAS_HEIGHT;

      this.drawPhraseCanvas(canvas, phraseData.text);

      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.anisotropy = safeAnisotropy;
      texture.needsUpdate = true;

      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        opacity: 0,
      });

      const sprite = new THREE.Sprite(material);
      const basePosition = polarToCartesian(phraseData.polar);
      sprite.position.copy(basePosition);

      const baseWidth = 3.2 * phraseData.scale;
      const baseHeight = baseWidth * (PHRASE_CANVAS_HEIGHT / PHRASE_CANVAS_WIDTH);
      sprite.scale.set(baseWidth, baseHeight, 1);
      sprite.renderOrder = 5;

      this.entries.push({
        data: phraseData,
        sprite,
        canvas,
        texture,
        material,
        basePosition,
        floatPhase: index * 0.93 + 0.25,
      });

      this.group.add(sprite);
    });

    if (typeof document !== 'undefined' && 'fonts' in document) {
      document.fonts.addEventListener('loadingdone', this.handleFontLoadingDone);
    }
    void this.ensureFontsAndRepaint();
  }

  private repaintAllPhrases(): void {
    for (const entry of this.entries) {
      this.drawPhraseCanvas(entry.canvas, entry.data.text);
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
          document.fonts.load('italic 500 40px "Cormorant Garamond"'),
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
    this.repaintAllPhrases();
  }

  private drawPhraseCanvas(canvas: HTMLCanvasElement, text: string): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, PHRASE_CANVAS_WIDTH, PHRASE_CANVAS_HEIGHT);

    const cx = PHRASE_CANVAS_WIDTH * 0.5;
    const cy = PHRASE_CANVAS_HEIGHT * 0.5;

    const softBackdrop = ctx.createRadialGradient(cx, cy, 8, cx, cy, PHRASE_CANVAS_WIDTH * 0.42);
    softBackdrop.addColorStop(0, 'rgba(34, 10, 42, 0.28)');
    softBackdrop.addColorStop(0.65, 'rgba(34, 10, 42, 0.1)');
    softBackdrop.addColorStop(1, 'rgba(34, 10, 42, 0)');
    ctx.fillStyle = softBackdrop;
    ctx.fillRect(0, 0, PHRASE_CANVAS_WIDTH, PHRASE_CANVAS_HEIGHT);

    const maxTextWidth = PHRASE_CANVAS_WIDTH - 68;
    let fontSize = 40;
    while (fontSize > 26) {
      ctx.font = `italic 500 ${fontSize}px "Cormorant Garamond", Georgia, serif`;
      if (ctx.measureText(text).width <= maxTextWidth) break;
      fontSize -= 1;
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.save();
    ctx.shadowColor = 'rgba(255, 133, 179, 0.55)';
    ctx.shadowBlur = 22;
    ctx.fillStyle = 'rgba(255, 168, 200, 0.72)';
    ctx.fillText(text, cx, cy);
    ctx.restore();

    ctx.save();
    ctx.shadowColor = 'rgba(255, 133, 179, 0.55)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#fff5f7';
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  public update(
    elapsedTime: number,
    deltaTime: number,
    cameraPosition: THREE.Vector3,
    galaxyRotationY: number,
    hasActiveFocus: boolean
  ): void {
    this.group.rotation.set(0, galaxyRotationY, 0);

    const targetDim = hasActiveFocus ? 0.22 : 1.0;
    this.focusDimFactor = THREE.MathUtils.lerp(
      this.focusDimFactor,
      targetDim,
      1 - Math.exp(-6 * deltaTime)
    );

    for (const entry of this.entries) {
      const floatY = Math.sin(elapsedTime * 0.78 + entry.floatPhase) * 0.1;
      entry.sprite.position.set(
        entry.basePosition.x,
        entry.basePosition.y + floatY,
        entry.basePosition.z
      );

      this.tempWorldPos.copy(entry.sprite.position).applyAxisAngle(Y_AXIS, galaxyRotationY);
      const dist = this.tempWorldPos.distanceTo(cameraPosition);

      const nearFade = THREE.MathUtils.smoothstep(dist, 2.8, 6.4);
      const farFade = 1.0 - THREE.MathUtils.smoothstep(dist, 22.5, 37.0);
      const pulse = 0.92 + 0.08 * Math.sin(elapsedTime * 1.15 + entry.floatPhase);

      entry.material.opacity = nearFade * farFade * pulse * 0.88 * this.focusDimFactor;
    }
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

    this.group.removeFromParent();
    for (const entry of this.entries) {
      entry.texture.dispose();
      entry.material.dispose();
    }
    this.entries.length = 0;
  }
}
