import { readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Announcer, browserSpeech, Commentary, delivery, recordedTakes, spokenVenue, voiceScore, type ClipPlayer, type Part, type SpeechEngine } from '../src/audio/announcer';
import { SCRIPT } from '../src/audio/announcerScript';
import { DEFAULT_LOADOUT } from '../src/core/equipment';
import { Match, type PlayerInfo } from '../src/game/match';

const said = (parts: Part[]) => parts.map((p) => p.t).join(' ');

function rig(speech: SpeechEngine | null = null, files: Record<string, string> = {}, clips: ClipPlayer | null = null) {
  let t = 0;
  const captions: (string | null)[] = [];
  const a = new Announcer(speech, () => t, recordedTakes(files), clips, () => 0);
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
    const { a, advance } = rig({ speak: (p) => spoken.push(said(p)), cancel: () => {} });
    expect(a.say('Welcome to the backyard, a long introduction for the match.', 3)).toBe(true);
    expect(a.say('Ringer!', 1)).toBe(false);
    expect(a.say('Double ringer!', 2)).toBe(false);
    advance(1);
    expect(a.say('And that is the match!', 3)).toBe(true);
    advance(10);
    expect(a.say('Ringer!', 1)).toBe(true);
    advance(2);
    expect(a.say('Ringer again!', 1)).toBe(false);
    expect(a.say('Double ringer!', 2)).toBe(true);
    expect(spoken).toEqual(['Welcome to the backyard, a long introduction for the match.', 'And that is the match!', 'Ringer!', 'Double ringer!']);
  });

  it('is silent when switched off or muted (captions stay with the volume down)', () => {
    const spoken: string[] = [];
    const { a, captions } = rig({ speak: (p) => spoken.push(said(p)), cancel: () => {} });
    a.enabled = false;
    expect(a.say('Ringer!', 3)).toBe(false);
    a.enabled = true;
    a.volume = 0;
    expect(a.say('Ringer!', 3)).toBe(true);
    expect(spoken).toEqual([]);
    expect(captions).toEqual(['Ringer!']);
  });

  it('shouts the hype word: more energy is faster and higher', () => {
    const calm = delivery(0), fired = delivery(1);
    expect(fired.rate).toBeGreaterThan(calm.rate);
    expect(fired.pitch).toBeGreaterThan(calm.pitch);
    expect(fired.rate).toBeLessThanOrEqual(1.3);
    expect(delivery(5)).toEqual(fired);
  });

  it('plays recorded takes when installed, with the script line as the caption', () => {
    const played: string[][] = [];
    const spoken: string[] = [];
    const clips: ClipPlayer = { play: (u) => played.push(u), cancel: () => {} };
    const files = { '../assets/announcer/ringer-1.mp3': 'r1.mp3', '../assets/announcer/ringer-2.m4a': 'r2.m4a', '../assets/announcer/notacue-1.mp3': 'x.mp3', '../assets/announcer/README.md': 'readme' };
    const { a, captions, advance } = rig({ speak: (p) => spoken.push(said(p)), cancel: () => {} }, files, clips);
    expect(a.recorded(['ringer'])).toBe(true);
    expect(a.recorded(['double'])).toBe(false);
    a.say('Ringer! Right around the iron for you!', 1, ['ringer']);
    expect(played).toEqual([['r1.mp3']]);
    expect(captions[0]).toBe(SCRIPT.ringer.lines[0]);
    advance(20);
    // Never the same take twice running.
    a.say('Ringer!', 1, ['ringer']);
    expect(played[1]).toEqual(['r2.m4a']);
    expect(captions.at(-1)).toBe(SCRIPT.ringer.lines[1]);
    advance(20);
    // Without a recording for the cue, the device voice speaks the line.
    a.say('Double ringer!', 2, ['double']);
    expect(spoken).toEqual(['Double ringer!']);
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

  it('installs every recording as a take of a script line', () => {
    const files = readdirSync('src/assets/announcer').filter((f) => /\.(mp3|m4a|wav|ogg|aac)$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const m = /^([a-z-]+?)-(\d+)\.\w+$/.exec(f);
      expect(m, f).not.toBeNull();
      const cue = SCRIPT[m![1] as keyof typeof SCRIPT];
      expect(cue, f).toBeDefined();
      expect(Number(m![2]), f).toBeLessThanOrEqual(cue.lines.length);
    }
    // Installed with the game: every cue the commentary uses for its biggest moments.
    const takes = recordedTakes(Object.fromEntries(files.map((f) => [`x/${f}`, f])));
    for (const cue of ['intro', 'ringer', 'double', 'win', 'loss', 'tierwon', 'worldchamp']) expect(takes.has(cue), cue).toBe(true);
  });

  it('has a script with notes and lines for every cue', () => {
    for (const [id, cue] of Object.entries(SCRIPT)) {
      expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(cue.note.length).toBeGreaterThan(0);
      expect(cue.lines.length).toBeGreaterThan(0);
    }
  });
});

describe('commentary', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('introduces the match, calls doubles and gets "you" right', () => {
    const { a, captions, advance } = rig();
    const c = new Commentary(a, () => 0);
    c.matchStart(['You', 'Earl Gentry'], 'City Park', 'game 1 of the City Park League', 'first to 21', 'park');
    expect(captions[0]).toBe("Welcome to City Park for game 1 of the City Park League! You against Earl Gentry, first to 21. Let's go!");
    advance(20);
    c.shoe('You', 'double');
    expect(captions.at(-1)).toBe('Double ringer! Both shoes on the stake for you!');
    advance(20);
    c.shoe('Earl Gentry', 'double');
    // Never the same line twice running.
    expect(captions.at(-1)).toBe('Oh, baby! Two for two! Earl Gentry is on fire!');
  });

  it('calls a hot streak, and a miss ends it', () => {
    const { a, captions, advance } = rig();
    const c = new Commentary(a, () => 0);
    c.matchStart(['You', 'Earl Gentry'], 'Backyard', '', 'first to 21', 'backyard');
    for (let i = 0; i < 3; i++) {
      advance(20);
      c.shoe('You', 'ringer');
    }
    expect(captions.at(-1)).toBe("Three in a row! You can't miss!");
    advance(20);
    c.shoe('You', 'none');
    advance(20);
    c.shoe('You', 'ringer');
    expect(captions.at(-1)).not.toMatch(/in a row|straight|after ringer/);
  });

  it('plays the recorded venue opener with the intro when both are installed', () => {
    const played: string[][] = [];
    const clips: ClipPlayer = { play: (u) => played.push(u), cancel: () => {} };
    const { a, captions } = rig(null, { 'a/venue-beach-1.mp3': 'beach.mp3', 'a/intro-1.mp3': 'intro.mp3' }, clips);
    new Commentary(a, () => 0).matchStart(['You', 'Earl Gentry'], 'Boardwalk', '', 'first to 21', 'beach');
    expect(played).toEqual([['beach.mp3', 'intro.mp3']]);
    expect(captions[0]).toBe(`${SCRIPT['venue-beach'].lines[0]} ${SCRIPT.intro.lines[0]}`);
  });

  it('now and then opens with the joke intro, on its own', () => {
    const played: string[][] = [];
    const clips: ClipPlayer = { play: (u) => played.push(u), cancel: () => {} };
    let r = 0;
    const a = new Announcer(null, () => 0, recordedTakes({ 'a/venue-beach-1.mp3': 'beach.mp3', 'a/intro-1.mp3': 'intro.mp3', 'a/intro-funny-1.mp3': 'funny.mp3' }), clips, () => 0);
    new Commentary(a, () => r).matchStart(['You', 'Earl Gentry'], 'Boardwalk', '', 'first to 21', 'beach');
    a.stop();
    r = 0.9;
    new Commentary(a, () => r).matchStart(['You', 'Earl Gentry'], 'Boardwalk', '', 'first to 21', 'beach');
    expect(played).toEqual([['beach.mp3', 'intro.mp3'], ['funny.mp3']]);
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
    expect(inning(9, 9)).toBe('All square at 9! You have clawed it all back!');
    expect(inning(18, 9)).toBe('Match point! You lead 18 to 9!');
    const before = captions.length;
    inning(19, 9);
    expect(captions.length).toBe(before);
    m.scores = [21, 9];
    m.over = true;
    m.winner = 0;
    advance(20);
    c.matchEnd(m, 0);
    expect(captions.at(-1)).toBe("That's the ballgame! You win it, 21 to 9!");
    advance(20);
    c.tierWon('You', 'backyard bragging rights', 'City Park League');
    expect(captions.at(-1)).toBe('Champion! You have won backyard bragging rights! Next stop, the City Park League!');
  });
});
