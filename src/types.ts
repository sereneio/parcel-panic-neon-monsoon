export type QualityPreset = 'low' | 'medium' | 'high';

export type RouteType = 'market' | 'rooftops' | 'metro';

export type GameMode = 'menu' | 'playing' | 'paused' | 'gameover';

export type LaneIndex = -1 | 0 | 1;

export type PlayerAction =
  | 'running'
  | 'jumping'
  | 'falling'
  | 'sliding'
  | 'wallrunning_left'
  | 'wallrunning_right'
  | 'grinding'
  | 'ziplining'
  | 'stumbling'
  | 'crashed';

export type ObstacleKind =
  | 'tram'
  | 'barrier_low'
  | 'barrier_high'
  | 'scaffolding'
  | 'puddle'
  | 'delivery_cart'
  | 'collapsing_sign'
  | 'grind_rail'
  | 'wall_panel'
  | 'zipline'
  | 'route_gate';

export interface GameSettings {
  quality: QualityPreset;
  cameraShake: boolean;
  motionBlur: boolean;
  filmGrain: boolean;
  muted: boolean;
}

export interface SaveData {
  highScore: number;
  bestDistance: number;
  totalCoins: number;
  runsCompleted: number;
  settings: GameSettings;
}

export interface HudSnapshot {
  mode: GameMode;
  score: number;
  distance: number;
  coins: number;
  speed: number;
  route: RouteType;
  nextRouteIn: number;
  action: PlayerAction;
  stumbles: number;
  maxStumbles: number;
  highScore: number;
  bestDistance: number;
  totalCoins: number;
  deathReason: string;
  routePrompt: string | null;
  nearMissBanner: string | null;
}

export const WORLD_CONFIG = {
  LANE_WIDTH: 3.2,
  TRACK_WIDTH: 11.4,
  SEGMENT_LENGTH: 40,
  VISIBLE_SEGMENTS_AHEAD: 7,
  VISIBLE_SEGMENTS_BEHIND: 1,
  BASE_SPEED: 22,
  MAX_SPEED: 52,
  SPEED_RAMP_PER_SEC: 0.42,
  GRAVITY: 46,
  JUMP_VELOCITY: 17.2,
  FAST_FALL_VELOCITY: -28,
  SLIDE_DURATION: 0.68,
  LANE_SWITCH_SPEED: 14.5,
  COYOTE_TIME: 0.11,
  JUMP_BUFFER_TIME: 0.14,
  STUMBLE_DURATION: 0.55,
  STUMBLE_RESET_TIME: 12,
  MAX_STUMBLES: 2,
  ROUTE_MIN_DURATION: 30,
  ROUTE_MAX_DURATION: 45,
  RAIL_HEIGHT: 1.15,
  ZIPLINE_HEIGHT: 3.65,
  WALL_RUN_HEIGHT: 1.65,
  TRAM_ROOF_HEIGHT: 3.05,
} as const;

export const ROUTE_META: Record<
  RouteType,
  {
    label: string;
    subtitle: string;
    fogColor: number;
    skyColor: number;
    accentHex: string;
    accentColor: number;
    roadColor: number;
    wallColor: number;
    speedMultiplier: number;
    fogDensity: number;
  }
> = {
  market: {
    label: 'Market Street',
    subtitle: 'Crowded lanterns & awnings',
    fogColor: 0x0d1b24,
    skyColor: 0x0a1620,
    accentHex: '#ff9642',
    accentColor: 0xff9642,
    roadColor: 0x1b242c,
    wallColor: 0x22303c,
    speedMultiplier: 1.0,
    fogDensity: 0.0085,
  },
  rooftops: {
    label: 'Rooftops',
    subtitle: 'High rails, cables & risk',
    fogColor: 0x0b2230,
    skyColor: 0x091d2b,
    accentHex: '#2ee6d6',
    accentColor: 0x2ee6d6,
    roadColor: 0x26323d,
    wallColor: 0x1a2834,
    speedMultiplier: 1.08,
    fogDensity: 0.0062,
  },
  metro: {
    label: 'Metro Tunnel',
    subtitle: 'Fast dark rails & trams',
    fogColor: 0x070d14,
    skyColor: 0x050a10,
    accentHex: '#f5b041',
    accentColor: 0xf5b041,
    roadColor: 0x141a21,
    wallColor: 0x1a222b,
    speedMultiplier: 1.15,
    fogDensity: 0.0115,
  },
};
