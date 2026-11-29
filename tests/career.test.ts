import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FINISHES, MODELS } from '../src/core/equipment';
import {
  atFinal, careerComplete, careerResultLine, completeTier, currentTier, lockHint, newLadder, recordCareerMatch, restartTier,
  rewardInfo, rivalOpponent, roundLabel, sanitizeLadder, STARTING_UNLOCKS, tierStatus, TIERS,
} from '../src/game/career';
import { OUTFITS } from '../src/game/cosmetics';
import type { SaveData } from '../src/game/save';
import { isUnlocked, playableVenue } from '../src/game/unlocks';

/** save.ts reads the browser (window, localStorage); stand in for both. */
async function saveModule(stored: unknown = null) {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('localStorage', { getItem: () => (stored === null ? null : JSON.stringify(stored)), setItem: () => {}, removeItem: () => {} });
  vi.resetModules();
  return import('../src/game/save');
}

const fresh = async (): Promise<SaveData> => (await saveModule()).defaults();

afterEach(() => vi.unstubAllGlobals());

describe('career ladder', () => {
  it('climbs from the backyard to the World Championship with rivals getting better', () => {
    expect(TIERS[0].venue).toBe('backyard');
    expect(TIERS[1].venue).toBe('park');
    expect(TIERS[TIERS.length - 1].format).toBe('championship');
    const mean = (t: (typeof TIERS)[number]) => t.rivals.reduce((a, r) => a + r.rating, 0) / t.rivals.length;
    const ladder = TIERS.filter((t) => t.rivals.length);
    for (let i = 1; i < ladder.length; i++) expect(mean(ladder[i])).toBeGreaterThan(mean(ladder[i - 1]));
    for (const t of ladder) for (let i = 1; i < t.rivals.length; i++) expect(t.rivals[i].rating).toBeGreaterThan(t.rivals[i - 1].rating);
  });

  it('awards real items, every career outfit and every shoe a new player lacks', () => {
    const rewards = TIERS.flatMap((t) => t.rewards);
    for (const r of rewards) {
      if (r.kind === 'shoe') expect(MODELS).toHaveProperty(r.id);
      if (r.kind === 'finish') expect(FINISHES).toHaveProperty(r.id);
      if (r.kind === 'outfit') expect(OUTFITS.find((o) => o.id === r.id)?.unlock).toBe('career');
    }
    for (const o of OUTFITS.filter((x) => x.unlock === 'career')) expect(rewards.some((r) => r.kind === 'outfit' && r.id === o.id)).toBe(true);
    for (const m of Object.keys(MODELS)) expect(STARTING_UNLOCKS.shoe.includes(m as never) || rewards.some((r) => r.kind === 'shoe' && r.id === m)).toBe(true);
    // Every tier gives something.
    for (const t of TIERS) expect(t.rewards.length).toBeGreaterThan(0);
  });

  it('names rewards, hiding venues this build does not have', () => {
    expect(rewardInfo({ kind: 'shoe', id: 'bulldog' })).toEqual({ kind: 'New shoes', name: 'Bulldog' });
    expect(rewardInfo({ kind: 'outfit', id: 'm-plaid' })?.name).toBe('Plaid shirt & jeans');
    expect(rewardInfo({ kind: 'venue', id: 'lakeside' })?.name).toBe('Lakeside Pines');
    expect(rewardInfo({ kind: 'venue', id: 'volcano' })).toBeNull();
    expect(lockHint('venue', 'lakeside')).toBe('Win Lakeside Open in Career');
    expect(lockHint('shoe', 'competition')).toBe('Win State Championship in Career');
  });

  it('gauntlet: a loss is a rematch, beating everyone wins the tier and its rewards', async () => {
    const d = await fresh();
    const tier = currentTier(d.ladder)!;
    expect(tier.format).toBe('gauntlet');
    expect(isUnlocked(d, 'shoe', 'bulldog')).toBe(false);
    expect(recordCareerMatch(d, true)?.next).toBe(1);
    const st = recordCareerMatch(d, false)!;
    expect(st.state).toBe('open');
    expect(st.next).toBe(1);
    expect(careerResultLine(tier, st, false)).toBe('Rematch awaits');
    recordCareerMatch(d, true);
    const won = recordCareerMatch(d, true)!;
    expect(won.state).toBe('won');
    expect(careerResultLine(tier, won, true)).toBe('Backyard Bragging Rights won!');
    expect(d.ladder).toEqual({ cleared: 1, results: [], reveal: 'backyard' });
    expect(isUnlocked(d, 'shoe', 'bulldog')).toBe(true);
    expect(isUnlocked(d, 'outfit', 'm-longsleeve')).toBe(true);
    expect(currentTier(d.ladder)?.id).toBe('park');
  });

  it('league: win three of four, or the season is lost and starts over', () => {
    const park = TIERS[1];
    expect(tierStatus(park, [true, false, true]).state).toBe('open');
    expect(tierStatus(park, [true, false, true, true]).state).toBe('won');
    expect(tierStatus(park, [true, true, true]).state).toBe('won');
    expect(tierStatus(park, [false, true, false]).state).toBe('out');
    expect(roundLabel(park, [true])).toBe('League game 2 of 4');
    const l = { ...newLadder(), cleared: 1, results: [false, false] };
    restartTier(l);
    expect(tierStatus(park, l.results)).toMatchObject({ state: 'open', next: 0 });
  });

  it('knockout: one loss and you are out; rounds are named from the final back', () => {
    const lake = TIERS[2];
    expect(roundLabel(lake, [])).toBe('Quarterfinal');
    expect(roundLabel(lake, [true, true])).toBe('Final');
    expect(tierStatus(lake, [true, false]).state).toBe('out');
    expect(careerResultLine(lake, tierStatus(lake, [true]), true)).toBe('Through to the Semifinal');
    const state = TIERS.find((t) => t.id === 'state')!;
    expect(roundLabel(state, [])).toBe('Round of 16');
  });

  it('rates rivals for the difficulty: harder strokes, gentler rivals', () => {
    const t = TIERS[3];
    const am = rivalOpponent(t, 2, 'amateur'), pro = rivalOpponent(t, 2, 'pro'), world = rivalOpponent(t, 2, 'world');
    expect(am.rating).toBe(t.rivals[2].rating);
    expect(pro.rating).toBeLessThan(am.rating);
    expect(world.rating).toBeLessThan(pro.rating);
    expect(am.name).toBe(t.rivals[2].name);
    expect(am.loadout).toEqual(world.loadout);
  });

  it('ends at the World Championship, then the career is complete', async () => {
    const d = await fresh();
    for (let i = 0; i < TIERS.length - 1; i++) completeTier(d);
    expect(atFinal(d.ladder)).toBe(true);
    expect(recordCareerMatch(d, true)).toBeNull();
    expect(isUnlocked(d, 'venue', 'championship')).toBe(true);
    expect(isUnlocked(d, 'finish', 'chrome')).toBe(false);
    completeTier(d);
    expect(careerComplete(d.ladder)).toBe(true);
    expect(currentTier(d.ladder)).toBeNull();
    expect(d.ladder.reveal).toBe('world');
    expect(isUnlocked(d, 'finish', 'chrome')).toBe(true);
    expect(completeTier(d)).toEqual([]);
  });

  it('repairs a damaged ladder', () => {
    expect(sanitizeLadder(undefined)).toEqual(newLadder());
    expect(sanitizeLadder({ cleared: 99, results: [true], reveal: 'x' })).toEqual({ cleared: TIERS.length, results: [], reveal: null });
    expect(sanitizeLadder({ cleared: 2.7, results: [true, 'no', false], reveal: 'park' })).toEqual({ cleared: 2, results: [true, false], reveal: 'park' });
  });
});

describe('save migration for the career', () => {
  it('starts a new player with the backyard, the park and Cadet shoes', async () => {
    const d = await fresh();
    expect(d.version).toBe(2);
    expect(d.loadout.model).toBe('cadet');
    expect(d.unlocked.shoe).toEqual(['cadet']);
    expect(d.unlocked.venue).toEqual(['backyard', 'park']);
    expect(d.unlocked.finish).not.toContain('chrome');
    expect(d.unlocked.outfit).toEqual(OUTFITS.filter((o) => o.unlock === 'free').map((o) => o.id));
    expect(d.quick.venue).toBe('backyard');
    expect(d.settings.announcer).toBe(true);
    expect(d.ladder).toEqual(newLadder());
  });

  it('keeps an old player’s shoes, finish and venue while locking the rest', async () => {
    const { load } = await saveModule({
      version: 1,
      name: 'Ace',
      loadout: { model: 'legend', weight: '2-10', finish: 'chrome', color: [10, 0.5, 0.5] },
      quick: { venue: 'lakeside' },
      // Saves from the groundwork build listed everything as unlocked.
      unlocked: { shoe: ['bulldog', 'legend', 'cadet', 'competition'], venue: ['championship', 'backyard', 'park', 'lakeside'], outfit: ['m-tee', 'f-tank'] },
      settings: { volume: 0.4 },
    });
    const d = load();
    expect(d.version).toBe(2);
    expect(d.name).toBe('Ace');
    expect(d.loadout.model).toBe('legend');
    expect(d.loadout.finish).toBe('chrome');
    expect(d.unlocked.shoe.sort()).toEqual(['cadet', 'legend']);
    expect(d.unlocked.finish).toContain('chrome');
    expect(d.unlocked.venue.sort()).toEqual(['backyard', 'lakeside', 'park']);
    expect(d.quick.venue).toBe('lakeside');
    expect(d.settings.volume).toBe(0.4);
    expect(d.settings.announcer).toBe(true);
    expect(d.ladder).toEqual(newLadder());
  });

  it('old saves from before venues keep the championship grounds', async () => {
    const d = (await saveModule({ version: 1, seenTutorial: true, settings: { quality: 'low' } })).load();
    expect(d.unlocked.venue).toContain('championship');
    expect(d.quick.venue).toBe('championship');
    expect(d.loadout.model).toBe('cadet');
  });

  it('keeps a version 2 player’s progress and earned items', async () => {
    const base = await fresh();
    completeTier(base);
    completeTier(base);
    completeTier(base);
    base.ladder.results = [true];
    base.settings.announcer = false;
    const d = (await saveModule(JSON.parse(JSON.stringify(base)))).load();
    expect(d.ladder).toEqual({ cleared: 3, results: [true], reveal: 'lakeside' });
    expect(isUnlocked(d, 'venue', 'lakeside')).toBe(true);
    expect(isUnlocked(d, 'shoe', 'legend')).toBe(true);
    expect(isUnlocked(d, 'shoe', 'competition')).toBe(false);
    expect(d.settings.announcer).toBe(false);
  });

  it('moves a version 2 save off a venue it has not won', async () => {
    const base = await fresh();
    base.quick.venue = 'championship';
    const d = (await saveModule(JSON.parse(JSON.stringify(base)))).load();
    expect(d.quick.venue).toBe('backyard');
    expect(playableVenue(d, 'lakeside')).toBe('backyard');
    expect(playableVenue(d, 'park')).toBe('park');
  });
});

describe('unlock guards', () => {
  let d: SaveData;
  beforeEach(async () => {
    d = await fresh();
  });

  it('offers only venues this build has', () => {
    d.unlocked.venue.push('fairgrounds-of-the-future');
    expect(playableVenue(d, 'fairgrounds-of-the-future')).toBe('backyard');
  });
});
