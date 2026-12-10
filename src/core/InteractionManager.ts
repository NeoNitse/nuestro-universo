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
  private hasValidPrimaryDown = false;
  private gestureInvalidated = false;
  private currentTargetVerticalOffset = -0.22;

  private focusedEntry: PhotoNodeEntry | null = null;
  private savedFreeDistance = 27.06;
  private savedFreeElevationRatio = 11.5 / 27.06;
  private enabled = false;

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.enabled) return;
    this.activePointers.add(event.pointerId);

    if (this.activePointers.size > 1) {
      this.gestureInvalidated = true;
      this.hasValidPrimaryDown = false;
      this.interruptTransitionOnUserInput();
      return;
    }

    if (event.isPrimary) {
      this.primaryDownX = event.clientX;
      this.primaryDownY = event.clientY;
      this.primaryDownTime = performance.now();
      this.hasValidPrimaryDown = true;
      this.gestureInvalidated = false;
      this.updateCardTiltFromScreen(event.clientX, event.clientY);
    }
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (!this.enabled) return;

    if (this.focusedEntry !== null && event.isPrimary) {
      this.updateCardTiltFromScreen(event.clientX, event.clientY);
    }

    if (!this.hasValidPrimaryDown && this.activePointers.size <= 1) return;

    const moveDist = Math.hypot(
      event.clientX - this.primaryDownX,
      event.clientY - this.primaryDownY
    );

    if (moveDist >= DRAG_CANCEL_THRESHOLD_PX && this.activePointers.size > 0) {
      this.interruptTransitionOnUserInput();
    }

    if (moveDist >= MAX_TAP_DISTANCE_PX) {
      this.gestureInvalidated = true;
    }
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (!this.enabled) {
      this.activePointers.clear();
      this.hasValidPrimaryDown = false;
      return;
    }

    this.activePointers.delete(event.pointerId);

    if (event.pointerType !== 'mouse') {
      this.photoNodes.setPointerTilt(0, 0);
    }

    const wasValidPrimary = this.hasValidPrimaryDown;
    if (event.isPrimary) {
      this.hasValidPrimaryDown = false;
    }

    if (
      !event.isPrimary ||
      !wasValidPrimary ||
      this.gestureInvalidated ||
      this.activePointers.size > 0
    ) {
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
    if (event.isPrimary) {
      this.hasValidPrimaryDown = false;
    }
    this.gestureInvalidated = true;
    this.photoNodes.setPointerTilt(0, 0);
  };

  private readonly handleWheel = (): void => {
    if (!this.enabled) return;
    this.interruptTransitionOnUserInput();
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

  private interruptTransitionOnUserInput(): void {
    if (!this.controlsManager.isTransitioning()) return;

    if (this.controlsManager.isFocusingTransition()) {
      this.clearFocusState();
    }

    this.controlsManager.cancelTransitionByUser();
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.activePointers.clear();
      this.hasValidPrimaryDown = false;
      this.gestureInvalidated = false;
      this.photoNodes.setPointerTilt(0, 0);
    }
  }

  public clearFocusState(): void {
    if (this.focusedEntry === null) return;
    this.focusedEntry = null;
    this.photoNodes.setActiveMemoryId(null);
    this.photoNodes.setPointerTilt(0, 0);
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

  public handleResize(galaxyRotationY: number): void {
    if (!this.focusedEntry) return;

    this.tempNodeWorldPos
      .copy(this.focusedEntry.basePosition)
      .applyAxisAngle(Y_AXIS, galaxyRotationY);

    this.computeFramedCameraAndTarget(
      this.tempNodeWorldPos,
      this.tempFramedTargetPos,
      this.tempGoalCamPos,
      false
    );

    this.focusCameraOffset.subVectors(this.tempGoalCamPos, this.tempFramedTargetPos);
    this.controlsManager.focusOnTarget(this.tempGoalCamPos, this.tempFramedTargetPos, 0.26);
  }

  public update(galaxyRotationY: number): void {
    if (!this.focusedEntry || !this.controlsManager.isFocusingTransition()) return;

    this.tempNodeWorldPos
      .copy(this.focusedEntry.basePosition)
      .applyAxisAngle(Y_AXIS, galaxyRotationY);
    this.tempFramedTargetPos.copy(this.tempNodeWorldPos);
    this.tempFramedTargetPos.y += this.currentTargetVerticalOffset;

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

    this.computeFramedCameraAndTarget(
      this.tempNodeWorldPos,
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

  private computeFramedCameraAndTarget(
    rawCardWorldPos: THREE.Vector3,
    outFramedTargetPos: THREE.Vector3,
    outCameraPos: THREE.Vector3,
    preferOutwardOrbit: boolean
  ): void {
    const viewportH = Math.max(this.canvas.clientHeight || window.innerHeight, 240);
    const viewportW = Math.max(this.canvas.clientWidth || window.innerWidth, 240);
    const isShortViewport = viewportH <= 520;
    const isNarrowViewport = viewportW <= 480;

    const topReservedPx = isShortViewport ? 48 : 62;
    const bottomReservedPx = isShortViewport ? 112 : 158;

    const freeVerticalRatio = THREE.MathUtils.clamp(
      (viewportH - topReservedPx - bottomReservedPx) / viewportH,
      0.32,
      0.72
    );

    const cardFillVertical = freeVerticalRatio * (isShortViewport ? 0.8 : 0.78);
    const cardFillHorizontal = isNarrowViewport ? 0.64 : 0.58;

    const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const halfTanV = Math.tan(fovRad * 0.5);
    const aspect = Math.max(this.camera.aspect, 0.35);
    const halfTanH = halfTanV * aspect;

    const scaledCardW = PhotoNodes.CARD_WORLD_WIDTH * 1.12;
    const scaledCardH = PhotoNodes.CARD_WORLD_HEIGHT * 1.12;

    const distForHeight = (scaledCardH * 0.5) / (halfTanV * cardFillVertical);
    const distForWidth = (scaledCardW * 0.5) / (halfTanH * cardFillHorizontal);
    const focusDistance = THREE.MathUtils.clamp(
      Math.max(distForHeight, distForWidth),
      3.05,
      9.2
    );

    const centerShiftNdc = (bottomReservedPx - topReservedPx) / viewportH;
    this.currentTargetVerticalOffset = -centerShiftNdc * focusDistance * halfTanV;

    outFramedTargetPos.copy(rawCardWorldPos);
    outFramedTargetPos.y += this.currentTargetVerticalOffset;

    this.tempRadialOutward.set(outFramedTargetPos.x, 0.2, outFramedTargetPos.z);
    if (this.tempRadialOutward.lengthSq() < 0.001) {
      this.tempRadialOutward.set(0, 0.2, 1);
    }
    this.tempRadialOutward.normalize();

    if (preferOutwardOrbit) {
      this.tempViewDir.copy(this.tempRadialOutward);
    } else {
      this.tempViewDir.subVectors(this.camera.position, outFramedTargetPos);
      if (this.tempViewDir.lengthSq() < 0.001) {
        this.tempViewDir.copy(this.tempRadialOutward);
      } else {
        this.tempViewDir.normalize();
        this.tempViewDir.y = THREE.MathUtils.clamp(this.tempViewDir.y, -0.2, 0.28);
        this.tempViewDir.normalize();
      }
    }

    outCameraPos.copy(outFramedTargetPos).addScaledVector(this.tempViewDir, focusDistance);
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
