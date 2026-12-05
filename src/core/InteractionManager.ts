import * as THREE from 'three';
import { PhotoMemory } from '../data/memories';
import { PhotoNodeEntry, PhotoNodes } from '../world/PhotoNodes';
import { ControlsManager } from './ControlsManager';

export interface FocusedMemoryState {
  readonly index: number;
  readonly total: number;
  readonly memory: PhotoMemory;
}

const MAX_TAP_DISTANCE_PX = 8;
const MAX_TAP_DURATION_MS = 300;
const DRAG_CANCEL_THRESHOLD_PX = 6;
const TARGET_VERTICAL_OFFSET = -0.22;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

export class InteractionManager {
  private readonly canvas: HTMLCanvasElement;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controlsManager: ControlsManager;
  private readonly photoNodes: PhotoNodes;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly activePointers = new Set<number>();

  private readonly tempNodeWorldPos = new THREE.Vector3();
  private readonly tempFramedTargetPos = new THREE.Vector3();
  private readonly tempViewDir = new THREE.Vector3();
  private readonly tempRadialOutward = new THREE.Vector3();
  private readonly tempGoalCamPos = new THREE.Vector3();
  private readonly focusCameraOffset = new THREE.Vector3();

  private primaryDownX = 0;
  private primaryDownY = 0;
  private primaryDownTime = 0;
  private gestureInvalidated = false;

  private focusedEntry: PhotoNodeEntry | null = null;
  private savedFreeDistance = 27.06;
  private savedFreeElevationRatio = 11.5 / 27.06;
  private enabled = false;

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.enabled) return;
    this.activePointers.add(event.pointerId);

    if (this.activePointers.size > 1) {
      this.gestureInvalidated = true;
      if (this.controlsManager.isTransitioning()) {
        this.controlsManager.cancelTransitionByUser();
      }
      return;
    }

    if (event.isPrimary) {
      this.primaryDownX = event.clientX;
      this.primaryDownY = event.clientY;
      this.primaryDownTime = performance.now();
      this.gestureInvalidated = false;
      this.updateCardTiltFromScreen(event.clientX, event.clientY);
    }
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (!this.enabled) return;

    if (this.focusedEntry !== null && event.isPrimary) {
      this.updateCardTiltFromScreen(event.clientX, event.clientY);
    }

    if (!event.isPrimary && this.activePointers.size <= 1) return;

    const moveDist = Math.hypot(
      event.clientX - this.primaryDownX,
      event.clientY - this.primaryDownY
    );

    if (moveDist >= DRAG_CANCEL_THRESHOLD_PX && this.activePointers.size > 0) {
      if (this.controlsManager.isTransitioning()) {
        this.controlsManager.cancelTransitionByUser();
      }
    }

    if (moveDist >= MAX_TAP_DISTANCE_PX) {
      this.gestureInvalidated = true;
    }
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (!this.enabled) {
      this.activePointers.clear();
      return;
    }

    this.activePointers.delete(event.pointerId);

    if (event.pointerType !== 'mouse') {
      this.photoNodes.setPointerTilt(0, 0);
    }

    if (!event.isPrimary || this.gestureInvalidated || this.activePointers.size > 0) {
      return;
    }

    const duration = performance.now() - this.primaryDownTime;
    const distance = Math.hypot(
      event.clientX - this.primaryDownX,
      event.clientY - this.primaryDownY
    );

    if (duration < MAX_TAP_DURATION_MS && distance < MAX_TAP_DISTANCE_PX) {
      this.processTap(event.clientX, event.clientY);
    }
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    this.activePointers.delete(event.pointerId);
    this.gestureInvalidated = true;
    this.photoNodes.setPointerTilt(0, 0);
  };

  private readonly handleWheel = (): void => {
    if (!this.enabled) return;
    if (this.controlsManager.isTransitioning()) {
      this.controlsManager.cancelTransitionByUser();
    }
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.enabled || this.focusedEntry === null) return;

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.focusNextMemory();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.focusPreviousMemory();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.exitFocus();
    }
  };

  constructor(
    canvas: HTMLCanvasElement,
    camera: THREE.PerspectiveCamera,
    controlsManager: ControlsManager,
    photoNodes: PhotoNodes
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.controlsManager = controlsManager;
    this.photoNodes = photoNodes;

    this.canvas.addEventListener('pointerdown', this.handlePointerDown, { passive: true });
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('pointerup', this.handlePointerUp, { passive: true });
    window.addEventListener('pointercancel', this.handlePointerCancel, { passive: true });
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    window.addEventListener('keydown', this.handleKeyDown);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.activePointers.clear();
      this.gestureInvalidated = false;
      this.photoNodes.setPointerTilt(0, 0);
    }
  }

  public clearFocusState(): void {
    if (this.focusedEntry === null) return;
    this.focusedEntry = null;
    this.photoNodes.setActiveMemoryId(null);
  }

  public hasActiveFocus(): boolean {
    return this.focusedEntry !== null;
  }

  public getFocusedMemoryState(): FocusedMemoryState | null {
    if (!this.focusedEntry) return null;
    return {
      index: this.focusedEntry.index,
      total: this.photoNodes.getCount(),
      memory: this.focusedEntry.memory,
    };
  }

  public focusNextMemory(): void {
    if (!this.enabled || !this.focusedEntry) return;
    const nextEntry = this.photoNodes.getEntryByIndex(this.focusedEntry.index + 1);
    if (nextEntry) {
      this.focusOnNode(nextEntry, true);
    }
  }

  public focusPreviousMemory(): void {
    if (!this.enabled || !this.focusedEntry) return;
    const prevEntry = this.photoNodes.getEntryByIndex(this.focusedEntry.index - 1);
    if (prevEntry) {
      this.focusOnNode(prevEntry, true);
    }
  }

  public update(galaxyRotationY: number): void {
    if (!this.focusedEntry || !this.controlsManager.isFocusingTransition()) return;

    this.tempNodeWorldPos
      .copy(this.focusedEntry.basePosition)
      .applyAxisAngle(Y_AXIS, galaxyRotationY);
    this.tempFramedTargetPos.copy(this.tempNodeWorldPos);
    this.tempFramedTargetPos.y += TARGET_VERTICAL_OFFSET;

    this.tempGoalCamPos.copy(this.tempFramedTargetPos).add(this.focusCameraOffset);
    this.controlsManager.refreshFocusDestination(this.tempGoalCamPos, this.tempFramedTargetPos);
  }

  private updateCardTiltFromScreen(clientX: number, clientY: number): void {
    if (!this.focusedEntry) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((clientY - rect.top) / rect.height) * 2 - 1);
    this.photoNodes.setPointerTilt(nx, ny);
  }

  private processTap(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.photoNodes.getInteractiveMeshes(), false);

    if (hits.length > 0) {
      const hitEntry = this.photoNodes.getEntryByObject(hits[0].object);
      if (hitEntry) {
        this.focusOnNode(hitEntry, false);
        return;
      }
    }

    if (this.focusedEntry !== null) {
      this.exitFocus();
    }
  }

  private focusOnNode(entry: PhotoNodeEntry, preferOutwardOrbit: boolean): void {
    if (this.focusedEntry === null) {
      const currentRadius = this.camera.position.length();
      this.savedFreeDistance = THREE.MathUtils.clamp(currentRadius, 15, 34);
      this.savedFreeElevationRatio = THREE.MathUtils.clamp(
        this.camera.position.y / Math.max(currentRadius, 1),
        0.24,
        0.62
      );
    }

    this.focusedEntry = entry;
    this.photoNodes.setActiveMemoryId(entry.memory.id);
    this.photoNodes.setPointerTilt(0, 0);

    entry.mesh.updateWorldMatrix(true, false);
    entry.mesh.getWorldPosition(this.tempNodeWorldPos);

    this.tempFramedTargetPos.copy(this.tempNodeWorldPos);
    this.tempFramedTargetPos.y += TARGET_VERTICAL_OFFSET;

    this.computeFramedCameraPosition(
      this.tempFramedTargetPos,
      this.tempGoalCamPos,
      preferOutwardOrbit
    );
    this.focusCameraOffset.subVectors(this.tempGoalCamPos, this.tempFramedTargetPos);
    this.controlsManager.focusOnTarget(this.tempGoalCamPos, this.tempFramedTargetPos);
  }

  public exitFocus(): void {
    if (this.focusedEntry === null) return;

    this.focusedEntry = null;
    this.photoNodes.setActiveMemoryId(null);
    this.photoNodes.setPointerTilt(0, 0);

    const horizontalX = this.camera.position.x;
    const horizontalZ = this.camera.position.z;
    const horizontalLen = Math.hypot(horizontalX, horizontalZ);

    const dirX = horizontalLen > 0.001 ? horizontalX / horizontalLen : 0;
    const dirZ = horizontalLen > 0.001 ? horizontalZ / horizontalLen : 1;

    const elevationY = this.savedFreeDistance * this.savedFreeElevationRatio;
    const planarRadius = Math.sqrt(
      Math.max(this.savedFreeDistance * this.savedFreeDistance - elevationY * elevationY, 1)
    );

    this.tempGoalCamPos.set(dirX * planarRadius, elevationY, dirZ * planarRadius);
    this.controlsManager.returnToFreeControl(this.tempGoalCamPos);
  }

  private computeFramedCameraPosition(
    framedTargetPos: THREE.Vector3,
    outCameraPos: THREE.Vector3,
    preferOutwardOrbit: boolean
  ): void {
    const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const halfTanV = Math.tan(fovRad * 0.5);
    const aspect = Math.max(this.camera.aspect, 0.35);
    const halfTanH = halfTanV * aspect;

    const scaledCardW = PhotoNodes.CARD_WORLD_WIDTH * 1.12;
    const scaledCardH = PhotoNodes.CARD_WORLD_HEIGHT * 1.12;

    const distForHeight = (scaledCardH * 0.5) / (halfTanV * 0.47);
    const distForWidth = (scaledCardW * 0.5) / (halfTanH * 0.58);
    const focusDistance = THREE.MathUtils.clamp(
      Math.max(distForHeight, distForWidth),
      3.05,
      7.6
    );

    this.tempRadialOutward.set(framedTargetPos.x, 0.22, framedTargetPos.z);
    if (this.tempRadialOutward.lengthSq() < 0.001) {
      this.tempRadialOutward.set(0, 0.22, 1);
    }
    this.tempRadialOutward.normalize();

    if (preferOutwardOrbit) {
      this.tempViewDir.copy(this.tempRadialOutward);
    } else {
      this.tempViewDir.subVectors(this.camera.position, framedTargetPos);
      if (this.tempViewDir.lengthSq() < 0.001) {
        this.tempViewDir.copy(this.tempRadialOutward);
      } else {
        this.tempViewDir.normalize();
        this.tempViewDir.y = THREE.MathUtils.clamp(this.tempViewDir.y, -0.22, 0.3);
        this.tempViewDir.normalize();
      }
    }

    outCameraPos.copy(framedTargetPos).addScaledVector(this.tempViewDir, focusDistance);
  }

  public dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerCancel);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('keydown', this.handleKeyDown);
    this.activePointers.clear();
    this.focusedEntry = null;
  }
}
