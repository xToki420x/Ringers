import type { Match } from '../game/match';

/**
 * The match announcer: short spoken lines through the Web Speech API, each
 * also shown as an on-screen caption. Where speech is missing or broken
 * (Android WebView, some Electron builds) only the captions appear.
 *
 * Lines never queue up behind play: a new line replaces the one being said
 * if it matters at least as much, and is dropped otherwise; routine chatter
 * also waits for a quiet spell so the commentary never runs on.
 */

/** 1: chatter (a ringer); 2: notable (a double, match point); 3: headline (intro, result). */
export type Priority = 1 | 2 | 3;

/** The speech engine, behind a small interface so tests can stand in for it. */
export interface SpeechEngine {
  speak(text: string, volume: number): void;
  cancel(): void;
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

/** The browser's speech synthesis, or null where it is unavailable. Never throws. */
export function browserSpeech(): SpeechEngine | null {
  try {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return null;
    let voice: SpeechSynthesisVoice | null = null;
    const choose = () => {
      try {
        const voices = synth.getVoices();
        let best = -1;
        for (const v of voices) {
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
      speak(text, volume) {
        try {
          synth.cancel();
          const u = new SpeechSynthesisUtterance(text);
          if (voice) u.voice = voice;
          u.lang = voice?.lang ?? 'en-US';
          u.volume = Math.max(0, Math.min(1, volume));
          u.rate = 1.06;
          u.pitch = 0.95;
          synth.speak(u);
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

/** Roughly how long a line takes to say, in seconds. */
const speakTime = (text: string) => 0.5 + text.length * 0.068;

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

  constructor(
    private readonly speech: SpeechEngine | null = browserSpeech(),
    private readonly clock: () => number = () => performance.now() / 1000,
  ) {}

  /** Whether lines are spoken aloud here (otherwise captions only). */
  get voiced(): boolean {
    return !!this.speech;
  }

  /** Say a line now if it matters at least as much as the one being said; otherwise drop it. Returns whether it was used. */
  say(text: string, priority: Priority = 1): boolean {
    if (!this.enabled || !text) return false;
    const now = this.clock();
    if (now < this.busyUntil && priority < this.speakingPriority) return false;
    if (priority === 1 && now < this.quietUntil) return false;
    const dur = speakTime(text);
    this.busyUntil = now + dur;
    this.quietUntil = now + dur + 5;
    this.speakingPriority = priority;
    if (this.speech && this.volume > 0) this.speech.speak(text, this.volume);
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

/** Commentary for a match: decides what is worth a line and words it. */
export class Commentary {
  private lastPick = new Map<string, number>();
  private names: [string, string] = ['', ''];
  private deficit: [number, number] = [0, 0];
  private matchPoint: [boolean, boolean] = [false, false];
  private lastInningCalled = false;

  constructor(
    private readonly a: Announcer,
    private readonly rng: () => number = Math.random,
  ) {}

  /** One of the variants, never the same one twice running. */
  private pick(key: string, lines: (() => string)[]): string {
    const prev = this.lastPick.get(key) ?? -1;
    let i = Math.floor(this.rng() * lines.length);
    if (i === prev && lines.length > 1) i = (i + 1) % lines.length;
    this.lastPick.set(key, i);
    return lines[i]();
  }

  /**
   * Welcome, the venue and who's pitching. `occasion` names the event
   * ("the Lakeside Open quarterfinal"), empty for an exhibition; `goal` is
   * "first to 21" or "20 shoes each".
   */
  matchStart(names: [string, string], venueName: string, occasion: string, goal: string) {
    this.names = names;
    this.deficit = [0, 0];
    this.matchPoint = [false, false];
    this.lastInningCalled = false;
    const [p, q] = names.map(who);
    const venue = spokenVenue(venueName);
    const lines = occasion
      ? [
          () => `Welcome to ${venue} for ${occasion}! ${p.N} against ${q.n}, ${goal}.`,
          () => `It’s ${occasion}, live from ${venue}. ${q.N} ${q.v('take', 'takes')} on ${p.n}, ${goal}.`,
        ]
      : [
          () => `Welcome to ${venue}! ${p.N} against ${q.n}, ${goal}.`,
          () => `Live from ${venue}: it’s ${p.n} and ${q.n}, ${goal}.`,
          () => `A fine day for horseshoes at ${venue}. ${p.N} versus ${q.n}, ${goal}.`,
        ];
    this.a.say(this.pick(occasion ? 'intro-event' : 'intro', lines), 3);
  }

  /** A shoe has come to rest. */
  shoe(pitcher: string, kind: 'ringer' | 'double' | 'leaner' | 'knockoff' | 'ontop') {
    const p = who(pitcher);
    switch (kind) {
      case 'double':
        this.a.say(this.pick('double', [
          () => `Double ringer for ${p.n}!`,
          () => `Two for two! ${p.N} ${p.v('ring', 'rings')} them both!`,
          () => `Both shoes on the stake — what a pair from ${p.n}!`,
          () => `A double! ${p.N} ${p.v('are', 'is')} on fire.`,
        ]), 2);
        break;
      case 'ontop':
        this.a.say(this.pick('ontop', [
          () => `Right on top! ${p.N} ${p.v('cancel', 'cancels')} the ringer.`,
          () => `Ringer on top of a ringer — they cancel!`,
          () => `${p.N} ${p.v('answer', 'answers')} right back. Ringers cancel.`,
        ]), 2);
        break;
      case 'knockoff':
        this.a.say(this.pick('knock', [
          () => `Knocked it clean off!`,
          () => `Oh, that ringer’s gone — ${p.n} knocked it right off the stake!`,
          () => `There goes the ringer! Big shoe from ${p.n}.`,
        ]), 2);
        break;
      case 'ringer':
        if (this.rng() < 0.65)
          this.a.say(this.pick('ringer', [
            () => `Ringer for ${p.n}!`,
            () => `${p.N} ${p.v('ring', 'rings')} the stake.`,
            () => `Right around the pin.`,
            () => `Clang! That’s a ringer.`,
            () => `Dead on target from ${p.n}.`,
            () => `Pretty shoe. Three points.`,
          ]), 1);
        break;
      case 'leaner':
        if (this.rng() < 0.7)
          this.a.say(this.pick('leaner', [
            () => `A leaner! Resting right against the stake.`,
            () => `${p.N} with a leaner — so close.`,
            () => `Ooh, leaning on the pin. That’s a point.`,
          ]), 1);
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
        this.a.say(this.pick('comeback', [
          () => (s[i] === s[j] ? `All square at ${s[i]}! ${p.N} ${p.v('have', 'has')} clawed it all back.` : `What a comeback! ${p.N} ${p.v('lead', 'leads')} ${s[i]} to ${s[j]}.`),
          () => `${p.N} ${p.v('were', 'was')} down by ${was} — and it’s ${s[i]}–${s[j]} now!`,
          () => `Don’t count ${p.n} out! It’s ${s[i]}–${s[j]}.`,
        ]), 2);
        return;
      }
    }
    if (cancel) {
      const t = m.config.target;
      const near = ([0, 1] as const).filter((i) => s[i] >= t - 3 && !this.matchPoint[i]);
      if (!near.length) return;
      for (const i of near) this.matchPoint[i] = true;
      if (s[0] >= t - 3 && s[1] >= t - 3) {
        this.a.say(`${s[0]} to ${s[1]} — both pitchers a ringer away from the win!`, 2);
        return;
      }
      const i = near[0];
      const p = who(this.names[i]);
      this.a.say(this.pick('matchpoint', [
        () => `Match point for ${p.n}, ${s[i]} to ${s[1 - i]}.`,
        () => `${p.N} ${p.v('need', 'needs')} just ${t - s[i]} more. One ringer could do it.`,
        () => `${p.N} ${p.v('are', 'is')} knocking on the door at ${s[i]}.`,
      ]), 2);
    } else if (!this.lastInningCalled && m.inning === m.regulationInnings) {
      this.lastInningCalled = true;
      if (s[0] === s[1]) {
        this.a.say(`Last inning, and it’s all square at ${s[0]}!`, 2);
        return;
      }
      const p = who(this.names[s[0] > s[1] ? 0 : 1]);
      this.a.say(`Final inning. ${p.N} ${p.v('lead', 'leads')} by ${Math.abs(s[0] - s[1])}.`, 2);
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
    const lines = lost
      ? [
          () => `${w.N} ${w.v('take', 'takes')} it, ${hi} to ${lo}. ${close ? 'So close.' : 'Tough day at the pits.'}`,
          () => `And that’s the match. ${w.N} ${w.v('win', 'wins')} ${hi}–${lo}. ${l.N} will be back.`,
          () => `${w.N} ${w.v('close', 'closes')} it out, ${hi} to ${lo}. Shake it off and go again.`,
        ]
      : [
          () => `${w.N} ${w.v('win', 'wins')} it, ${hi} to ${lo}!`,
          () => `That’s the match! ${w.N} ${w.v('take', 'takes')} it ${hi}–${lo}${close ? ' in a thriller' : ''}.`,
          () => `${close ? 'What a finish!' : 'A commanding performance!'} ${w.N} ${w.v('beat', 'beats')} ${l.n}, ${hi} to ${lo}.`,
        ];
    this.a.say(this.pick(lost ? 'loss' : 'win', lines), 3);
  }

  /**
   * A career tier won: `won` as said in a sentence ("the Lakeside Open"),
   * `next` the tier's name now open, or null when the career is complete.
   */
  tierWon(name: string, won: string, next: string | null) {
    const p = who(name);
    if (!next) {
      this.a.say(`${p.N} ${p.v('are', 'is')} the World Champion! What a journey from the backyard.`, 3);
      return;
    }
    this.a.say(this.pick('tier', [
      () => `${p.N} ${p.v('have', 'has')} won ${won}! Next stop: the ${next}.`,
      () => `${won[0].toUpperCase()}${won.slice(1)} goes to ${p.n}! On to the ${next}.`,
      () => `${p.N} ${p.v('take', 'takes')} ${won}! The ${next} awaits.`,
    ]), 3);
  }

  stop() {
    this.a.stop();
  }
}

export const announcer = new Announcer();
