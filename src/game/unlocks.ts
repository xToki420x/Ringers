import { VENUE_IDS, type VenueId } from '../render/venues';
import type { SaveData } from './save';

/**
 * What the player has earned. Shoes (equipment model ids), venues (venue ids),
 * outfits (cosmetics.ts ids) and shoe finishes can be locked until won on the
 * career ladder (see career.ts).
 */

export type UnlockKind = 'shoe' | 'venue' | 'outfit' | 'finish';

export interface Unlocks {
  shoe: string[];
  venue: string[];
  outfit: string[];
  finish: string[];
}

export const UNLOCK_KINDS: UnlockKind[] = ['shoe', 'venue', 'outfit', 'finish'];

export function isUnlocked(data: SaveData, kind: UnlockKind, id: string): boolean {
  return data.unlocked[kind].includes(id);
}

/** Grants an item; returns true if it was newly unlocked. */
export function unlock(data: SaveData, kind: UnlockKind, id: string): boolean {
  if (isUnlocked(data, kind, id)) return false;
  data.unlocked[kind].push(id);
  return true;
}

/** Venues this build has that the player may pick, in catalogue order. */
export function playableVenues(data: SaveData): VenueId[] {
  return VENUE_IDS.filter((id) => isUnlocked(data, 'venue', id));
}

/** The venue to play a quick match at: the chosen one if it is open to the player, else the first that is. */
export function playableVenue(data: SaveData, wanted: string | undefined = data.quick.venue): VenueId {
  const open = playableVenues(data);
  return open.find((id) => id === wanted) ?? open[0] ?? VENUE_IDS[0];
}
