import type { PitchDistance } from '../core/constants';
import { FINISHES, MODELS, type FinishId, type ModelId } from '../core/equipment';
import type { ScoringMode } from '../core/scoring';
import type { Difficulty } from '../input/throwControl';
import type { PitMaterial } from '../physics/physicsWorld';
import { VENUES, venueOf, type VenueId } from '../render/venues';
import { outfitById } from './cosmetics';
import type { MatchConfig, TimeOfDay } from './match';
import { namedOpponent, type Opponent } from './roster';
import type { SaveData } from './save';
import { unlock, type UnlockKind } from './unlocks';

/**
 * The career ladder: from settling scores with the neighbours to the World
 * Championship. Each tier is a short event at its own venue against named
 * pitchers who get better rung by rung; winning it unlocks venues, shoes,
 * outfits and finishes for the rest of the game.
 *
 * Formats:
 * - `gauntlet`: beat each pitcher in turn; a loss just means a rematch.
 * - `league`: play everyone once and win enough games to take the pennant.
 * - `knockout`: single elimination; one loss and the event starts over.
 * - `championship`: the 64-pitcher World Championship (tournament.ts).
 */

export type TierFormat = 'gauntlet' | 'league' | 'knockout' | 'championship';

export interface CareerRival {
  /** Seeds the pitcher's hand, grip and shoes (stable across saves). */
  seed: number;
  name: string;
  /** Billing under the name. */
  blurb: string;
  /** Ringer percentage at the Amateur difficulty. */
  rating: number;
}

export interface Reward {
  kind: UnlockKind;
  id: string;
}

export interface Tier {
  id: string;
  name: string;
  /** The tier as said in a sentence once won ("the Lakeside Open"). */
  spoken: string;
  /** Venue id; one this build lacks plays at the fallback venue (see venueOf). */
  venue: string;
  /** Where it is held, for display whether or not this build has the venue. */
  place: string;
  blurb: string;
  format: TierFormat;
  /** League: wins needed to take the title. */
  winsNeeded?: number;
  game: { mode: ScoringMode; target: number; pit: PitMaterial; time: TimeOfDay };
  rivals: CareerRival[];
  rewards: Reward[];
}

export const TIERS: Tier[] = [
  {
    id: 'backyard',
    name: 'Backyard Bragging Rights',
    spoken: 'backyard bragging rights',
    venue: 'backyard',
    place: 'Backyard',
    blurb: 'Settle it with the neighbours. Beat all three and the whole street knows who’s boss.',
    format: 'gauntlet',
    game: { mode: 'cancellation', target: 15, pit: 'sand', time: 'sunset' },
    rivals: [
      { seed: 101, name: 'Dale Hobbs', blurb: 'Next door', rating: 8 },
      { seed: 102, name: 'Wanda Hobbs', blurb: 'Next door, and better than Dale', rating: 12 },
      { seed: 103, name: 'Buck Ogle', blurb: 'Over the back fence', rating: 17 },
    ],
    rewards: [{ kind: 'shoe', id: 'bulldog' }, { kind: 'outfit', id: 'm-longsleeve' }, { kind: 'outfit', id: 'f-sleeveless' }],
  },
  {
    id: 'park',
    name: 'City Park League',
    spoken: 'the City Park League pennant',
    venue: 'park',
    place: 'City Park',
    blurb: 'Tuesday nights under the oaks. Win three of your four league games to take the pennant.',
    format: 'league',
    winsNeeded: 3,
    game: { mode: 'cancellation', target: 21, pit: 'sand', time: 'afternoon' },
    rivals: [
      { seed: 201, name: 'Earl Gentry', blurb: 'Parks & Rec regular', rating: 19 },
      { seed: 202, name: 'Opal Truitt', blurb: 'League secretary', rating: 23 },
      { seed: 203, name: 'Clem Stroud', blurb: 'Two-time pennant winner', rating: 27 },
      { seed: 204, name: 'Hattie Lockhart', blurb: 'Defending league champ', rating: 31 },
    ],
    rewards: [{ kind: 'outfit', id: 'm-plaid' }, { kind: 'outfit', id: 'f-sport' }],
  },
  {
    id: 'lakeside',
    name: 'Lakeside Open',
    spoken: 'the Lakeside Open',
    venue: 'lakeside',
    place: 'Lakeside Pines',
    blurb: 'A weekend open in the pines by the water. Three knockout rounds — lose once and you’re out.',
    format: 'knockout',
    game: { mode: 'cancellation', target: 21, pit: 'sand', time: 'morning' },
    rivals: [
      { seed: 301, name: 'Lyle Yoder', blurb: 'Campground host', rating: 27 },
      { seed: 302, name: 'Pearl Rasmussen', blurb: 'Bait-shop champion', rating: 33 },
      { seed: 303, name: 'Boone Abernathy', blurb: 'Two-time Lakeside winner', rating: 39 },
    ],
    rewards: [{ kind: 'venue', id: 'lakeside' }, { kind: 'shoe', id: 'legend' }],
  },
  {
    id: 'fair',
    name: 'County Fair Classic',
    spoken: 'the County Fair Classic',
    venue: 'fairgrounds',
    place: 'County Fairgrounds',
    blurb: 'Blue clay pits behind the livestock barns. Beat the fair’s best three, one after another.',
    format: 'gauntlet',
    game: { mode: 'countall', target: 20, pit: 'clay', time: 'afternoon' },
    rivals: [
      { seed: 401, name: 'Merle Pickett', blurb: 'Pie-contest judge', rating: 35 },
      { seed: 402, name: 'Della Haskins', blurb: 'Blue-ribbon pitcher', rating: 41 },
      { seed: 403, name: 'Otis Fairchild', blurb: 'Fair champion six years running', rating: 47 },
    ],
    rewards: [{ kind: 'venue', id: 'fairgrounds' }, { kind: 'outfit', id: 'm-overalls' }],
  },
  {
    id: 'beach',
    name: 'Boardwalk Beach Invitational',
    spoken: 'the Boardwalk Beach Invitational',
    venue: 'beach',
    place: 'Boardwalk Beach',
    blurb: 'Invitation only: sea breeze, gulls and a boardwalk crowd. Single elimination.',
    format: 'knockout',
    game: { mode: 'cancellation', target: 21, pit: 'sand', time: 'sunset' },
    rivals: [
      { seed: 501, name: 'Ty Coker', blurb: 'Off-duty lifeguard', rating: 43 },
      { seed: 502, name: 'Coral Moreau', blurb: 'Boardwalk regular', rating: 49 },
      { seed: 503, name: 'Nash Whitlock', blurb: 'Defending Invitational champ', rating: 55 },
    ],
    rewards: [{ kind: 'venue', id: 'beach' }, { kind: 'outfit', id: 'f-shorts' }],
  },
  {
    id: 'desert',
    name: 'High Desert Shootout',
    spoken: 'the High Desert Shootout',
    venue: 'ranch',
    place: 'High Desert Ranch',
    blurb: 'Hot wind, hard light and the toughest gauntlet out west. Three pitchers stand between you and State.',
    format: 'gauntlet',
    game: { mode: 'countall', target: 20, pit: 'sand', time: 'afternoon' },
    rivals: [
      { seed: 601, name: 'Wade Dunlap', blurb: 'Ranch hand', rating: 51 },
      { seed: 602, name: 'Inez Quarles', blurb: 'Rodeo queen', rating: 57 },
      { seed: 603, name: 'Cyrus “Rattler” Vickers', blurb: 'Never lost on home dirt', rating: 63 },
    ],
    rewards: [{ kind: 'venue', id: 'ranch' }, { kind: 'outfit', id: 'm-jacket' }],
  },
  {
    id: 'state',
    name: 'State Championship',
    spoken: 'the State Championship',
    venue: 'championship',
    place: 'Championship Grounds',
    blurb: 'The state’s best under the lights. Win four knockout rounds to qualify for the World Championship.',
    format: 'knockout',
    game: { mode: 'countall', target: 20, pit: 'sand', time: 'night' },
    rivals: [
      { seed: 701, name: 'Floyd Ingram', blurb: 'Class A pitcher', rating: 58 },
      { seed: 702, name: 'Mabel Sizemore', blurb: 'Former state champion', rating: 64 },
      { seed: 703, name: 'Amos Kimbrough', blurb: 'State Hall of Famer', rating: 69 },
      { seed: 704, name: 'Velma Redd', blurb: 'Reigning state champion', rating: 74 },
    ],
    rewards: [{ kind: 'venue', id: 'championship' }, { kind: 'shoe', id: 'competition' }],
  },
  {
    id: 'world',
    name: 'World Championship',
    spoken: 'the World Championship',
    venue: 'championship',
    place: 'Championship Grounds',
    blurb: '64 pitchers from around the world: round-robin pools, then a 32-pitcher bracket. Win it all.',
    format: 'championship',
    game: { mode: 'countall', target: 20, pit: 'sand', time: 'afternoon' },
    rivals: [],
    rewards: [{ kind: 'finish', id: 'chrome' }],
  },
];

/** What a new player starts with; everything a tier rewards is earned. */
export const STARTING_UNLOCKS = {
  shoe: ['cadet'] as ModelId[],
  venue: ['backyard', 'park'] as VenueId[],
};

/** How opponents' ratings scale with the player's Difficulty: harder strokes, gentler rivals. */
export const DIFFICULTY_STRENGTH: Record<Difficulty, number> = { amateur: 1, pro: 0.85, world: 0.72 };

/** Career progress kept in the save. */
export interface Ladder {
  /** Tiers won; the one being played is TIERS[cleared] (none once the career is complete). */
  cleared: number;
  /** This attempt at the current tier: one entry per match, true for a win. */
  results: boolean[];
  /** A tier just won whose rewards are still to be shown. */
  reveal: string | null;
}

export const newLadder = (): Ladder => ({ cleared: 0, results: [], reveal: null });

/** A ladder read from storage, with anything unexpected replaced. */
export function sanitizeLadder(raw: unknown): Ladder {
  const l = (raw ?? {}) as Partial<Ladder>;
  const cleared = typeof l.cleared === 'number' && Number.isFinite(l.cleared) ? Math.max(0, Math.min(TIERS.length, Math.floor(l.cleared))) : 0;
  const results = Array.isArray(l.results) ? l.results.filter((r): r is boolean => typeof r === 'boolean') : [];
  const reveal = typeof l.reveal === 'string' && tierById(l.reveal) ? l.reveal : null;
  return { cleared, results: cleared < TIERS.length ? results : [], reveal };
}

export const tierById = (id: string): Tier | undefined => TIERS.find((t) => t.id === id);

/** The tier being played, or null when the career is complete. */
export function currentTier(l: Ladder): Tier | null {
  return TIERS[l.cleared] ?? null;
}

export const careerComplete = (l: Ladder) => l.cleared >= TIERS.length;

/** On the last rung: a World Championship entered now is the career final. */
export const atFinal = (l: Ladder) => currentTier(l)?.format === 'championship';

export interface TierStatus {
  /** `open`: matches to play; `won`: tier won; `out`: this attempt is over (league lost or knocked out). */
  state: 'open' | 'won' | 'out';
  wins: number;
  losses: number;
  /** Index of the next rival to face. */
  next: number;
}

export function tierStatus(tier: Tier, results: boolean[]): TierStatus {
  const wins = results.filter((r) => r).length;
  const losses = results.length - wins;
  const n = tier.rivals.length;
  switch (tier.format) {
    case 'gauntlet':
      return { state: wins >= n ? 'won' : 'open', wins, losses, next: Math.min(wins, n - 1) };
    case 'league': {
      const need = tier.winsNeeded ?? n;
      const state = wins >= need ? 'won' : losses > n - need ? 'out' : 'open';
      return { state, wins, losses, next: Math.min(results.length, n - 1) };
    }
    case 'knockout':
      return { state: losses > 0 ? 'out' : wins >= n ? 'won' : 'open', wins, losses, next: Math.min(results.length, n - 1) };
    case 'championship':
      return { state: 'open', wins, losses, next: 0 };
  }
}

/** The next rival as a pitcher, rated for the player's difficulty. */
export function rivalOpponent(tier: Tier, index: number, difficulty: Difficulty): Opponent {
  const r = tier.rivals[index];
  const o = namedOpponent(r.seed, r.rating * DIFFICULTY_STRENGTH[difficulty], r.name, r.blurb);
  return { ...o, id: `career-${tier.id}-${index}` };
}

export function tierMatchConfig(tier: Tier, distance: PitchDistance): MatchConfig {
  return { ...tier.game, distance, venue: venueOf(tier.venue) };
}

/** "Quarterfinal", "Match 2 of 3", "Game 3 of 4" — the match about to be played. */
export function roundLabel(tier: Tier, results: boolean[]): string {
  const st = tierStatus(tier, results);
  const n = tier.rivals.length;
  if (tier.format === 'knockout') {
    const names = ['Final', 'Semifinal', 'Quarterfinal', 'Round of 16'];
    return names[n - 1 - st.next] ?? `Round ${st.next + 1}`;
  }
  if (tier.format === 'league') return `League game ${st.next + 1} of ${n}`;
  if (tier.format === 'gauntlet') return `Match ${st.next + 1} of ${n}`;
  return 'Pool play';
}

/** How the tier is won, in a few words. */
export function formatLabel(tier: Tier): string {
  const n = tier.rivals.length;
  switch (tier.format) {
    case 'gauntlet':
      return `Gauntlet · beat all ${n}`;
    case 'league':
      return `League · win ${tier.winsNeeded ?? n} of ${n}`;
    case 'knockout':
      return `Knockout · ${n} rounds`;
    case 'championship':
      return '64-pitcher field';
  }
}

export function gameLabel(tier: Tier): string {
  return tier.game.mode === 'cancellation' ? `Cancellation to ${tier.game.target}` : `Count-all · ${tier.game.target} shoes`;
}

/** Display name and kind of a reward, or null for a venue this build doesn't have. */
export function rewardInfo(r: Reward): { kind: string; name: string } | null {
  switch (r.kind) {
    case 'shoe':
      return MODELS[r.id as ModelId] ? { kind: 'New shoes', name: MODELS[r.id as ModelId].name } : null;
    case 'venue':
      return r.id in VENUES ? { kind: 'New venue', name: VENUES[r.id as VenueId].name } : null;
    case 'outfit': {
      const o = outfitById(r.id);
      return o ? { kind: 'New outfit', name: o.name } : null;
    }
    case 'finish':
      return FINISHES[r.id as FinishId] ? { kind: 'New finish', name: FINISHES[r.id as FinishId].name } : null;
  }
}

/** The tier that awards an item, if one does. */
export function tierAwarding(kind: UnlockKind, id: string): Tier | undefined {
  return TIERS.find((t) => t.rewards.some((r) => r.kind === kind && r.id === id));
}

/** "Win Lakeside Open in Career" for a locked item. */
export function lockHint(kind: UnlockKind, id: string): string {
  const t = tierAwarding(kind, id);
  return t ? `Win ${t.name} in Career` : 'Locked';
}

/** Mark the current tier won and grant its rewards; returns the rewards that were new. */
export function completeTier(data: SaveData): Reward[] {
  const l = data.ladder;
  const tier = currentTier(l);
  if (!tier) return [];
  const fresh = tier.rewards.filter((r) => unlock(data, r.kind, r.id));
  l.cleared++;
  l.results = [];
  l.reveal = tier.id;
  return fresh;
}

/** Record a ladder match (not the World Championship). Returns the tier's status after it. */
export function recordCareerMatch(data: SaveData, won: boolean): TierStatus | null {
  const tier = currentTier(data.ladder);
  if (!tier || tier.format === 'championship') return null;
  data.ladder.results.push(won);
  const st = tierStatus(tier, data.ladder.results);
  if (st.state === 'won') completeTier(data);
  return st;
}

/** Start the current tier over after a lost league or a knockout. */
export function restartTier(l: Ladder) {
  l.results = [];
}

/** The match about to be played, as the announcer introduces it ("the Lakeside Open quarterfinal"). */
export function occasion(tier: Tier, results: boolean[]): string {
  const round = roundLabel(tier, results);
  if (tier.format === 'knockout') return `the ${tier.name} ${round.toLowerCase()}`;
  const st = tierStatus(tier, results);
  if (tier.format === 'league') return `game ${st.next + 1} of the ${tier.name}`;
  return `${tier.spoken}, match ${st.next + 1} of ${tier.rivals.length}`;
}

/** A line for the end-of-match screen about where the tier stands. */
export function careerResultLine(tier: Tier, st: TierStatus, won: boolean): string {
  if (st.state === 'won') return `${tier.name} won!`;
  if (st.state === 'out') return tier.format === 'league' ? `League record ${st.wins}–${st.losses} · pennant lost` : 'Knocked out';
  if (tier.format === 'league') return `League record ${st.wins}–${st.losses}`;
  if (tier.format === 'knockout') return `Through to the ${roundLabel(tier, Array(st.wins).fill(true))}`;
  return won ? `${st.wins} down, ${tier.rivals.length - st.wins} to go` : 'Rematch awaits';
}
