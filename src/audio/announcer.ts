import type { Match } from '../game/match';
import { SCRIPT, type CueId } from './announcerScript';
import { sfx } from './sfx';

/**
 * The match announcer. Recorded takes of the announcer script
 * (announcerScript.ts) play when they are installed in src/assets/announcer;
 * otherwise lines are spoken through the Web Speech API, delivered with
 * energy — the hype word fast and high, the rest a touch calmer. Every line
 * also shows as an on-screen caption; where speech is missing (Android
 * WebView, some Electron builds) only the captions appear.
 *
 * Lines never queue up behind play: a new line replaces the one being said
 * if it matters at least as much, and is dropped otherwise; routine chatter
 * also waits for a short quiet spell so the commentary never runs on.
 */

/** 1: chatter (a ringer); 2: notable (a double, match point); 3: headline (intro, result). */
export type Priority = 1 | 2 | 3;

/** A stretch of a spoken line and how fired up to say it (0 calm .. 1 roaring). */
export interface Part {
  t: string;
  e: number;
}

/** A line: plain text, or parts with their own energy. */
export type Line = string | Part[];

/** The speech engine, behind a small interface so tests can stand in for it. */
export interface SpeechEngine {
  speak(parts: Part[], volume: number): void;
  cancel(): void;
}

/** Plays recorded takes back to back. */
export interface ClipPlayer {
  play(urls: string[], volume: number): void;
  cancel(): void;
  /** Start fetching and decoding these takes so they play the moment they are called. */
  preload?(urls: string[]): void;
  /** How long these takes run back to back, in seconds, once they are loaded. */
  length?(urls: string[]): number | null;
}

/** Score an installed voice for announcing: clear English, ideally a natural-sounding one. */
export function voiceScore(v: { name: string; lang: string; localService?: boolean; default?: boolean }): number {
  const lang = v.lang.replace('_', '-').toLowerCase();
  if (!lang.startsWith('en')) return -1;
  // macOS novelty voices are English too, but no announcer sounds like a pipe organ.
  if (/albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|hysterical|eloquence|grandma|grandpa|rocko|shelley|flo|reed|sandy/i.test(v.name)) return 0;
  let s = 1;
  if (lang === 'en-us') s += 3;
  else if (/en-(gb|au|ca|ie|nz)/.test(lang)) s += 2;
  if (/natural|neural|premium|enhanced/i.test(v.name)) s += 4;
  else if (/google/i.test(v.name)) s += 2;
  if (/\b(guy|davis|tony|jason|andrew|brian|christopher|eric|roger|daniel|alex|aaron|arthur|tom|evan|nathan)\b/i.test(v.name)) s += 1;
  if (v.default) s += 0.5;
  return s;
}

/** Speaking rate and pitch for an energy level: excitement talks faster and higher. */
export function delivery(energy: number): { rate: number; pitch: number } {
  const e = Math.max(0, Math.min(1, energy));
  return { rate: 1.0 + 0.24 * e, pitch: 0.96 + 0.3 * e };
}

/** The browser's speech synthesis, or null where it is unavailable. Never throws. */
export function browserSpeech(): SpeechEngine | null {
  try {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return null;
    let voice: SpeechSynthesisVoice | null = null;
    const choose = () => {
      try {
        let best = -1;
        for (const v of synth.getVoices()) {
          const sc = voiceScore(v);
          if (sc > best) {
            best = sc;
            voice = v;
          }
        }
        if (best <= 0) voice = null;
      } catch {
        voice = null;
      }
    };
    choose();
    synth.addEventListener?.('voiceschanged', choose);
    return {
      speak(parts, volume) {
        try {
          synth.cancel();
          for (const p of parts) {
            const u = new SpeechSynthesisUtterance(p.t);
            if (voice) u.voice = voice;
            u.lang = voice?.lang ?? 'en-US';
            u.volume = Math.max(0, Math.min(1, volume * (0.85 + 0.15 * p.e)));
            const d = delivery(p.e);
            u.rate = d.rate;
            u.pitch = d.pitch;
            synth.speak(u);
          }
        } catch {
          /* speech failed: the caption still shows */
        }
      },
      cancel() {
        try {
          synth.cancel();
        } catch {
          /* ignore */
        }
      },
    };
  } catch {
    return null;
  }
}

/** Recorded takes installed with the game, by file name (e.g. "ringer-2"). */
const RECORDINGS = import.meta.glob('../assets/announcer/*.{mp3,m4a,wav,ogg,aac}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** Takes on hand per cue: url and caption, in take order. */
export function recordedTakes(files: Record<string, string> = RECORDINGS): Map<string, { url: string; text: string }[]> {
  const takes = new Map<string, { url: string; text: string }[]>();
  for (const [path, url] of Object.entries(files)) {
    const m = /^([a-z-]+?)-(\d+)\.[a-z0-9]+$/i.exec(path.split('/').pop() ?? '');
    if (!m) continue;
    const cue = SCRIPT[m[1] as CueId];
    const n = Number(m[2]);
    if (!cue || n < 1) continue;
    const list = takes.get(m[1]) ?? [];
    list.push({ url, text: cue.lines[n - 1] ?? cue.lines[0] });
    takes.set(m[1], list);
  }
  return takes;
}

/** Silence between takes played back to back (venue line, then the intro). */
const TAKE_GAP = 0.2;
/** A call that would start later than this after it was made is dropped: the moment has passed. */
const MAX_LATE = 1.5;

/** Plays takes through an audio element, one after another (no WebAudio). Never throws. */
export function audioClips(): ClipPlayer | null {
  if (typeof Audio === 'undefined') return null;
  let el: HTMLAudioElement | null = null;
  return {
    play(urls, volume) {
      try {
        el?.pause();
        let i = 0;
        const next = () => {
          if (i >= urls.length) return;
          el = new Audio(urls[i++]);
          el.volume = Math.max(0, Math.min(1, volume));
          el.onended = next;
          void el.play().catch(() => undefined);
        };
        next();
      } catch {
        /* ignore: the caption still shows */
      }
    },
    cancel() {
      try {
        el?.pause();
      } catch {
        /* ignore */
      }
    },
  };
}

/**
 * Plays takes through the game's audio graph: decoded once, so calls land
 * the instant a shoe does, under the game's volume (which iOS does not allow
 * an audio element), with the crowd dipped underneath. Falls back to an
 * audio element until the game's audio has started. Never throws.
 */
export function gameClips(): ClipPlayer | null {
  const fallback = audioClips();
  if (typeof fetch === 'undefined') return fallback;
  const buffers = new Map<string, AudioBuffer>();
  const loading = new Map<string, Promise<AudioBuffer | null>>();
  let sources: AudioBufferSourceNode[] = [];
  let calls = 0;
  const load = (ctx: AudioContext, url: string) => {
    let p = loading.get(url);
    if (!p) {
      p = fetch(url)
        .then((r) => r.arrayBuffer())
        .then((b) => ctx.decodeAudioData(b))
        .then((buf) => (buffers.set(url, buf), buf))
        .catch(() => (loading.delete(url), null));
      loading.set(url, p);
    }
    return p;
  };
  const player: ClipPlayer = {
    preload(urls) {
      const out = sfx.voiceOut();
      if (out) for (const u of urls) void load(out.ctx, u);
    },
    length(urls) {
      let t = -TAKE_GAP;
      for (const u of urls) {
        const b = buffers.get(u);
        if (!b) return null;
        t += b.duration + TAKE_GAP;
      }
      return t;
    },
    play(urls, volume) {
      const out = sfx.voiceOut();
      if (!out) return fallback?.play(urls, volume);
      player.cancel();
      const call = calls;
      const asked = out.ctx.currentTime;
      void Promise.all(urls.map((u) => load(out.ctx, u))).then((bufs) => {
        try {
          if (call !== calls) return;
          if (bufs.some((b) => !b)) return fallback?.play(urls, volume);
          const start = out.ctx.currentTime + 0.02;
          if (start - asked > MAX_LATE) return;
          let t = start;
          for (const b of bufs as AudioBuffer[]) {
            const src = out.ctx.createBufferSource();
            src.buffer = b;
            src.connect(out.bus);
            src.start(t);
            sources.push(src);
            t += b.duration + TAKE_GAP;
          }
          sfx.duck(start, t - TAKE_GAP - start);
        } catch {
          /* ignore: the caption still shows */
        }
      });
    },
    cancel() {
      calls++;
      for (const src of sources) {
        try {
          src.stop();
        } catch {
          /* already stopped */
        }
      }
      sources = [];
      fallback?.cancel();
    },
  };
  return player;
}

/** Roughly how long a line takes to say, in seconds. */
const speakTime = (text: string) => 0.45 + text.length * 0.062;

const textOf = (line: Line) => (typeof line === 'string' ? line : line.map((p) => p.t).join(' '));

export class Announcer {
  enabled = true;
  /** Master volume, 0..1 (0 mutes the voice; captions still show). */
  volume = 0.8;
  /** Shows a caption, or clears it with null (set by the UI). */
  onCaption: (text: string | null) => void = () => undefined;
  private busyUntil = 0;
  private quietUntil = 0;
  private speakingPriority: Priority = 1;
  private captionTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly lastTake = new Map<string, number>();

  constructor(
    private readonly speech: SpeechEngine | null = browserSpeech(),
    private readonly clock: () => number = () => performance.now() / 1000,
    private readonly takes: Map<string, { url: string; text: string }[]> = recordedTakes(),
    private readonly clips: ClipPlayer | null = gameClips(),
    private readonly rng: () => number = Math.random,
  ) {}

  /** Whether lines are heard here (otherwise captions only). */
  get voiced(): boolean {
    return !!this.speech || (this.takes.size > 0 && !!this.clips);
  }

  /** Whether recordings are installed for every one of these cues. */
  recorded(cues: string[]): boolean {
    return !!this.clips && cues.length > 0 && cues.every((c) => this.takes.has(c));
  }

  /** Get every installed take ready to play (once the game's audio has started). */
  preload() {
    if (!this.enabled) return;
    this.clips?.preload?.([...this.takes.values()].flat().map((t) => t.url));
  }

  /** A take of a cue, never the same one twice running. */
  private take(cue: string) {
    const list = this.takes.get(cue)!;
    const prev = this.lastTake.get(cue) ?? -1;
    let i = Math.floor(this.rng() * list.length);
    if (i === prev && list.length > 1) i = (i + 1) % list.length;
    this.lastTake.set(cue, i);
    return list[i];
  }

  /**
   * Say a line now if it matters at least as much as the one being said;
   * otherwise drop it. With `cues` recorded, their takes play instead of the
   * spoken line. Returns whether it was used.
   */
  say(line: Line, priority: Priority = 1, cues: string[] = []): boolean {
    if (!this.enabled || !line) return false;
    const now = this.clock();
    if (now < this.busyUntil && priority < this.speakingPriority) return false;
    if (priority === 1 && now < this.quietUntil) return false;
    const recorded = this.recorded(cues);
    const takes = recorded ? cues.map((c) => this.take(c)) : [];
    const text = recorded ? takes.map((t) => t.text).join(' ') : textOf(line);
    const dur = (recorded && this.clips!.length?.(takes.map((t) => t.url))) || speakTime(text);
    this.busyUntil = now + dur;
    this.quietUntil = now + dur + 3;
    this.speakingPriority = priority;
    if (this.volume > 0) {
      if (recorded) {
        this.speech?.cancel();
        this.clips!.play(takes.map((t) => t.url), this.volume);
      } else if (this.speech) {
        this.speech.speak(typeof line === 'string' ? [{ t: line, e: 0.6 }] : line, this.volume);
      }
    }
    this.onCaption(text);
    if (this.captionTimer) clearTimeout(this.captionTimer);
    this.captionTimer = setTimeout(() => {
      this.captionTimer = null;
      this.onCaption(null);
    }, (dur + 1.2) * 1000);
    return true;
  }

  /** Cut the current line short (leaving a match, app hidden). */
  stop() {
    this.busyUntil = 0;
    this.speech?.cancel();
    this.clips?.cancel();
    if (this.captionTimer) clearTimeout(this.captionTimer);
    this.captionTimer = null;
    this.onCaption(null);
  }
}

/** How a pitcher is named in a line: "You" or "Earl Gentry", with verbs to match. */
interface Who {
  /** Mid-sentence ("for you", "for Earl Gentry"). */
  n: string;
  /** Sentence start. */
  N: string;
  /** Pick the verb form: v('win', 'wins'). */
  v: (you: string, other: string) => string;
}

function who(name: string): Who {
  const you = name.trim().toLowerCase() === 'you';
  return { n: you ? 'you' : name, N: you ? 'You' : name, v: (a, b) => (you ? a : b) };
}

/** A venue's name as said in a sentence: "the backyard", "the Championship Grounds", "City Park". */
export function spokenVenue(name: string): string {
  if (!name.includes(' ')) return `the ${name.toLowerCase()}`;
  return /(grounds|ranch)$/i.test(name) ? `the ${name}` : name;
}

/** A shout followed by the rest of the line, a little calmer. */
const hype = (shout: string, rest = '', restEnergy = 0.65): Part[] => (rest ? [{ t: shout, e: 1 }, { t: rest, e: restEnergy }] : [{ t: shout, e: 1 }]);

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const COUNT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** Commentary for a match: decides what is worth a line and words it. */
export class Commentary {
  private lastPick = new Map<string, number>();
  private names: [string, string] = ['', ''];
  private deficit: [number, number] = [0, 0];
  private matchPoint: [boolean, boolean] = [false, false];
  private lastInningCalled = false;
  private streak = new Map<string, number>();

  constructor(
    private readonly a: Announcer,
    private readonly rng: () => number = Math.random,
  ) {}

  /** One of the variants, never the same one twice running. */
  private pick(key: string, lines: (() => Line)[]): Line {
    const prev = this.lastPick.get(key) ?? -1;
    let i = Math.floor(this.rng() * lines.length);
    if (i === prev && lines.length > 1) i = (i + 1) % lines.length;
    this.lastPick.set(key, i);
    return lines[i]();
  }

  /**
   * Welcome, the venue and who's pitching. `venueId` picks the recorded
   * venue opener; `occasion` names the event ("the Lakeside Open
   * quarterfinal"), empty for an exhibition; `goal` is "first to 21" or
   * "20 shoes each".
   */
  matchStart(names: [string, string], venueName: string, occasion: string, goal: string, venueId = '') {
    this.names = names;
    this.deficit = [0, 0];
    this.matchPoint = [false, false];
    this.lastInningCalled = false;
    this.streak.clear();
    const [p, q] = names.map(who);
    const venue = spokenVenue(venueName);
    const lines: (() => Line)[] = occasion
      ? [
          () => [{ t: `Welcome to ${venue} for ${occasion}!`, e: 0.85 }, { t: `${p.N} against ${q.n}, ${goal}. Let's go!`, e: 0.65 }],
          () => [{ t: `It's ${occasion}, folks!`, e: 0.9 }, { t: `Live from ${venue}: ${q.n} ${q.v('take', 'takes')} on ${p.n}, ${goal}. This is going to be good!`, e: 0.65 }],
        ]
      : [
          () => [{ t: `Welcome to ${venue}!`, e: 0.85 }, { t: `${p.N} against ${q.n}, ${goal}. Let's pitch some shoes!`, e: 0.65 }],
          () => [{ t: `Ladies and gentlemen, live from ${venue}!`, e: 0.9 }, { t: `It's ${p.n} versus ${q.n}, ${goal}!`, e: 0.7 }],
          () => [{ t: 'What a day for horseshoes!', e: 0.85 }, { t: `${p.N} and ${q.n} at ${venue}, ${goal}. Here we go!`, e: 0.65 }],
        ];
    const venueCue = `venue-${venueId}`;
    this.a.preload();
    // Now and then, the announcer who has had a few (and so skips the venue).
    const cues = this.a.recorded(['intro-funny']) && this.rng() > 0.85 ? ['intro-funny'] : this.a.recorded([venueCue, 'intro']) ? [venueCue, 'intro'] : ['intro'];
    this.a.say(this.pick(occasion ? 'intro-event' : 'intro', lines), 3, cues);
  }

  /** A shoe has come to rest ('none' for a shoe worth no call, which ends a ringer streak). */
  shoe(pitcher: string, kind: 'ringer' | 'double' | 'leaner' | 'knockoff' | 'ontop' | 'none') {
    const p = who(pitcher);
    // A double's first shoe was already called as a ringer; a knock-off leaves the run as it was.
    const prior = this.streak.get(pitcher) ?? 0;
    const streak = kind === 'ringer' || kind === 'ontop' || kind === 'double' ? prior + 1 : kind === 'knockoff' ? prior : 0;
    this.streak.set(pitcher, streak);
    if (kind === 'none') return;
    if (streak >= 3 && kind !== 'double') {
      this.a.say(this.pick('streak', [
        () => hype(`${cap(COUNT[Math.min(streak, 10)])} in a row!`, `${p.N} can't miss!`, 0.8),
        () => hype('Ringer after ringer!', `Somebody stop ${p.n}!`, 0.8),
        () => hype(`That's ${COUNT[Math.min(streak, 10)]} straight!`, `${p.N} ${p.v('are', 'is')} on fire!`, 0.8),
      ]), 2, ['streak']);
      return;
    }
    switch (kind) {
      case 'double':
        this.a.say(this.pick('double', [
          () => hype('Double ringer!', `Both shoes on the stake for ${p.n}!`, 0.8),
          () => hype('Oh, baby!', `Two for two! ${p.N} ${p.v('are', 'is')} on fire!`, 0.8),
          () => hype('Are you kidding me?', `A double from ${p.n}!`, 0.85),
          () => hype('Back to back!', "That's six points the hard way!", 0.75),
        ]), 2, ['double']);
        break;
      case 'ontop':
        this.a.say(this.pick('ontop', [
          () => hype('Right on top!', `${p.N} ${p.v('answer', 'answers')} right back. Those ringers cancel!`),
          () => hype('Ringer on ringer!', 'They cancel out. What a battle!'),
          () => hype("No you don't!", `${p.N} ${p.v('cover', 'covers')} it right up!`),
        ]), 2, ['ontop']);
        break;
      case 'knockoff':
        this.a.say(this.pick('knock', [
          () => hype('Oh! Knocked it clean off!', 'That ringer is gone!'),
          () => hype('Bang!', `${p.N} ${p.v('blast', 'blasts')} that shoe right off the stake!`, 0.75),
          () => hype('What a hit!', 'There goes the ringer!'),
        ]), 2, ['knockoff']);
        break;
      case 'ringer':
        this.a.say(this.pick('ringer', [
          () => hype('Ringer!', `Right around the iron for ${p.n}!`),
          () => hype('Clang!', "That's a ringer! Three big points!"),
          () => hype('Oh, beautiful!', `${p.N} ${p.v('ring', 'rings')} it!`),
          () => hype('Dead center!', `What a shoe from ${p.n}!`),
          () => hype('Money!', 'Right on the stake!'),
          () => hype('Ringer!', `${p.N} ${p.v('make', 'makes')} that look easy!`),
        ]), 1, ['ringer']);
        break;
      case 'leaner':
        if (this.rng() < 0.75)
          this.a.say(this.pick('leaner', [
            () => [{ t: 'Ooh, a leaner!', e: 0.85 }, { t: 'Resting right against the stake!', e: 0.6 }],
            () => [{ t: 'So close!', e: 0.85 }, { t: `${p.N} ${p.v('lean', 'leans')} one on the pin.`, e: 0.55 }],
            () => [{ t: 'Leaning on the iron!', e: 0.85 }, { t: "That's a point!", e: 0.6 }],
          ]), 1, ['leaner']);
        break;
    }
  }

  /** An inning has been scored: comebacks, match point and the last inning. */
  inning(m: Match) {
    if (m.over) return;
    const s = m.scores;
    const cancel = m.config.mode === 'cancellation';
    const big = cancel ? Math.max(6, Math.round(m.config.target * 0.35)) : 8;
    for (const i of [0, 1] as const) {
      const j = (1 - i) as 0 | 1;
      this.deficit[i] = Math.max(this.deficit[i], s[j] - s[i]);
      if (this.deficit[i] >= big && s[i] >= s[j]) {
        const was = this.deficit[i];
        this.deficit[i] = 0;
        const p = who(this.names[i]);
        const tied = s[i] === s[j];
        this.a.say(this.pick('comeback', [
          () => (tied ? hype(`All square at ${s[i]}!`, `${p.N} ${p.v('have', 'has')} clawed it all back!`, 0.8) : hype('What a comeback!', `${p.N} ${p.v('lead', 'leads')} ${s[i]} to ${s[j]}!`, 0.8)),
          () => hype(`${p.N} ${p.v('were', 'was')} down by ${was}`, `and it's ${s[i]} to ${s[j]} now!`, 0.85),
          () => hype(`Don't count ${p.n} out!`, `It's ${s[i]} to ${s[j]}!`, 0.8),
        ]), 2, [tied ? 'tied' : 'comeback']);
        return;
      }
    }
    if (cancel) {
      const t = m.config.target;
      const near = ([0, 1] as const).filter((i) => s[i] >= t - 3 && !this.matchPoint[i]);
      if (!near.length) return;
      for (const i of near) this.matchPoint[i] = true;
      if (s[0] >= t - 3 && s[1] >= t - 3) {
        this.a.say(hype(`${s[0]} to ${s[1]}!`, 'Both pitchers a ringer away from the win!', 0.85), 2, ['bothclose']);
        return;
      }
      const i = near[0];
      const p = who(this.names[i]);
      this.a.say(this.pick('matchpoint', [
        () => hype('Match point!', `${p.N} ${p.v('lead', 'leads')} ${s[i]} to ${s[1 - i]}!`, 0.75),
        () => hype(`${p.N} ${p.v('need', 'needs')} just ${t - s[i]} more!`, 'One good shoe could end it!', 0.8),
        () => hype(`${p.N} ${p.v('are', 'is')} knocking on the door!`, `${s[i]} to ${s[1 - i]}!`, 0.75),
      ]), 2, ['matchpoint']);
    } else if (!this.lastInningCalled && m.inning === m.regulationInnings) {
      this.lastInningCalled = true;
      if (s[0] === s[1]) {
        this.a.say(hype('Last inning!', `And it's all square at ${s[0]}!`, 0.85), 2, ['lastinning']);
        return;
      }
      const p = who(this.names[s[0] > s[1] ? 0 : 1]);
      this.a.say(hype('Final inning!', `${p.N} ${p.v('lead', 'leads')} by ${Math.abs(s[0] - s[1])}!`, 0.75), 2, ['lastinning']);
    }
  }

  /** The final word. `humanIndex` is the local player's side, or null when watching. */
  matchEnd(m: Match, humanIndex: 0 | 1 | null) {
    if (m.winner === null) return;
    const w = who(this.names[m.winner]);
    const l = who(this.names[1 - m.winner]);
    const hi = Math.max(...m.scores), lo = Math.min(...m.scores);
    const close = hi - lo <= 3;
    const lost = humanIndex !== null && m.winner !== humanIndex;
    const lines: (() => Line)[] = lost
      ? [
          () => [{ t: `${w.N} ${w.v('take', 'takes')} it, ${hi} to ${lo}.`, e: 0.55 }, { t: close ? 'So close! Shake it off and go again!' : 'Tough day at the pits. Next time!', e: 0.6 }],
          () => [{ t: `That's the match. ${w.N} ${w.v('win', 'wins')}, ${hi} to ${lo}.`, e: 0.55 }, { t: `${l.N} will be back!`, e: 0.65 }],
        ]
      : [
          () => hype("That's the ballgame!", `${w.N} ${w.v('win', 'wins')} it, ${hi} to ${lo}!`, 0.85),
          () => hype("And it's over!", `${w.N} ${w.v('take', 'takes')} it ${hi} to ${lo}${close ? ' in a thriller!' : '!'}`, 0.85),
          () => hype(close ? 'What a finish!' : 'What a performance!', `${w.N} ${w.v('beat', 'beats')} ${l.n}, ${hi} to ${lo}!`, 0.85),
        ];
    const cues = lost ? ['loss'] : close ? ['thriller', 'win'] : ['win'];
    this.a.say(this.pick(lost ? 'loss' : 'win', lines), 3, this.a.recorded(cues) ? cues : [cues[cues.length - 1]]);
  }

  /**
   * A career tier won: `won` as said in a sentence ("the Lakeside Open"),
   * `next` the tier's name now open, or null when the career is complete.
   */
  tierWon(name: string, won: string, next: string | null) {
    const p = who(name);
    if (!next) {
      this.a.say(hype('World Champion!', `${p.N} ${p.v('are', 'is')} the World Champion! What a journey from the backyard!`, 0.9), 3, ['worldchamp']);
      return;
    }
    this.a.say(this.pick('tier', [
      () => hype('Champion!', `${p.N} ${p.v('have', 'has')} won ${won}! Next stop, the ${next}!`, 0.85),
      () => hype(`${won[0].toUpperCase()}${won.slice(1)} goes to ${p.n}!`, `On to the ${next}!`, 0.85),
      () => hype(`${p.N} ${p.v('take', 'takes')} ${won}!`, `The ${next} awaits!`, 0.85),
    ]), 3, ['tierwon']);
  }

  stop() {
    this.a.stop();
  }
}

export const announcer = new Announcer();
