import type { SaveData } from './save';

/**
 * What the player has earned. Shoes (equipment model ids), venues (venue ids)
 * and outfits (cosmetics.ts ids) can be locked until won on the career ladder.
 */

export type UnlockKind = 'shoe' | 'venue' | 'outfit';

export interface Unlocks {
  shoe: string[];
  venue: string[];
  outfit: string[];
}

export function isUnlocked(data: SaveData, kind: UnlockKind, id: string): boolean {
  return data.unlocked[kind].includes(id);
}

/** Grants an item; returns true if it was newly unlocked. */
export function unlock(data: SaveData, kind: UnlockKind, id: string): boolean {
  if (isUnlocked(data, kind, id)) return false;
  data.unlocked[kind].push(id);
  return true;
}
