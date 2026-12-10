import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GALAXY_CONFIG } from '../config/galaxyConfig';

interface CameraTransitionState {
  readonly startCameraPos: THREE.Vector3;
  readonly endCameraPos: THREE.Vector3;
  readonly startTargetPos: THREE.Vector3;
  readonly endTargetPos: THREE.Vector3;
  elapsed: number;
  duration: number;
  active: boolean;
  restoreFreeModeOnFinish: boolean;
  cancellableByUser: boolean;
  clearManualOrbitOnFinish: boolean;
}

const FOCUS_MIN_DISTANCE = 1.85;
const INTRO_START_POSITION = new THREE.Vector3(0, 19.5, 42.0);
const INITIAL_CAMERA_POSITION = new THREE.Vector3(...GALAXY_CONFIG.camera.initialPosition);
const INITIAL_CAMERA_RADIUS = INITIAL_CAMERA_POSITION.length();
const INITIAL_CAMERA_Y = INITIAL_CAMERA_POSITION.y;
const ORIGIN_TARGET = new THREE.Vector3(0, 0, 0);

export class ControlsManager {
  public readonly controls: OrbitControls;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly dragStartCameraPos = new THREE.Vector3();

  private resumeTimer: number | null = null;
  private focusLocked = false;
  private userDragging = false;
  private manualOrbitDisplaced = false;

  private readonly transition: CameraTransitionState = {
    startCameraPos: new THREE.Vector3(),
    endCameraPos: new THREE.Vector3(),
    startTargetPos: new THREE.Vector3(),
    endTargetPos: new THREE.Vector3(),
    elapsed: 0,
    duration: 0.9,
    active: false,
    restoreFreeModeOnFinish: false,
    cancellableByUser: true,
    clearManualOrbitOnFinish: false,
  };

  private readonly handleInteractionStart = (): void => {
    this.clearResumeTimer();
    this.controls.autoRotate = false;
    if (this.controls.enabled) {
      this.userDragging = true;
      this.dragStartCameraPos.copy(this.camera.position);
    }
  };

  private readonly handleInteractionChange = (): void => {
    if (this.userDragging && !this.focusLocked) {
      if (this.camera.position.distanceTo(this.dragStartCameraPos) > 1.2) {
        this.manualOrbitDisplaced = true;
      }
    }
  };

  private readonly handleInteractionEnd = (): void => {
    this.userDragging = false;
    this.clearResumeTimer();
    if (this.controls.enabled && !this.focusLocked && !this.transition.active) {
      this.scheduleAutoRotateResume();
    }
  };

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, domElement);
    this.controls.target.set(0, 0, 0);

    this.controls.enableDamping = true;
    this.controls.dampingFactor = GALAXY_CONFIG.controls.dampingFactor;

    this.controls.enablePan = false;
    this.controls.enableRotate = true;
    this.controls.enableZoom = true;

    this.controls.rotateSpeed = GALAXY_CONFIG.controls.rotateSpeed;
    this.controls.zoomSpeed = GALAXY_CONFIG.controls.zoomSpeed;

    this.controls.minDistance = GALAXY_CONFIG.controls.minDistance;
    this.controls.maxDistance = GALAXY_CONFIG.controls.maxDistance;
    this.controls.minPolarAngle = GALAXY_CONFIG.controls.minPolarAngle;
    this.controls.maxPolarAngle = GALAXY_CONFIG.controls.maxPolarAngle;

    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    this.controls.autoRotate = false;
    this.controls.autoRotateSpeed = GALAXY_CONFIG.controls.autoRotateSpeed;
    this.controls.enabled = false;

    this.camera.position.copy(INTRO_START_POSITION);
    this.camera.lookAt(ORIGIN_TARGET);

    this.controls.addEventListener('start', this.handleInteractionStart);
    this.controls.addEventListener('change', this.handleInteractionChange);
    this.controls.addEventListener('end', this.handleInteractionEnd);
  }

  public setInteractive(enabled: boolean): void {
    this.controls.enabled = enabled;
    if (enabled) {
      this.syncControlsWithoutDamping();
      if (!this.focusLocked && !this.transition.active) {
        this.controls.autoRotate = true;
      }
    } else {
      this.userDragging = false;
      this.clearResumeTimer();
      this.controls.autoRotate = false;
    }
  }

  public playIntroApproach(duration: number): void {
    this.clearResumeTimer();
    this.focusLocked = false;
    this.manualOrbitDisplaced = false;
    this.controls.enabled = false;
    this.controls.autoRotate = false;

    this.beginTransition(INITIAL_CAMERA_POSITION, ORIGIN_TARGET, duration, false, false, true);
  }

  public resetView(duration = 1.0): void {
    if (!this.controls.enabled) return;

    this.clearResumeTimer();
    this.focusLocked = false;
    this.controls.autoRotate = false;

    this.beginTransition(INITIAL_CAMERA_POSITION, ORIGIN_TARGET, duration, true, true, true);
  }

  public isDisplacedFromInitialView(): boolean {
    if (!this.controls.enabled || this.focusLocked) return false;

    const currentRadius = this.camera.position.length();
    const radiusDiff = Math.abs(currentRadius - INITIAL_CAMERA_RADIUS);
    const elevationDiff = Math.abs(this.camera.position.y - INITIAL_CAMERA_Y);
    const targetOffset = this.controls.target.length();

    if (radiusDiff > 1.6 || elevationDiff > 1.6 || targetOffset > 0.4) {
      return true;
    }

    if (
      this.manualOrbitDisplaced &&
      this.camera.position.distanceTo(INITIAL_CAMERA_POSITION) > 1.8
    ) {
      return true;
    }

    return false;
  }

  public isTransitioning(): boolean {
    return this.transition.active;
  }

  public isFocusingTransition(): boolean {
    return (
      this.transition.active &&
      !this.transition.restoreFreeModeOnFinish &&
      this.transition.cancellableByUser
    );
  }

  public refreshFocusDestination(
    cameraDestination: THREE.Vector3,
    targetDestination: THREE.Vector3
  ): void {
    if (!this.isFocusingTransition()) return;
    this.transition.endCameraPos.copy(cameraDestination);
    this.transition.endTargetPos.copy(targetDestination);
  }

  public focusOnTarget(
    cameraDestination: THREE.Vector3,
    targetDestination: THREE.Vector3,
    duration = 0.9
  ): void {
    this.clearResumeTimer();
    this.focusLocked = true;
    this.controls.autoRotate = false;
    this.controls.minDistance = FOCUS_MIN_DISTANCE;

    this.beginTransition(cameraDestination, targetDestination, duration, false, true, false);
  }

  public returnToFreeControl(cameraDestination: THREE.Vector3, duration = 0.95): void {
    this.clearResumeTimer();
    this.focusLocked = false;
    this.controls.autoRotate = false;

    const landsAtInitial = cameraDestination.distanceTo(INITIAL_CAMERA_POSITION) < 1.5;
    this.beginTransition(
      cameraDestination,
      ORIGIN_TARGET,
      duration,
      true,
      true,
      landsAtInitial
    );
  }

  public cancelTransitionByUser(): void {
    if (!this.transition.active || !this.transition.cancellableByUser) return;

    const wasFocusing = !this.transition.restoreFreeModeOnFinish;
    this.transition.active = false;
    this.transition.restoreFreeModeOnFinish = false;
    this.transition.clearManualOrbitOnFinish = false;

    if (wasFocusing) {
      this.focusLocked = false;
    }

    const currentDist = this.camera.position.distanceTo(this.controls.target);
    this.controls.minDistance = Math.min(GALAXY_CONFIG.controls.minDistance, currentDist);

    this.syncControlsWithoutDamping();
  }

  public update(deltaTime: number): void {
    if (this.transition.active) {
      this.transition.elapsed += deltaTime;
      const rawT = THREE.MathUtils.clamp(
        this.transition.elapsed / Math.max(this.transition.duration, 0.001),
        0,
        1
      );
      const easedT = this.transition.cancellableByUser
        ? this.easeInOutCubic(rawT)
        : this.easeOutCubic(rawT);

      this.camera.position.lerpVectors(
        this.transition.startCameraPos,
        this.transition.endCameraPos,
        easedT
      );
      this.controls.target.lerpVectors(
        this.transition.startTargetPos,
        this.transition.endTargetPos,
        easedT
      );

      if (this.controls.enabled) {
        this.syncControlsWithoutDamping();
      } else {
        this.camera.lookAt(this.controls.target);
      }

      if (rawT >= 1) {
        this.transition.active = false;
        if (this.transition.clearManualOrbitOnFinish) {
          this.manualOrbitDisplaced = false;
          this.transition.clearManualOrbitOnFinish = false;
        }
        if (this.transition.restoreFreeModeOnFinish) {
          this.transition.restoreFreeModeOnFinish = false;
          this.controls.minDistance = GALAXY_CONFIG.controls.minDistance;
          if (this.controls.enabled) {
            this.scheduleAutoRotateResume();
          }
        }
      }
      return;
    }

    if (!this.controls.enabled) {
      this.camera.lookAt(this.controls.target);
      return;
    }

    if (!this.focusLocked) {
      if (this.controls.target.lengthSq() > 0.00001) {
        this.controls.target.lerp(ORIGIN_TARGET, 1 - Math.exp(-8 * deltaTime));
        if (this.controls.target.lengthSq() <= 0.00001) {
          this.controls.target.set(0, 0, 0);
        }
      }
      if (this.controls.minDistance < GALAXY_CONFIG.controls.minDistance) {
        const dist = this.camera.position.distanceTo(this.controls.target);
        if (dist >= GALAXY_CONFIG.controls.minDistance) {
          this.controls.minDistance = GALAXY_CONFIG.controls.minDistance;
        }
      }
    }

    this.controls.update();
  }

  private beginTransition(
    cameraDestination: THREE.Vector3,
    targetDestination: THREE.Vector3,
    duration: number,
    restoreFreeModeOnFinish: boolean,
    cancellableByUser: boolean,
    clearManualOrbitOnFinish: boolean
  ): void {
    this.transition.startCameraPos.copy(this.camera.position);
    this.transition.endCameraPos.copy(cameraDestination);
    this.transition.startTargetPos.copy(this.controls.target);
    this.transition.endTargetPos.copy(targetDestination);
    this.transition.elapsed = 0;
    this.transition.duration = duration;
    this.transition.active = true;
    this.transition.restoreFreeModeOnFinish = restoreFreeModeOnFinish;
    this.transition.cancellableByUser = cancellableByUser;
    this.transition.clearManualOrbitOnFinish = clearManualOrbitOnFinish;
  }

  private syncControlsWithoutDamping(): void {
    const prevDamping = this.controls.enableDamping;
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = prevDamping;
  }

  private easeInOutCubic(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  private easeOutCubic(t: number): number {
    return 1 - Math.pow(1 - t, 3);
  }

  private scheduleAutoRotateResume(): void {
    this.clearResumeTimer();
    this.resumeTimer = window.setTimeout(() => {
      if (this.controls.enabled && !this.focusLocked && !this.transition.active) {
        this.controls.autoRotate = true;
      }
      this.resumeTimer = null;
    }, GALAXY_CONFIG.controls.autoRotateResumeDelayMs);
  }

  private clearResumeTimer(): void {
    if (this.resumeTimer !== null) {
      window.clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
  }

  public dispose(): void {
    this.clearResumeTimer();
    this.transition.active = false;
    this.controls.removeEventListener('start', this.handleInteractionStart);
    this.controls.removeEventListener('change', this.handleInteractionChange);
    this.controls.removeEventListener('end', this.handleInteractionEnd);
    this.controls.dispose();
  }
}
