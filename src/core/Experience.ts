import { GALAXY_CONFIG } from '../config/galaxyConfig';
import { HudNavigationMode, OverlayUI } from '../ui/OverlayUI';
import { BlackHoleCore } from '../world/BlackHoleCore';
import { FloatingPhrases } from '../world/FloatingPhrases';
import { PhotoNodes } from '../world/PhotoNodes';
import { SpiralGalaxy } from '../world/SpiralGalaxy';
import { Starfield } from '../world/Starfield';
import { WarpIntro } from '../world/WarpIntro';
import { AudioManager } from './AudioManager';
import { ControlsManager } from './ControlsManager';
import { InteractionManager } from './InteractionManager';
import { SceneManager } from './SceneManager';

export class Experience {
  private readonly canvas: HTMLCanvasElement;
  private readonly sceneManager: SceneManager;
  private readonly controlsManager: ControlsManager;
  private readonly audioManager: AudioManager;
  private readonly starfield: Starfield;
  private readonly blackHoleCore: BlackHoleCore;
  private readonly spiralGalaxy: SpiralGalaxy;
  private readonly photoNodes: PhotoNodes;
  private readonly floatingPhrases: FloatingPhrases;
  private readonly interactionManager: InteractionManager;
  private readonly overlayUI: OverlayUI;

  private warpIntro: WarpIntro | null;
  private animationFrameId: number | null = null;
  private elapsedTime = 0;
  private lastTimestamp = 0;
  private galaxyRotationY = 0;
  private galaxySpinFactor = 1;
  private explorationActive = false;
  private isDisposed = false;

  private readonly handleResize = (): void => {
    if (this.isDisposed) return;

    this.sceneManager.resize();
    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      GALAXY_CONFIG.renderer.maxPixelRatio
    );

    this.starfield.setPixelRatio(pixelRatio);
    this.blackHoleCore.setPixelRatio(pixelRatio);
    this.spiralGalaxy.setPixelRatio(pixelRatio);
    this.photoNodes.setPixelRatio(pixelRatio);
    this.interactionManager.handleResize(this.galaxyRotationY);
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.isDisposed) return;

    if (document.hidden) {
      this.stopLoop();
      this.audioManager.pauseByVisibility();
    } else {
      this.lastTimestamp = performance.now() * 0.001;
      this.startLoop();
      this.audioManager.resumeByVisibility();
    }
  };

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.stopLoop();
  };

  private readonly handleContextRestored = (): void => {
    if (this.isDisposed) return;
    this.handleResize();
    this.photoNodes.markTexturesNeedsUpdate();
    this.floatingPhrases.markTexturesNeedsUpdate();
    if (!document.hidden) {
      this.startLoop();
    }
  };

  private readonly handleEnterUniverse = (): void => {
    if (this.isDisposed) return;

    this.audioManager.unlockAndPlay((available) => {
      this.overlayUI.setAudioAvailable(available);
    });

    if (this.warpIntro) {
      this.warpIntro.start();
      this.controlsManager.playIntroApproach(WarpIntro.DURATION_SEC);
    } else {
      this.activateGalaxyExploration();
    }
  };

  private readonly handleToggleAudio = (): boolean => {
    return this.audioManager.toggleMute();
  };

  private readonly handleResetView = (): void => {
    this.interactionManager.clearFocusState();
    this.controlsManager.resetView();
  };

  private readonly handleExitFocus = (): void => {
    this.interactionManager.exitFocus();
  };

  private readonly handlePrevMemory = (): void => {
    this.interactionManager.focusPreviousMemory();
  };

  private readonly handleNextMemory = (): void => {
    this.interactionManager.focusNextMemory();
  };

  private readonly tick = (timestamp: number): void => {
    this.animationFrameId = null;
    if (this.isDisposed || document.hidden) return;

    const nowSeconds = timestamp * 0.001;
    const rawDelta = this.lastTimestamp > 0 ? nowSeconds - this.lastTimestamp : 1 / 60;
    const deltaTime = Math.min(Math.max(rawDelta, 0), 0.1);
    this.lastTimestamp = nowSeconds;
    this.elapsedTime += deltaTime;

    const focusedState = this.interactionManager.getFocusedMemoryState();
    const hasFocus = focusedState !== null;

    const targetSpinFactor = hasFocus ? 0 : 1;
    this.galaxySpinFactor +=
      (targetSpinFactor - this.galaxySpinFactor) * (1 - Math.exp(-4.5 * deltaTime));
    this.galaxyRotationY +=
      deltaTime * GALAXY_CONFIG.galaxy.rotationSpeed * this.galaxySpinFactor;

    this.interactionManager.update(this.galaxyRotationY);
    this.controlsManager.update(deltaTime);

    if (this.warpIntro && this.warpIntro.isRunning()) {
      const introCompleted = this.warpIntro.update(deltaTime, this.sceneManager.camera);
      if (introCompleted) {
        this.warpIntro.dispose();
        this.warpIntro = null;
        this.activateGalaxyExploration();
      }
    }

    if (this.explorationActive) {
      const navMode: HudNavigationMode = hasFocus
        ? 'focused'
        : this.controlsManager.isDisplacedFromInitialView()
          ? 'displaced'
          : 'idle';
      this.overlayUI.setNavigationMode(navMode);
      this.overlayUI.syncFocusedMemory(focusedState);
    }

    this.starfield.update(this.elapsedTime, deltaTime);
    this.blackHoleCore.update(this.elapsedTime);
    this.spiralGalaxy.update(this.elapsedTime, deltaTime, this.galaxyRotationY, hasFocus);
    this.photoNodes.update(
      this.elapsedTime,
      deltaTime,
      this.sceneManager.camera.quaternion,
      this.galaxyRotationY
    );
    this.floatingPhrases.update(
      this.elapsedTime,
      deltaTime,
      this.sceneManager.camera.position,
      this.galaxyRotationY,
      hasFocus
    );

    this.sceneManager.render();

    this.animationFrameId = window.requestAnimationFrame(this.tick);
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.sceneManager = new SceneManager(canvas);
    this.controlsManager = new ControlsManager(this.sceneManager.camera, canvas);
    this.audioManager = new AudioManager();

    const maxAnisotropy = this.sceneManager.renderer.capabilities.getMaxAnisotropy();

    this.starfield = new Starfield();
    this.blackHoleCore = new BlackHoleCore();
    this.spiralGalaxy = new SpiralGalaxy();
    this.photoNodes = new PhotoNodes(maxAnisotropy);
    this.floatingPhrases = new FloatingPhrases(maxAnisotropy);
    this.warpIntro = new WarpIntro();

    this.sceneManager.scene.add(
      this.starfield.points,
      this.blackHoleCore.group,
      this.spiralGalaxy.points,
      this.floatingPhrases.group,
      this.photoNodes.group,
      this.warpIntro.group
    );

    this.interactionManager = new InteractionManager(
      canvas,
      this.sceneManager.camera,
      this.controlsManager,
      this.photoNodes
    );

    this.overlayUI = new OverlayUI({
      onEnterUniverse: this.handleEnterUniverse,
      onToggleAudio: this.handleToggleAudio,
      onResetView: this.handleResetView,
      onExitFocus: this.handleExitFocus,
      onPrevMemory: this.handlePrevMemory,
      onNextMemory: this.handleNextMemory,
    });

    window.addEventListener('resize', this.handleResize, { passive: true });
    window.visualViewport?.addEventListener('resize', this.handleResize, { passive: true });
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.startLoop();
  }

  private activateGalaxyExploration(): void {
    this.explorationActive = true;
    this.controlsManager.setInteractive(true);
    this.interactionManager.setEnabled(true);
    this.overlayUI.setAudioAvailable(this.audioManager.isAudioAvailable());
    this.overlayUI.showHud();
  }

  private startLoop(): void {
    if (this.animationFrameId !== null || document.hidden) return;
    this.lastTimestamp = performance.now() * 0.001;
    this.animationFrameId = window.requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    if (this.animationFrameId !== null) {
      window.cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    this.stopLoop();

    window.removeEventListener('resize', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    if (this.warpIntro) {
      this.warpIntro.dispose();
      this.warpIntro = null;
    }

    this.overlayUI.dispose();
    this.audioManager.dispose();
    this.interactionManager.dispose();
    this.photoNodes.dispose();
    this.floatingPhrases.dispose();
    this.spiralGalaxy.dispose();
    this.blackHoleCore.dispose();
    this.starfield.dispose();
    this.controlsManager.dispose();
    this.sceneManager.dispose();
  }
}
