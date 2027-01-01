import type { GameSettings, QualityPreset, SaveData } from './types';

const STORAGE_KEY = 'parcel_panic_neon_monsoon_v1';

const DEFAULT_SETTINGS: GameSettings = {
  quality: 'medium',
  cameraShake: true,
  motionBlur: true,
  filmGrain: true,
  muted: false,
};

const DEFAULT_SAVE: SaveData = {
  highScore: 0,
  bestDistance: 0,
  totalCoins: 0,
  runsCompleted: 0,
  settings: { ...DEFAULT_SETTINGS },
};

function isValidQuality(value: unknown): value is QualityPreset {
  return value === 'low' || value === 'medium' || value === 'high';
}

export class SaveManager {
  private data: SaveData;

  constructor() {
    this.data = this.load();
  }

  private load(): SaveData {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SAVE, settings: { ...DEFAULT_SETTINGS } };
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      const rawSettings = parsed.settings ?? ({} as Partial<GameSettings>);

      return {
        highScore: typeof parsed.highScore === 'number' && Number.isFinite(parsed.highScore)
          ? Math.max(0, Math.floor(parsed.highScore))
          : 0,
        bestDistance: typeof parsed.bestDistance === 'number' && Number.isFinite(parsed.bestDistance)
          ? Math.max(0, Math.floor(parsed.bestDistance))
          : 0,
        totalCoins: typeof parsed.totalCoins === 'number' && Number.isFinite(parsed.totalCoins)
          ? Math.max(0, Math.floor(parsed.totalCoins))
          : 0,
        runsCompleted: typeof parsed.runsCompleted === 'number' && Number.isFinite(parsed.runsCompleted)
          ? Math.max(0, Math.floor(parsed.runsCompleted))
          : 0,
        settings: {
          quality: isValidQuality(rawSettings.quality) ? rawSettings.quality : 'medium',
          cameraShake: typeof rawSettings.cameraShake === 'boolean' ? rawSettings.cameraShake : true,
          motionBlur: typeof rawSettings.motionBlur === 'boolean' ? rawSettings.motionBlur : true,
          filmGrain: typeof rawSettings.filmGrain === 'boolean' ? rawSettings.filmGrain : true,
          muted: typeof rawSettings.muted === 'boolean' ? rawSettings.muted : false,
        },
      };
    } catch {
      return { ...DEFAULT_SAVE, settings: { ...DEFAULT_SETTINGS } };
    }
  }

  private persist(): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota or private browsing errors cleanly.
    }
  }

  getData(): SaveData {
    return {
      ...this.data,
      settings: { ...this.data.settings },
    };
  }

  getSettings(): GameSettings {
    return { ...this.data.settings };
  }

  updateSettings(patch: Partial<GameSettings>): GameSettings {
    this.data.settings = {
      ...this.data.settings,
      ...patch,
    };
    this.persist();
    return this.getSettings();
  }

  recordRun(score: number, distance: number, coins: number): SaveData {
    const cleanScore = Math.max(0, Math.floor(score));
    const cleanDist = Math.max(0, Math.floor(distance));
    const cleanCoins = Math.max(0, Math.floor(coins));

    this.data.highScore = Math.max(this.data.highScore, cleanScore);
    this.data.bestDistance = Math.max(this.data.bestDistance, cleanDist);
    this.data.totalCoins += cleanCoins;
    this.data.runsCompleted += 1;
    this.persist();
    return this.getData();
  }
}
