import type { PitchDistance } from '../core/constants';
import { factoryLoadout, FINISHES, sanitizeLoadout, type Grip, type Loadout } from '../core/equipment';
import type { ScoringMode } from '../core/scoring';
import type { Difficulty } from '../input/throwControl';
import type { PitMaterial } from '../physics/physicsWorld';
import { sanitizeCharacter, type CharacterId } from '../render/characters';
import type { PitcherLook } from '../render/pitcher';
import type { Quality } from '../render/textures';
import { venueOf, type VenueId } from '../render/venues';
import { weatherOf, type Weather } from '../physics/weather';
import { newLadder, sanitizeLadder, STARTING_UNLOCKS, TIERS, type Ladder } from './career';
import { OUTFITS } from './cosmetics';
import { playableVenue, UNLOCK_KINDS, type Unlocks } from './unlocks';
import type { TimeOfDay } from './match';
import type { Tournament } from './tournament';

export interface Settings {
  volume: number;
  haptics: boolean;
  hand: 1 | -1;
  difficulty: Difficulty;
  guides: boolean;
  quality: Quality;
  metric: boolean;
  slowmo: boolean;
  fastAi: boolean;
  /** The pitcher you play as. */
  character: CharacterId;
  /** Spoken commentary and its captions. */
  announcer: boolean;
}

export interface Career {
  games: number;
  wins: number;
  shoes: number;
  ringers: number;
  doubles: number;
  inCount: number;
  countPoints: number;
  bestRingerPct: number;
  longestRingerStreak: number;
  titles: number;
  tournaments: number;
  practiceShoes: number;
  practiceRingers: number;
}

export interface QuickPrefs {
  opponent: number;
  mode: ScoringMode;
  target: number;
  distance: PitchDistance;
  pit: PitMaterial;
  time: TimeOfDay;
  /** Venue for quick matches, practice, new online rooms and the title screen. */
  venue: VenueId;
  /** Weather for quick matches, practice and new online rooms. */
  weather: Weather;
}

/**
 * Version 2 added the career ladder: shoes and venues it awards became
 * locked (version 1 saves keep whatever they were using; see load()).
 */
export const SAVE_VERSION = 2;

export interface SaveData {
  version: typeof SAVE_VERSION;
  name: string;
  settings: Settings;
  loadout: Loadout;
  grip: Grip;
  career: Career;
  quick: QuickPrefs;
  tournament: Tournament | null;
  seenTutorial: boolean;
  /** Shoes, venues, outfits and finishes the player has earned (see unlocks.ts). */
  unlocked: Unlocks;
  /** Locker-room customisation of each character (checked with playerLook before use). */
  looks: Partial<Record<CharacterId, PitcherLook>>;
  /** Career ladder progress (see career.ts). */
  ladder: Ladder;
}

const KEY = 'ringers.save.v1';

function defaultQuality(): Quality {
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const cores = navigator.hardwareConcurrency ?? 4;
  // PCs and laptops (mouse, not touch) get the full-detail scene.
  if (window.matchMedia?.('(pointer: fine)').matches && cores >= 4) return 'high';
  if (mem <= 2 || cores <= 4) return 'low';
  if (mem <= 4) return 'medium';
  return 'high';
}

export function defaults(): SaveData {
  return {
    version: SAVE_VERSION,
    name: 'You',
    settings: { volume: 0.8, haptics: true, hand: 1, difficulty: 'amateur', guides: true, quality: defaultQuality(), metric: false, slowmo: true, fastAi: false, character: 'cody', announcer: true },
    // New players start in the backyard with the one shoe they own.
    loadout: factoryLoadout(STARTING_UNLOCKS.shoe[0]),
    grip: 'flip',
    career: {
      games: 0, wins: 0, shoes: 0, ringers: 0, doubles: 0, inCount: 0, countPoints: 0, bestRingerPct: 0,
      longestRingerStreak: 0, titles: 0, tournaments: 0, practiceShoes: 0, practiceRingers: 0,
    },
    quick: { opponent: 1, mode: 'cancellation', target: 21, distance: 40, pit: 'sand', time: 'afternoon', venue: STARTING_UNLOCKS.venue[0], weather: 'calm' },
    tournament: null,
    seenTutorial: false,
    unlocked: defaultUnlocks(),
    looks: {},
    ladder: newLadder(),
  };
}

/** What a new player has: everything the career ladder doesn't award, plus the starting shoe and venues. */
export function defaultUnlocks(): Unlocks {
  const earned = (kind: keyof Unlocks) => new Set(TIERS.flatMap((t) => t.rewards.filter((r) => r.kind === kind).map((r) => r.id)));
  const finishes = earned('finish');
  return {
    shoe: [...STARTING_UNLOCKS.shoe],
    venue: [...STARTING_UNLOCKS.venue],
    outfit: OUTFITS.filter((o) => o.unlock === 'free').map((o) => o.id),
    finish: Object.keys(FINISHES).filter((f) => !finishes.has(f)),
  };
}

/**
 * Items the player has earned. A version 1 save predates the ladder (its
 * lists, if any, held everything), so it starts from the defaults; whatever
 * the player has equipped and their chosen venue always stay theirs.
 */
function migrateUnlocks(d: SaveData, s: Partial<SaveData>, loadout: Loadout, venue: VenueId): Unlocks {
  const pre = (s.version ?? 1) < SAVE_VERSION;
  const saved = (s.unlocked ?? {}) as Partial<Unlocks>;
  const merged = {} as Unlocks;
  for (const kind of UNLOCK_KINDS) {
    const keep = pre && kind !== 'outfit' ? [] : (saved[kind] ?? []).filter((x): x is string => typeof x === 'string');
    merged[kind] = [...new Set([...d.unlocked[kind], ...keep])];
  }
  const grant = (kind: keyof Unlocks, id: string) => merged[kind].includes(id) || merged[kind].push(id);
  grant('shoe', loadout.model);
  grant('finish', loadout.finish);
  if (pre) grant('venue', venue);
  return merged;
}

export function load(): SaveData {
  const d = defaults();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<SaveData>;
    // Shoes saved before the current catalogue are mapped onto it.
    if (s.tournament?.entrants) for (const e of Object.values(s.tournament.entrants)) e.loadout = sanitizeLoadout(e.loadout);
    const loadout = s.loadout ? sanitizeLoadout(s.loadout) : d.loadout;
    // Saves from before venues (or naming one no longer offered) play at the championship grounds.
    const venue = venueOf(s.quick?.venue);
    const data: SaveData = {
      ...d,
      ...s,
      version: SAVE_VERSION,
      settings: { ...d.settings, ...(s.settings ?? {}), character: sanitizeCharacter(s.settings?.character) },
      career: { ...d.career, ...(s.career ?? {}) },
      // Saves from before weather (or with an unknown one) play in calm air.
      quick: { ...d.quick, ...(s.quick ?? {}), venue, weather: weatherOf(s.quick?.weather) },
      loadout,
      tournament: s.tournament && s.tournament.version === 1 ? s.tournament : null,
      unlocked: migrateUnlocks(d, s, loadout, venue),
      ladder: sanitizeLadder(s.ladder),
    };
    data.quick.venue = playableVenue(data);
    return data;
  } catch {
    return d;
  }
}

export function save(data: SaveData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* storage full or unavailable: progress is kept for this session only */
  }
}

export function resetSave(): SaveData {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  return defaults();
}
