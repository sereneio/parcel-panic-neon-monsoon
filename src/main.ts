import './style.css';
import { ParcelPanicGame } from './game';
import { GameUI } from './ui';

const app = document.querySelector<HTMLElement>('#app');
if (!app) {
  throw new Error('Root #app element missing');
}

const canvasHost = document.createElement('div');
canvasHost.id = 'game-canvas-host';
app.appendChild(canvasHost);

const uiHost = document.createElement('div');
uiHost.id = 'ui-host';
app.appendChild(uiHost);

let ui: GameUI | null = null;

const game = new ParcelPanicGame(canvasHost, (snapshot) => {
  ui?.update(snapshot);
});

ui = new GameUI(uiHost, game.getSettings(), {
  onStart: () => game.startRun(),
  onPauseToggle: () => game.togglePause(),
  onMenu: () => game.returnToMenu(),
  onSettingsChange: (patch) => {
    const updated = game.updateSettings(patch);
    ui?.syncSettings(updated);
  },
});

void game.init((pct, label) => {
  ui?.setLoadingProgress(pct, label);
}).then(() => {
  ui?.finishLoading();
});

window.addEventListener('beforeunload', () => {
  game.dispose();
});
