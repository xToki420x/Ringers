import { OUTFITS } from '../game/cosmetics';
import { mulberry32 } from '../physics/errorModel';
import type { Build, SkinTexture } from './characterModels';
import type { PitcherLook, Trim } from './pitcher';

/**
 * The game's two signature pitchers, the wardrobe and looks a pitcher can
 * wear, and how the two pitchers of a game are dressed. You play as Cody or
 * Sarah (customisable in the locker room); computer opponents get a look of
 * their own, generated from their name so they always look the same.
 */

export type CharacterId = 'cody' | 'sarah';

export interface Character {
  name: string;
  nickname: string;
  blurb: string;
  look: PitcherLook;
}

export type SkinTone = 'fair' | 'light' | 'tan' | 'olive' | 'brown' | 'dark';

/** Skin tones: a skin texture and a tint over it. */
export const SKIN_TONES: Record<SkinTone, { name: string; texture: SkinTexture; tint: [number, number, number]; swatch: string }> = {
  fair: { name: 'Fair', texture: 'light', tint: [1.06, 1.04, 1.03], swatch: '#f1cfb6' },
  light: { name: 'Light', texture: 'light', tint: [1, 1, 1], swatch: '#e2b392' },
  tan: { name: 'Tan', texture: 'light', tint: [0.93, 0.82, 0.7], swatch: '#c4936b' },
  olive: { name: 'Olive', texture: 'olive', tint: [1, 1, 1], swatch: '#c99c74' },
  brown: { name: 'Brown', texture: 'dark', tint: [1.35, 1.25, 1.15], swatch: '#8d5a3c' },
  dark: { name: 'Dark', texture: 'dark', tint: [1, 1, 1], swatch: '#5c3a26' },
};
export const SKIN_TONE_IDS = Object.keys(SKIN_TONES) as SkinTone[];

/** Hair styles per build (mesh variants in the models). */
export const HAIR_STYLES: Record<Build, { id: string; name: string }[]> = {
  male: [
    { id: 'crop', name: 'Crop' },
    { id: 'short', name: 'Short' },
    { id: 'classic', name: 'Classic' },
    { id: 'swept', name: 'Swept' },
  ],
  female: [
    { id: 'braid', name: 'Braid' },
    { id: 'ponytail', name: 'Ponytail' },
    { id: 'bob', name: 'Bob' },
    { id: 'long', name: 'Long' },
    { id: 'pixie', name: 'Pixie' },
  ],
};

export const HAIR_COLORS: { name: string; color: string }[] = [
  { name: 'Black', color: '#1c1613' },
  { name: 'Dark brown', color: '#3a2618' },
  { name: 'Brown', color: '#6b4428' },
  { name: 'Auburn', color: '#7c3a22' },
  { name: 'Blonde', color: '#c9a46b' },
  { name: 'Grey', color: '#9b958d' },
];

/** Garment colours offered in the locker room (and used for opponents). */
export const GARMENT_COLORS = [
  '#1b365d', '#8b1e3f', '#202020', '#f2f0ea', '#c2a57a', '#3a5a40', '#7c2128', '#1f5f8b',
  '#5a5d63', '#d9a441', '#6b4f3a', '#2e2d4d', '#b5482e', '#8fa7b8', '#3b3f46', '#e3d9c6',
];

export const CHARACTERS: Record<CharacterId, Character> = {
  cody: {
    name: 'Cody Walker',
    nickname: 'Deadeye',
    blurb: 'Tournament pitcher, 6′1″. Calm, friendly, fiercely competitive.',
    look: {
      id: 'cody', build: 'male', skin: 'light', hair: 'crop', hairColor: '#3a2618', outfit: 'm-tee',
      shirt: '#1b365d', pants: '#c2a57a', shoes: '#5a5d63', cap: '#16273f', trims: ['scorecard', 'wristband', 'patch'],
    },
  },
  sarah: {
    name: 'Sarah Martinez',
    nickname: 'Ringer Queen',
    blurb: 'Regional champion, 5′8″. Confident, encouraging, a fierce competitor.',
    look: {
      id: 'sarah', build: 'female', skin: 'tan', hair: 'braid', hairColor: '#221610', outfit: 'f-tank',
      shirt: '#8b1e3f', pants: '#202020', shoes: '#34353a', cap: null, trims: ['pencil', 'watch', 'beltbag'],
    },
  },
};

export const characterIds = Object.keys(CHARACTERS) as CharacterId[];

export const sanitizeCharacter = (v: unknown): CharacterId => (characterIds.includes(v as CharacterId) ? (v as CharacterId) : 'cody');

const COLOR = /^#[0-9a-f]{6}$/i;

/** A saved or received look made safe to wear: anything unknown falls back to `base`. */
export function sanitizeLook(v: unknown, base: PitcherLook): PitcherLook {
  if (!v || typeof v !== 'object') return base;
  const l = v as Partial<PitcherLook>;
  const build = base.build;
  const color = (c: unknown, d: string) => (typeof c === 'string' && COLOR.test(c) ? c : d);
  const outfit = OUTFITS.find((o) => o.id === l.outfit && o.build === build);
  return {
    ...base,
    skin: l.skin && l.skin in SKIN_TONES ? l.skin : base.skin,
    hair: HAIR_STYLES[build].some((h) => h.id === l.hair) ? l.hair! : base.hair,
    hairColor: color(l.hairColor, base.hairColor),
    outfit: outfit ? outfit.id : base.outfit,
    shirt: color(l.shirt, base.shirt),
    pants: color(l.pants, base.pants),
    shoes: color(l.shoes, base.shoes),
    cap: l.cap === null ? null : l.cap === undefined ? base.cap : color(l.cap, base.cap ?? '#1b365d'),
  };
}

/** The signature look of a build, the base any look of that build is checked against. */
export const baseLook = (build: Build) => (build === 'female' ? CHARACTERS.sarah.look : CHARACTERS.cody.look);

/** The player's look for a character: their saved customisation, wearing only outfits they own. */
export function playerLook(character: CharacterId, saved: unknown, owns: (outfit: string) => boolean): PitcherLook {
  const base = CHARACTERS[character].look;
  const look = sanitizeLook(saved, base);
  return { ...look, id: `${character}-${lookKey(look)}`, outfit: owns(look.outfit) ? look.outfit : base.outfit };
}

/** A short key that changes whenever any part of a look changes (pitchers are cached per look id). */
function lookKey(l: PitcherLook): string {
  let h = 2166136261;
  for (const c of JSON.stringify([l.skin, l.hair, l.hairColor, l.outfit, l.shirt, l.pants, l.shoes, l.cap])) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}

/** A computer opponent's look, the same every time for the same name. */
export function opponentLook(name: string, build: Build): PitcherLook {
  let h = 2166136261;
  for (const c of name) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const r = mulberry32(h >>> 0);
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const outfits = OUTFITS.filter((o) => o.build === build);
  const shirt = pick(GARMENT_COLORS);
  let pants = pick(['#202020', '#3b3f46', '#2a3442', '#c2a57a', '#6b4f3a', '#1b365d']);
  if (pants === shirt) pants = '#3b3f46';
  const trims: Trim[] = build === 'male' ? (['wristband', 'scorecard'] as Trim[]).filter(() => r() < 0.5) : (['watch', 'beltbag'] as Trim[]).filter(() => r() < 0.5);
  return {
    id: `opp-${(h >>> 0).toString(36)}`,
    build,
    skin: pick(SKIN_TONE_IDS),
    hair: pick(HAIR_STYLES[build]).id,
    hairColor: pick(HAIR_COLORS).color,
    outfit: pick(outfits).id,
    shirt,
    pants,
    shoes: pick(['#2b2c30', '#5a5d63', '#e8e6e0', '#6b4f3a']),
    cap: r() < (build === 'male' ? 0.45 : 0.15) ? pick(GARMENT_COLORS) : null,
    trims,
  };
}

/** One pitcher of a game: a person brings their look; a computer pitcher its name and build. */
export interface CastMember {
  look?: PitcherLook;
  name: string;
  build: Build;
}

/** Looks for the two pitchers of a game; two people in the same look get told apart. */
export function castLooks(players: [CastMember, CastMember]): [PitcherLook, PitcherLook] {
  const look = (p: CastMember) => p.look ?? opponentLook(p.name, p.build);
  const a = look(players[0]);
  let b = look(players[1]);
  if (b.id === a.id) b = { ...opponentLook(players[1].name + '#2', b.build), id: `${b.id}-2` };
  return [a, b];
}
