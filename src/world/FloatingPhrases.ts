import * as THREE from 'three';
import { FLOATING_PHRASES, FloatingPhraseData, polarToCartesian } from '../data/memories';

interface PhraseSpriteEntry {
  readonly data: FloatingPhraseData;
  readonly sprite: THREE.Sprite;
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

  constructor(maxAnisotropy: number) {
    this.group = new THREE.Group();
    const safeAnisotropy = Math.min(4, Math.max(1, maxAnisotropy));

    FLOATING_PHRASES.forEach((phraseData, index) => {
      const texture = this.createPhraseTexture(phraseData.text, safeAnisotropy);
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

      const baseWidth = 3.15 * phraseData.scale;
      const baseHeight = baseWidth * (PHRASE_CANVAS_HEIGHT / PHRASE_CANVAS_WIDTH);
      sprite.scale.set(baseWidth, baseHeight, 1);
      sprite.renderOrder = 5;

      this.entries.push({
        data: phraseData,
        sprite,
        texture,
        material,
        basePosition,
        floatPhase: index * 0.93 + 0.25,
      });

      this.group.add(sprite);
    });
  }

  private createPhraseTexture(text: string, anisotropy: number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = PHRASE_CANVAS_WIDTH;
    canvas.height = PHRASE_CANVAS_HEIGHT;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, PHRASE_CANVAS_WIDTH, PHRASE_CANVAS_HEIGHT);

      const cx = PHRASE_CANVAS_WIDTH * 0.5;
      const cy = PHRASE_CANVAS_HEIGHT * 0.5;

      const softBackdrop = ctx.createRadialGradient(cx, cy, 8, cx, cy, PHRASE_CANVAS_WIDTH * 0.42);
      softBackdrop.addColorStop(0, 'rgba(14, 28, 68, 0.36)');
      softBackdrop.addColorStop(0.65, 'rgba(14, 28, 68, 0.12)');
      softBackdrop.addColorStop(1, 'rgba(14, 28, 68, 0)');
      ctx.fillStyle = softBackdrop;
      ctx.fillRect(0, 0, PHRASE_CANVAS_WIDTH, PHRASE_CANVAS_HEIGHT);

      ctx.font = '500 34px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.save();
      ctx.shadowColor = 'rgba(77, 166, 255, 0.9)';
      ctx.shadowBlur = 22;
      ctx.fillStyle = 'rgba(112, 214, 255, 0.75)';
      ctx.fillText(text, cx, cy);
      ctx.restore();

      ctx.save();
      ctx.shadowColor = 'rgba(255, 244, 214, 0.65)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#f5f9ff';
      ctx.fillText(text, cx, cy);
      ctx.restore();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = anisotropy;
    texture.needsUpdate = true;

    return texture;
  }

  public update(
    elapsedTime: number,
    deltaTime: number,
    cameraPosition: THREE.Vector3,
    galaxyRotationY: number,
    hasActiveFocus: boolean
  ): void {
    this.group.rotation.y = galaxyRotationY;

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
    this.group.removeFromParent();
    for (const entry of this.entries) {
      entry.texture.dispose();
      entry.material.dispose();
    }
    this.entries.length = 0;
  }
}
