import { FocusedMemoryState } from '../core/InteractionManager';

export type HudNavigationMode = 'idle' | 'displaced' | 'focused';

export interface OverlayUICallbacks {
  readonly onEnterUniverse: () => void;
  readonly onToggleAudio: () => boolean;
  readonly onResetView: () => void;
  readonly onExitFocus: () => void;
  readonly onPrevMemory: () => void;
  readonly onNextMemory: () => void;
}

const ICON_SOUND_ON = `
<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
  <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
  <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
</svg>`;

const ICON_SOUND_OFF = `
<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
  <line x1="23" y1="9" x2="17" y2="15"></line>
  <line x1="17" y1="9" x2="23" y2="15"></line>
</svg>`;

const ICON_RESET_VIEW = `
<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="7"></circle>
  <circle cx="12" cy="12" r="2"></circle>
  <line x1="12" y1="2" x2="12" y2="5"></line>
  <line x1="12" y1="19" x2="12" y2="22"></line>
  <line x1="2" y1="12" x2="5" y2="12"></line>
  <line x1="19" y1="12" x2="22" y2="12"></line>
</svg>`;

const ICON_CHEVRON_LEFT = `
<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <polyline points="15 18 9 12 15 6"></polyline>
</svg>`;

const ICON_CHEVRON_RIGHT = `
<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <polyline points="9 18 15 12 9 6"></polyline>
</svg>`;

export class OverlayUI {
  private readonly callbacks: OverlayUICallbacks;
  private readonly welcomeRoot: HTMLDivElement;
  private readonly enterButton: HTMLButtonElement;

  private readonly hudRoot: HTMLDivElement;
  private readonly audioButton: HTMLButtonElement;
  private readonly resetButton: HTMLButtonElement;
  private readonly exitFocusButton: HTMLButtonElement;

  private readonly focusPanelRoot: HTMLDivElement;
  private readonly dedicationTextEl: HTMLParagraphElement;
  private readonly counterTextEl: HTMLSpanElement;
  private readonly prevMemoryBtn: HTMLButtonElement;
  private readonly nextMemoryBtn: HTMLButtonElement;

  private removeWelcomeTimer: number | null = null;
  private textSwapTimer: number | null = null;
  private currentNavMode: HudNavigationMode = 'idle';
  private activeMemoryId: string | null = null;
  private swipeStartX: number | null = null;
  private swipeStartY: number | null = null;
  private entered = false;
  private isDisposed = false;

  private readonly handleEnterClick = (event: MouseEvent): void => {
    event.stopPropagation();
    if (this.entered || this.isDisposed) return;
    this.entered = true;

    this.enterButton.disabled = true;
    this.welcomeRoot.classList.add('is-fading-out');

    this.callbacks.onEnterUniverse();

    this.removeWelcomeTimer = window.setTimeout(() => {
      this.welcomeRoot.remove();
      this.removeWelcomeTimer = null;
    }, 700);
  };

  private readonly handleBlockTouch = (event: Event): void => {
    if (!this.entered) {
      event.stopPropagation();
    }
  };

  private readonly handleAudioClick = (event: MouseEvent): void => {
    event.stopPropagation();
    if (this.isDisposed) return;
    const isMuted = this.callbacks.onToggleAudio();
    this.updateAudioButtonState(isMuted);
  };

  private readonly handleResetClick = (event: MouseEvent): void => {
    event.stopPropagation();
    if (this.isDisposed) return;
    this.callbacks.onResetView();
  };

  private readonly handleExitFocusClick = (event: MouseEvent): void => {
    event.stopPropagation();
    if (this.isDisposed) return;
    this.callbacks.onExitFocus();
  };

  private readonly handlePrevMemoryClick = (event: MouseEvent): void => {
    event.stopPropagation();
    if (this.isDisposed) return;
    this.callbacks.onPrevMemory();
  };

  private readonly handleNextMemoryClick = (event: MouseEvent): void => {
    event.stopPropagation();
    if (this.isDisposed) return;
    this.callbacks.onNextMemory();
  };

  private readonly handlePanelPointerDown = (event: PointerEvent): void => {
    event.stopPropagation();
    this.swipeStartX = event.clientX;
    this.swipeStartY = event.clientY;
  };

  private readonly handlePanelPointerUp = (event: PointerEvent): void => {
    event.stopPropagation();
    if (this.swipeStartX === null || this.swipeStartY === null) return;

    const dx = event.clientX - this.swipeStartX;
    const dy = event.clientY - this.swipeStartY;
    this.swipeStartX = null;
    this.swipeStartY = null;

    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) {
        this.callbacks.onNextMemory();
      } else {
        this.callbacks.onPrevMemory();
      }
    }
  };

  constructor(callbacks: OverlayUICallbacks) {
    this.callbacks = callbacks;

    this.welcomeRoot = document.createElement('div');
    this.welcomeRoot.className = 'welcome-overlay';

    const contentCard = document.createElement('div');
    contentCard.className = 'welcome-card';

    const emblem = document.createElement('span');
    emblem.className = 'welcome-emblem';
    emblem.setAttribute('aria-hidden', 'true');
    emblem.textContent = '✦';

    const title = document.createElement('h1');
    title.className = 'welcome-title';
    title.textContent = 'Nuestro Universo';

    const subtitle = document.createElement('p');
    subtitle.className = 'welcome-subtitle';
    subtitle.textContent = 'Cada estrella guarda un instante con usted';

    this.enterButton = document.createElement('button');
    this.enterButton.type = 'button';
    this.enterButton.className = 'welcome-enter-btn';
    this.enterButton.textContent = 'Entrar al universo';

    contentCard.append(emblem, title, subtitle, this.enterButton);
    this.welcomeRoot.appendChild(contentCard);

    this.hudRoot = document.createElement('div');
    this.hudRoot.className = 'hud-dock';

    this.resetButton = document.createElement('button');
    this.resetButton.type = 'button';
    this.resetButton.className = 'hud-btn hud-nav-btn is-hidden';
    this.resetButton.setAttribute('aria-label', 'Centrar vista de la galaxia');
    this.resetButton.innerHTML = `${ICON_RESET_VIEW}<span class="hud-btn-label">Centrar vista</span>`;

    this.exitFocusButton = document.createElement('button');
    this.exitFocusButton.type = 'button';
    this.exitFocusButton.className = 'hud-btn hud-nav-btn hud-exit-focus-btn is-hidden';
    this.exitFocusButton.setAttribute('aria-label', 'Salir del recuerdo');
    this.exitFocusButton.textContent = '✕ Volver';

    this.audioButton = document.createElement('button');
    this.audioButton.type = 'button';
    this.audioButton.className = 'hud-btn hud-audio-btn is-unavailable';
    this.audioButton.disabled = true;
    this.updateAudioButtonState(false);

    this.hudRoot.append(this.resetButton, this.exitFocusButton, this.audioButton);

    this.focusPanelRoot = document.createElement('div');
    this.focusPanelRoot.className = 'memory-focus-panel';

    this.dedicationTextEl = document.createElement('p');
    this.dedicationTextEl.className = 'memory-dedication';

    const stepperRow = document.createElement('div');
    stepperRow.className = 'memory-stepper';

    this.prevMemoryBtn = document.createElement('button');
    this.prevMemoryBtn.type = 'button';
    this.prevMemoryBtn.className = 'memory-step-btn';
    this.prevMemoryBtn.setAttribute('aria-label', 'Recuerdo anterior');
    this.prevMemoryBtn.innerHTML = `${ICON_CHEVRON_LEFT}<span>Anterior</span>`;

    this.counterTextEl = document.createElement('span');
    this.counterTextEl.className = 'memory-counter';
    this.counterTextEl.textContent = '01 / 12';

    this.nextMemoryBtn = document.createElement('button');
    this.nextMemoryBtn.type = 'button';
    this.nextMemoryBtn.className = 'memory-step-btn';
    this.nextMemoryBtn.setAttribute('aria-label', 'Siguiente recuerdo');
    this.nextMemoryBtn.innerHTML = `<span>Siguiente</span>${ICON_CHEVRON_RIGHT}`;

    stepperRow.append(this.prevMemoryBtn, this.counterTextEl, this.nextMemoryBtn);
    this.focusPanelRoot.append(this.dedicationTextEl, stepperRow);

    document.body.append(this.welcomeRoot, this.hudRoot, this.focusPanelRoot);

    this.welcomeRoot.addEventListener('pointerdown', this.handleBlockTouch);
    this.welcomeRoot.addEventListener('wheel', this.handleBlockTouch, { passive: true });
    this.enterButton.addEventListener('click', this.handleEnterClick);
    this.audioButton.addEventListener('click', this.handleAudioClick);
    this.resetButton.addEventListener('click', this.handleResetClick);
    this.exitFocusButton.addEventListener('click', this.handleExitFocusClick);

    this.prevMemoryBtn.addEventListener('click', this.handlePrevMemoryClick);
    this.nextMemoryBtn.addEventListener('click', this.handleNextMemoryClick);
    this.focusPanelRoot.addEventListener('pointerdown', this.handlePanelPointerDown);
    this.focusPanelRoot.addEventListener('pointerup', this.handlePanelPointerUp);
  }

  public showHud(): void {
    if (this.isDisposed) return;
    this.hudRoot.classList.add('is-visible');
  }

  public setAudioAvailable(available: boolean): void {
    if (this.isDisposed) return;
    if (available) {
      this.audioButton.disabled = false;
      this.audioButton.classList.remove('is-unavailable');
    } else {
      this.audioButton.disabled = true;
      this.audioButton.classList.add('is-unavailable');
    }
  }

  public setNavigationMode(mode: HudNavigationMode): void {
    if (this.isDisposed || mode === this.currentNavMode) return;
    this.currentNavMode = mode;

    this.exitFocusButton.classList.toggle('is-hidden', mode !== 'focused');
    this.resetButton.classList.toggle('is-hidden', mode !== 'displaced');
  }

  public syncFocusedMemory(state: FocusedMemoryState | null): void {
    if (this.isDisposed) return;

    if (!state) {
      if (this.textSwapTimer !== null) {
        window.clearTimeout(this.textSwapTimer);
        this.textSwapTimer = null;
      }
      this.dedicationTextEl.classList.remove('is-switching');
      if (this.activeMemoryId !== null) {
        this.activeMemoryId = null;
        this.focusPanelRoot.classList.remove('is-visible');
      }
      return;
    }

    const nextId = state.memory.id;
    if (nextId === this.activeMemoryId) return;

    const wasAlreadyVisible = this.activeMemoryId !== null;
    this.activeMemoryId = nextId;

    const indexFormatted = String(state.index + 1).padStart(2, '0');
    const totalFormatted = String(state.total).padStart(2, '0');
    this.counterTextEl.textContent = `${indexFormatted} / ${totalFormatted}`;

    if (this.textSwapTimer !== null) {
      window.clearTimeout(this.textSwapTimer);
      this.textSwapTimer = null;
    }

    if (wasAlreadyVisible) {
      this.dedicationTextEl.classList.add('is-switching');
      this.textSwapTimer = window.setTimeout(() => {
        if (this.isDisposed) return;
        this.dedicationTextEl.textContent = state.memory.dedication;
        this.dedicationTextEl.classList.remove('is-switching');
        this.textSwapTimer = null;
      }, 150);
    } else {
      this.dedicationTextEl.textContent = state.memory.dedication;
      this.dedicationTextEl.classList.remove('is-switching');
      this.focusPanelRoot.classList.add('is-visible');
    }
  }

  private updateAudioButtonState(isMuted: boolean): void {
    this.audioButton.innerHTML = isMuted ? ICON_SOUND_OFF : ICON_SOUND_ON;
    this.audioButton.setAttribute('aria-pressed', String(isMuted));
    this.audioButton.setAttribute(
      'aria-label',
      isMuted ? 'Activar audio espacial' : 'Silenciar audio espacial'
    );
    this.audioButton.classList.toggle('is-muted', isMuted);
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    if (this.removeWelcomeTimer !== null) {
      window.clearTimeout(this.removeWelcomeTimer);
      this.removeWelcomeTimer = null;
    }

    if (this.textSwapTimer !== null) {
      window.clearTimeout(this.textSwapTimer);
      this.textSwapTimer = null;
    }

    this.welcomeRoot.removeEventListener('pointerdown', this.handleBlockTouch);
    this.welcomeRoot.removeEventListener('wheel', this.handleBlockTouch);
    this.enterButton.removeEventListener('click', this.handleEnterClick);
    this.audioButton.removeEventListener('click', this.handleAudioClick);
    this.resetButton.removeEventListener('click', this.handleResetClick);
    this.exitFocusButton.removeEventListener('click', this.handleExitFocusClick);

    this.prevMemoryBtn.removeEventListener('click', this.handlePrevMemoryClick);
    this.nextMemoryBtn.removeEventListener('click', this.handleNextMemoryClick);
    this.focusPanelRoot.removeEventListener('pointerdown', this.handlePanelPointerDown);
    this.focusPanelRoot.removeEventListener('pointerup', this.handlePanelPointerUp);

    this.welcomeRoot.remove();
    this.hudRoot.remove();
    this.focusPanelRoot.remove();
  }
}
