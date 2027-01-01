import { ROUTE_META, type GameSettings, type HudSnapshot, type QualityPreset } from './types';

interface UiCallbacks {
  onStart: () => void;
  onPauseToggle: () => void;
  onMenu: () => void;
  onSettingsChange: (patch: Partial<GameSettings>) => void;
}

const ACTION_LABEL: Record<string, string> = {
  running: 'SPRINT',
  jumping: 'AIR',
  falling: 'DROP',
  sliding: 'SLIDE',
  wallrunning_left: 'WALL-RUN L',
  wallrunning_right: 'WALL-RUN R',
  grinding: 'GRIND',
  ziplining: 'ZIPLINE',
  stumbling: 'STUMBLE',
  crashed: 'DOWN',
};

export class GameUI {
  private readonly root: HTMLElement;
  private readonly callbacks: UiCallbacks;
  private settingsOpen = false;

  private readonly loadingScreen: HTMLElement;
  private readonly loadingBar: HTMLElement;
  private readonly loadingStatus: HTMLElement;
  private readonly menuScreen: HTMLElement;
  private readonly hudScreen: HTMLElement;
  private readonly pauseScreen: HTMLElement;
  private readonly gameOverScreen: HTMLElement;
  private readonly settingsPanel: HTMLElement;

  private readonly scoreVal: HTMLElement;
  private readonly distVal: HTMLElement;
  private readonly coinVal: HTMLElement;
  private readonly speedVal: HTMLElement;
  private readonly routeBadge: HTMLElement;
  private readonly actionChip: HTMLElement;
  private readonly stumbleBar: HTMLElement;
  private readonly routeBanner: HTMLElement;
  private readonly nearMissToast: HTMLElement;
  private readonly routeTimerVal: HTMLElement;

  private readonly menuBestVal: HTMLElement;
  private readonly menuCoinsVal: HTMLElement;

  private readonly overReason: HTMLElement;
  private readonly overScore: HTMLElement;
  private readonly overDist: HTMLElement;
  private readonly overCoins: HTMLElement;
  private readonly overBest: HTMLElement;

  private readonly qualityButtons: Map<QualityPreset, HTMLButtonElement> = new Map();
  private readonly shakeToggle: HTMLInputElement;
  private readonly blurToggle: HTMLInputElement;
  private readonly grainToggle: HTMLInputElement;
  private readonly muteToggle: HTMLInputElement;

  constructor(root: HTMLElement, initialSettings: GameSettings, callbacks: UiCallbacks) {
    this.root = root;
    this.callbacks = callbacks;

    this.root.innerHTML = `
      <div class="ui-layer" id="ui-root">
        <!-- Loading Screen -->
        <section class="overlay loading-overlay" id="loading-screen" aria-label="Loading">
          <div class="loading-card">
            <div class="eyebrow">PARCEL PANIC</div>
            <h2 class="loading-title">NEON MONSOON</h2>
            <div class="progress-track">
              <div class="progress-fill" id="loading-bar"></div>
            </div>
            <p class="loading-status" id="loading-status">Initializing WebGL2 renderer…</p>
          </div>
        </section>

        <!-- Main Menu Overlay -->
        <section class="overlay menu-overlay hidden" id="menu-screen" aria-label="Main Menu">
          <div class="menu-stack">
            <div class="eyebrow">KESTREL EXPRESS · MONSOON RUN</div>
            <h1 class="game-title">PARCEL PANIC<span class="title-sub">NEON MONSOON</span></h1>
            <p class="menu-lead">Dash through rain-slicked Market Street, high-wire Rooftops, and express Metro Tunnels. Steer, jump, slide, wall-run, grind, and zipline under full neon HDRI lighting.</p>
            <div class="menu-actions">
              <button class="btn btn-primary" id="btn-play" type="button">PLAY RUN</button>
              <button class="btn btn-secondary" id="btn-open-settings" type="button">SETTINGS</button>
            </div>
            <div class="menu-stats">
              <div class="stat-pair"><span class="stat-label">BEST SCORE</span><strong class="stat-num" id="menu-best">0</strong></div>
              <div class="stat-pair"><span class="stat-label">BANKED COINS</span><strong class="stat-num" id="menu-coins">0</strong></div>
            </div>
            <div class="controls-strip">
              <span><kbd>A/D</kbd> or <kbd>←/→</kbd> Lane</span>
              <span><kbd>W</kbd>/<kbd>↑</kbd>/<kbd>Space</kbd> Jump / Latch</span>
              <span><kbd>S</kbd>/<kbd>↓</kbd> Slide / Fast-fall</span>
              <span><kbd>P</kbd> Pause</span>
            </div>
          </div>
        </section>

        <!-- Active HUD -->
        <section class="hud-overlay hidden" id="hud-screen" aria-label="Game HUD">
          <div class="hud-top">
            <div class="hud-group hud-left">
              <div class="hud-metric">
                <span class="hud-label">SCORE</span>
                <strong class="hud-value" id="hud-score">0</strong>
              </div>
              <div class="hud-metric">
                <span class="hud-label">DIST</span>
                <strong class="hud-value" id="hud-dist">0m</strong>
              </div>
              <div class="hud-metric">
                <span class="hud-label">COINS</span>
                <strong class="hud-value accent-amber" id="hud-coins">0</strong>
              </div>
            </div>

            <div class="hud-center">
              <div class="route-badge" id="hud-route">MARKET STREET</div>
              <div class="route-next">FORK IN <span id="hud-route-timer">34s</span></div>
            </div>

            <div class="hud-group hud-right">
              <div class="hud-metric right">
                <span class="hud-label">SPEED</span>
                <strong class="hud-value accent-teal" id="hud-speed">14 m/s</strong>
              </div>
              <button class="btn-icon" id="btn-pause" type="button" aria-label="Pause Game">II</button>
            </div>
          </div>

          <div class="toast-stack">
            <div class="route-banner hidden" id="route-banner"></div>
            <div class="nearmiss-toast hidden" id="nearmiss-toast"></div>
          </div>

          <div class="hud-bottom">
            <div class="status-cluster">
              <span class="action-chip" id="hud-action">SPRINT</span>
              <div class="integrity-wrap" aria-label="Stumble Buffer">
                <span class="hud-label">BALANCE</span>
                <div class="stumble-dots" id="hud-stumbles"></div>
              </div>
            </div>
          </div>
        </section>

        <!-- Pause Overlay -->
        <section class="overlay modal-overlay hidden" id="pause-screen" aria-label="Paused">
          <div class="modal-card">
            <h2 class="modal-title">PAUSED</h2>
            <p class="modal-sub">Catch your breath. The rain keeps falling.</p>
            <div class="modal-actions">
              <button class="btn btn-primary" id="btn-resume" type="button">RESUME</button>
              <button class="btn btn-secondary" id="btn-pause-settings" type="button">SETTINGS</button>
              <button class="btn btn-ghost" id="btn-pause-restart" type="button">RESTART</button>
              <button class="btn btn-ghost" id="btn-pause-menu" type="button">MAIN MENU</button>
            </div>
          </div>
        </section>

        <!-- Game Over Overlay -->
        <section class="overlay modal-overlay hidden" id="gameover-screen" aria-label="Game Over">
          <div class="modal-card">
            <div class="eyebrow warn-text">RUN INTERRUPTED</div>
            <h2 class="modal-title">PARCEL DROPPED</h2>
            <p class="modal-sub" id="over-reason">Hit an obstacle</p>
            <div class="summary-grid">
              <div class="summary-cell"><span class="stat-label">SCORE</span><strong id="over-score">0</strong></div>
              <div class="summary-cell"><span class="stat-label">DISTANCE</span><strong id="over-dist">0m</strong></div>
              <div class="summary-cell"><span class="stat-label">COINS</span><strong class="accent-amber" id="over-coins">0</strong></div>
              <div class="summary-cell"><span class="stat-label">BEST</span><strong class="accent-teal" id="over-best">0</strong></div>
            </div>
            <div class="modal-actions">
              <button class="btn btn-primary" id="btn-retry" type="button">RUN AGAIN</button>
              <button class="btn btn-ghost" id="btn-over-menu" type="button">MAIN MENU</button>
            </div>
          </div>
        </section>

        <!-- Settings Drawer -->
        <section class="overlay modal-overlay hidden" id="settings-panel" aria-label="Settings">
          <div class="modal-card settings-card">
            <div class="settings-header">
              <h2 class="modal-title">SETTINGS</h2>
              <button class="btn-icon" id="btn-close-settings" type="button" aria-label="Close Settings">✕</button>
            </div>

            <div class="setting-block">
              <span class="stat-label">GRAPHICS QUALITY</span>
              <div class="segmented" role="group" aria-label="Quality Preset">
                <button type="button" data-quality="low">Low</button>
                <button type="button" data-quality="medium">Medium</button>
                <button type="button" data-quality="high">High</button>
              </div>
              <span class="setting-hint">High enables planar wet-road reflections, 3-cascade shadows &amp; denser rain.</span>
            </div>

            <div class="toggle-list">
              <label class="toggle-row">
                <span>Camera Shake</span>
                <input type="checkbox" id="toggle-shake" />
              </label>
              <label class="toggle-row">
                <span>Motion Blur</span>
                <input type="checkbox" id="toggle-blur" />
              </label>
              <label class="toggle-row">
                <span>Film Grain</span>
                <input type="checkbox" id="toggle-grain" />
              </label>
              <label class="toggle-row">
                <span>Mute Audio</span>
                <input type="checkbox" id="toggle-mute" />
              </label>
            </div>

            <div class="modal-actions">
              <button class="btn btn-primary" id="btn-settings-done" type="button">DONE</button>
            </div>
          </div>
        </section>
      </div>
    `;

    this.loadingScreen = this.q('#loading-screen');
    this.loadingBar = this.q('#loading-bar');
    this.loadingStatus = this.q('#loading-status');
    this.menuScreen = this.q('#menu-screen');
    this.hudScreen = this.q('#hud-screen');
    this.pauseScreen = this.q('#pause-screen');
    this.gameOverScreen = this.q('#gameover-screen');
    this.settingsPanel = this.q('#settings-panel');

    this.scoreVal = this.q('#hud-score');
    this.distVal = this.q('#hud-dist');
    this.coinVal = this.q('#hud-coins');
    this.speedVal = this.q('#hud-speed');
    this.routeBadge = this.q('#hud-route');
    this.actionChip = this.q('#hud-action');
    this.stumbleBar = this.q('#hud-stumbles');
    this.routeBanner = this.q('#route-banner');
    this.nearMissToast = this.q('#nearmiss-toast');
    this.routeTimerVal = this.q('#hud-route-timer');

    this.menuBestVal = this.q('#menu-best');
    this.menuCoinsVal = this.q('#menu-coins');

    this.overReason = this.q('#over-reason');
    this.overScore = this.q('#over-score');
    this.overDist = this.q('#over-dist');
    this.overCoins = this.q('#over-coins');
    this.overBest = this.q('#over-best');

    this.shakeToggle = this.q('#toggle-shake') as HTMLInputElement;
    this.blurToggle = this.q('#toggle-blur') as HTMLInputElement;
    this.grainToggle = this.q('#toggle-grain') as HTMLInputElement;
    this.muteToggle = this.q('#toggle-mute') as HTMLInputElement;

    this.root.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      const preset = btn.dataset.quality as QualityPreset;
      this.qualityButtons.set(preset, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onSettingsChange({ quality: preset });
        this.qualityButtons.forEach((b, p) => b.classList.toggle('active', p === preset));
      });
    });

    this.q('#btn-play').addEventListener('click', () => this.callbacks.onStart());
    this.q('#btn-open-settings').addEventListener('click', () => this.setSettingsOpen(true));
    this.q('#btn-pause').addEventListener('click', () => this.callbacks.onPauseToggle());
    this.q('#btn-resume').addEventListener('click', () => this.callbacks.onPauseToggle());
    this.q('#btn-pause-settings').addEventListener('click', () => this.setSettingsOpen(true));
    this.q('#btn-pause-restart').addEventListener('click', () => this.callbacks.onStart());
    this.q('#btn-pause-menu').addEventListener('click', () => this.callbacks.onMenu());
    this.q('#btn-retry').addEventListener('click', () => this.callbacks.onStart());
    this.q('#btn-over-menu').addEventListener('click', () => this.callbacks.onMenu());
    this.q('#btn-close-settings').addEventListener('click', () => this.setSettingsOpen(false));
    this.q('#btn-settings-done').addEventListener('click', () => this.setSettingsOpen(false));

    this.shakeToggle.addEventListener('change', () => {
      this.callbacks.onSettingsChange({ cameraShake: this.shakeToggle.checked });
    });
    this.blurToggle.addEventListener('change', () => {
      this.callbacks.onSettingsChange({ motionBlur: this.blurToggle.checked });
    });
    this.grainToggle.addEventListener('change', () => {
      this.callbacks.onSettingsChange({ filmGrain: this.grainToggle.checked });
    });
    this.muteToggle.addEventListener('change', () => {
      this.callbacks.onSettingsChange({ muted: this.muteToggle.checked });
    });

    this.syncSettings(initialSettings);
  }

  private q(selector: string): HTMLElement {
    const el = this.root.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`Missing UI element: ${selector}`);
    return el;
  }

  setLoadingProgress(pct: number, label: string): void {
    this.loadingBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    this.loadingStatus.textContent = label;
  }

  finishLoading(): void {
    this.loadingScreen.classList.add('hidden');
  }

  syncSettings(settings: GameSettings): void {
    this.qualityButtons.forEach((btn, preset) => {
      btn.classList.toggle('active', preset === settings.quality);
    });
    this.shakeToggle.checked = settings.cameraShake;
    this.blurToggle.checked = settings.motionBlur;
    this.grainToggle.checked = settings.filmGrain;
    this.muteToggle.checked = settings.muted;
  }

  private setSettingsOpen(open: boolean): void {
    this.settingsOpen = open;
    this.settingsPanel.classList.toggle('hidden', !open);
  }

  update(snap: HudSnapshot): void {
    this.menuScreen.classList.toggle('hidden', snap.mode !== 'menu' || this.settingsOpen);
    this.hudScreen.classList.toggle('hidden', snap.mode !== 'playing');
    this.pauseScreen.classList.toggle('hidden', snap.mode !== 'paused' || this.settingsOpen);
    this.gameOverScreen.classList.toggle('hidden', snap.mode !== 'gameover');

    this.menuBestVal.textContent = snap.highScore.toLocaleString();
    this.menuCoinsVal.textContent = snap.totalCoins.toLocaleString();

    this.scoreVal.textContent = snap.score.toLocaleString();
    this.distVal.textContent = `${snap.distance}m`;
    this.coinVal.textContent = snap.coins.toString();
    this.speedVal.textContent = `${snap.speed} m/s`;
    this.routeTimerVal.textContent = `${snap.nextRouteIn}s`;

    const meta = ROUTE_META[snap.route];
    this.routeBadge.textContent = meta.label.toUpperCase();
    this.routeBadge.style.color = meta.accentHex;

    this.actionChip.textContent = ACTION_LABEL[snap.action] ?? snap.action.toUpperCase();
    this.actionChip.dataset.state = snap.action;

    let dotsHtml = '';
    for (let i = 0; i < snap.maxStumbles; i++) {
      const intact = i < snap.maxStumbles - snap.stumbles;
      dotsHtml += `<span class="pip ${intact ? 'on' : 'off'}"></span>`;
    }
    this.stumbleBar.innerHTML = dotsHtml;

    if (snap.routePrompt) {
      this.routeBanner.textContent = snap.routePrompt;
      this.routeBanner.classList.remove('hidden');
    } else {
      this.routeBanner.classList.add('hidden');
    }

    if (snap.nearMissBanner) {
      this.nearMissToast.textContent = snap.nearMissBanner;
      this.nearMissToast.classList.remove('hidden');
    } else {
      this.nearMissToast.classList.add('hidden');
    }

    if (snap.mode === 'gameover') {
      this.overReason.textContent = snap.deathReason;
      this.overScore.textContent = snap.score.toLocaleString();
      this.overDist.textContent = `${snap.distance}m`;
      this.overCoins.textContent = snap.coins.toString();
      this.overBest.textContent = snap.highScore.toLocaleString();
    }
  }
}
