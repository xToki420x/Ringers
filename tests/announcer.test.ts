import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Announcer, browserSpeech, Commentary, spokenVenue, voiceScore, type SpeechEngine } from '../src/audio/announcer';
import { DEFAULT_LOADOUT } from '../src/core/equipment';
import { Match, type PlayerInfo } from '../src/game/match';

function rig(speech: SpeechEngine | null = null) {
  let t = 0;
  const captions: (string | null)[] = [];
  const a = new Announcer(speech, () => t);
  a.onCaption = (c) => captions.push(c);
  return { a, captions, advance: (s: number) => (t += s) };
}

const player = (name: string): PlayerInfo => ({ id: name, name, isHuman: name === 'You', hand: 1, grip: 'flip', loadout: DEFAULT_LOADOUT });

describe('announcer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('works without speech synthesis: captions only, never throws', () => {
    expect(browserSpeech()).toBeNull();
    const { a, captions } = rig();
    expect(a.voiced).toBe(false);
    expect(a.say('Ringer!', 1)).toBe(true);
    expect(captions).toEqual(['Ringer!']);
    vi.runAllTimers();
    expect(captions.at(-1)).toBeNull();
    expect(() => a.stop()).not.toThrow();
  });

  it('never queues: bigger lines cut in, smaller ones are dropped, chatter waits for a quiet spell', () => {
    const spoken: string[] = [];
    const { a, advance } = rig({ speak: (t) => spoken.push(t), cancel: () => {} });
    expect(a.say('Welcome to the backyard, a long introduction for the match.', 3)).toBe(true);
    expect(a.say('Ringer!', 1)).toBe(false);
    expect(a.say('Double ringer!', 2)).toBe(false);
    advance(1);
    expect(a.say('And that is the match!', 3)).toBe(true);
    advance(10);
    expect(a.say('Ringer!', 1)).toBe(true);
    advance(3);
    expect(a.say('Ringer again!', 1)).toBe(false);
    expect(a.say('Double ringer!', 2)).toBe(true);
    expect(spoken).toEqual(['Welcome to the backyard, a long introduction for the match.', 'And that is the match!', 'Ringer!', 'Double ringer!']);
  });

  it('is silent when switched off or muted (captions stay with the volume down)', () => {
    const spoken: string[] = [];
    const { a, captions } = rig({ speak: (t) => spoken.push(t), cancel: () => {} });
    a.enabled = false;
    expect(a.say('Ringer!', 3)).toBe(false);
    a.enabled = true;
    a.volume = 0;
    expect(a.say('Ringer!', 3)).toBe(true);
    expect(spoken).toEqual([]);
    expect(captions).toEqual(['Ringer!']);
  });

  it('prefers a natural English voice and skips novelty ones', () => {
    const voices = [
      { name: 'Zarvox', lang: 'en-US' },
      { name: 'Anna', lang: 'de-DE' },
      { name: 'Microsoft David', lang: 'en-US' },
      { name: 'Microsoft Guy Online (Natural)', lang: 'en-US' },
      { name: 'Daniel', lang: 'en-GB' },
    ];
    const best = [...voices].sort((x, y) => voiceScore(y) - voiceScore(x))[0];
    expect(best.name).toBe('Microsoft Guy Online (Natural)');
    expect(voiceScore(voices[0])).toBe(0);
    expect(voiceScore(voices[1])).toBeLessThan(0);
  });

  it('says venues the way people do', () => {
    expect(spokenVenue('Backyard')).toBe('the backyard');
    expect(spokenVenue('Championship Grounds')).toBe('the Championship Grounds');
    expect(spokenVenue('City Park')).toBe('City Park');
  });
});

describe('commentary', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('introduces the match, calls doubles and gets "you" right', () => {
    const { a, captions, advance } = rig();
    const c = new Commentary(a, () => 0);
    c.matchStart(['You', 'Earl Gentry'], 'City Park', 'game 1 of the City Park League', 'first to 21');
    expect(captions[0]).toBe('Welcome to City Park for game 1 of the City Park League! You against Earl Gentry, first to 21.');
    advance(20);
    c.shoe('You', 'double');
    expect(captions.at(-1)).toBe('Double ringer for you!');
    advance(20);
    c.shoe('Earl Gentry', 'double');
    // Never the same line twice running.
    expect(captions.at(-1)).toBe('Two for two! Earl Gentry rings them both!');
  });

  it('calls a comeback, then match point, then the result', () => {
    const { a, captions, advance } = rig();
    const c = new Commentary(a, () => 0);
    const m = new Match({ mode: 'cancellation', target: 21, distance: 40, pit: 'sand', time: 'afternoon' }, [player('You'), player('Wanda Hobbs')]);
    c.matchStart(['You', 'Wanda Hobbs'], 'Backyard', '', 'first to 21');
    const inning = (a0: number, a1: number) => {
      m.scores = [a0, a1];
      advance(20);
      c.inning(m);
      return captions.at(-1);
    };
    inning(0, 9);
    expect(inning(9, 9)).toBe('All square at 9! You have clawed it all back.');
    expect(inning(18, 9)).toBe('Match point for you, 18 to 9.');
    const before = captions.length;
    inning(19, 9);
    expect(captions.length).toBe(before);
    m.scores = [21, 9];
    m.over = true;
    m.winner = 0;
    advance(20);
    c.matchEnd(m, 0);
    expect(captions.at(-1)).toBe('You win it, 21 to 9!');
    advance(20);
    c.tierWon('You', 'backyard bragging rights', 'City Park League');
    expect(captions.at(-1)).toBe('You have won backyard bragging rights! Next stop: the City Park League.');
  });
});
