import type { Db } from './db.js';
import type { Hub } from './infra.js';
import type { MockRail } from './adapters/provider.js';

export interface Ctx {
  db: Db;
  hub: Hub;
  rail: MockRail;
}

export type SceneKey = 'bakipay' | 'ak-normal' | 'ak-reversed' | 'jod-normal' | 'jod-mismatch';
export type BeatKey = 'bakipay-normal' | 'bakipay-exception' | 'ak-normal' | 'ak-reversed' | 'jod-normal' | 'jod-mismatch';
export const SCENE_KEYS: SceneKey[] = ['bakipay', 'ak-normal', 'ak-reversed', 'jod-normal', 'jod-mismatch'];

export const SCENES: Record<SceneKey, { module: 'bakipay' | 'aajkikamai' | 'jod'; beats: BeatKey[] }> = {
  bakipay: { module: 'bakipay', beats: ['bakipay-normal', 'bakipay-exception'] },
  'ak-normal': { module: 'aajkikamai', beats: ['ak-normal'] },
  'ak-reversed': { module: 'aajkikamai', beats: ['ak-reversed'] },
  'jod-normal': { module: 'jod', beats: ['jod-normal'] },
  'jod-mismatch': { module: 'jod', beats: ['jod-mismatch'] },
};

export const BEATS: Record<BeatKey, { scene: SceneKey; endpoint: string; targetSeconds: number | null }> = {
  'bakipay-normal': { scene: 'bakipay', endpoint: "Ramesh's confirmed receipt is shown", targetSeconds: 22 },
  'bakipay-exception': { scene: 'bakipay', endpoint: "Sunita's confirmed receipt after the shop's correction", targetSeconds: null },
  'ak-normal': { scene: 'ak-normal', endpoint: 'Outstanding payout identified with its bank destination (the row that needs attention is opened)', targetSeconds: 8 },
  'ak-reversed': { scene: 'ak-reversed', endpoint: 'Early release receipt with the revised amount due tomorrow', targetSeconds: null },
  'jod-normal': { scene: 'jod-normal', endpoint: 'Review-ready draft generated from the same records', targetSeconds: 240 },
  'jod-mismatch': { scene: 'jod-mismatch', endpoint: 'Review-ready draft generated with the mismatch acknowledged', targetSeconds: null },
};
export const BEAT_KEYS = Object.keys(BEATS) as BeatKey[];
