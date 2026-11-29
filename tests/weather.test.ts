import { describe, expect, it } from 'vitest';
import { DEFAULT_LOADOUT, shoeTraits } from '../src/core/equipment';
import { IN } from '../src/core/constants';
import { aiDeliveryError } from '../src/game/ai';
import type { PlayerInfo } from '../src/game/match';
import { gestureError, P_IDEAL } from '../src/input/throwControl';
import { mulberry32, randomError } from '../src/physics/errorModel';
import { PhysicsWorld } from '../src/physics/physicsWorld';
import { simulateThrow } from '../src/physics/simulate';
import { DEFAULT_ARC, ZERO_ERROR, planRelease, type Delivery, type DeliveryError } from '../src/physics/throwModel';
import { gustRange, hashSeed, prevailingWind, throwWind, WEATHER, weatherOf, windAim, windRelative, type Weather, type Wind } from '../src/physics/weather';

const delivery = (targetEnd: 0 | 1 = 1, grip: Delivery['grip'] = 'flip'): Delivery => ({ grip, hand: 1, distance: 40, side: 1, targetEnd, arc: DEFAULT_ARC });

/** Fly one shoe; returns where it first touched down and where it stopped. */
function fly(wind: Wind, err: DeliveryError = ZERO_ERROR, d = delivery(), wet = false) {
  const w = new PhysicsWorld('sand', wet);
  w.wind = wind;
  const o = simulateThrow(w, 1, 0, DEFAULT_LOADOUT, d, err);
  const touch = (o.events[0]?.position ?? w.state(1)!.position).clone();
  return { o, touch, rest: w.state(1)!.position };
}

describe('weather model', () => {
  it('gives every throw a deterministic wind from the match seed and throw number', () => {
    const seed = hashSeed('m-abc123');
    expect(hashSeed('m-abc123')).toBe(seed);
    for (let n = 0; n < 20; n++) expect(throwWind('windy', seed, n)).toEqual(throwWind('windy', seed, n));
    const a = throwWind('windy', seed, 3), b = throwWind('windy', seed, 4);
    expect(a.x !== b.x || a.z !== b.z).toBe(true);
    expect(throwWind('windy', seed + 1, 3)).not.toEqual(a);
  });

  it('calm is still air; the other weathers blow at their speeds with gusts', () => {
    for (let n = 0; n < 10; n++) expect(throwWind('calm', 7, n)).toEqual({ x: 0, z: 0 });
    for (const w of ['breeze', 'windy', 'rain'] as Weather[]) {
      for (let seed = 1; seed < 40; seed++) {
        const { speed } = prevailingWind(w, seed);
        expect(speed).toBeGreaterThanOrEqual(WEATHER[w].speed[0]);
        expect(speed).toBeLessThanOrEqual(WEATHER[w].speed[1]);
        const [lo, hi] = gustRange(w, seed);
        expect(lo).toBeLessThan(speed);
        expect(hi).toBeGreaterThan(speed);
      }
      const speeds = Array.from({ length: 40 }, (_, n) => Math.hypot(throwWind(w, 99, n).x, throwWind(w, 99, n).z));
      expect(Math.max(...speeds) - Math.min(...speeds)).toBeGreaterThan(0.5);
    }
  });

  it('reads old saves and rooms without weather as calm', () => {
    expect(weatherOf(undefined)).toBe('calm');
    expect(weatherOf('hail')).toBe('calm');
    expect(weatherOf('rain')).toBe('rain');
  });

  it('splits the wind into head/tail and cross relative to the throw', () => {
    // Pitching toward +z: wind toward +z is a tailwind, toward −x is to the pitcher's right.
    expect(windRelative({ x: 0, z: 5 }, 0, 1)).toEqual({ along: 5, right: -0 });
    expect(windRelative({ x: -5, z: 0 }, 0, 1).right).toBeCloseTo(5);
    expect(windRelative({ x: -5, z: 0 }, 0, -1).right).toBeCloseTo(-5);
  });
});

describe('wind in flight', () => {
  it('calm air reproduces the physics exactly as with no weather at all', () => {
    const rest = (calm: boolean) => {
      const rng = mulberry32(2024);
      const out: number[][] = [];
      for (const pit of ['sand', 'clay'] as const)
        for (let i = 0; i < 3; i++) {
          const w = new PhysicsWorld(pit);
          if (calm) w.wind = throwWind('calm', 5, i);
          w.addShoe(1, 0, DEFAULT_LOADOUT, planRelease(delivery(1, i === 2 ? 'turn134' : 'flip'), randomError(1, rng)).state);
          for (let s = 0; s < 480 * 6 && !w.allAtRest(); s++) w.step();
          out.push(w.shoes.get(1)!.restState());
        }
      return out;
    };
    expect(rest(true)).toEqual(rest(false));
  });

  it('a strong crosswind drifts a 40 ft pitch by several inches, never feet', () => {
    const calm = fly({ x: 0, z: 0 });
    for (const end of [1, 0] as const) {
      const still = end === 1 ? calm : fly({ x: 0, z: 0 }, ZERO_ERROR, delivery(0));
      for (const wx of [9, -9]) {
        const t = fly({ x: wx, z: 0 }, ZERO_ERROR, delivery(end));
        const drift = t.touch.x - still.touch.x;
        // Downwind, by 4–14 inches.
        expect(Math.sign(drift)).toBe(Math.sign(wx));
        expect(Math.abs(drift)).toBeGreaterThan(4 * IN);
        expect(Math.abs(drift)).toBeLessThan(14 * IN);
      }
    }
    // A breeze is a nudge of an inch or two.
    const light = fly({ x: 3, z: 0 });
    expect(Math.abs(light.touch.x - calm.touch.x)).toBeLessThan(2.5 * IN);
    expect(Math.abs(light.touch.x - calm.touch.x)).toBeGreaterThan(0.4 * IN);
  });

  it('a headwind shortens the pitch and a tailwind carries it', () => {
    const calm = fly({ x: 0, z: 0 }, { ...ZERO_ERROR, power: -0.03 });
    const head = fly({ x: 0, z: -6 }, { ...ZERO_ERROR, power: -0.03 });
    const tail = fly({ x: 0, z: 6 }, { ...ZERO_ERROR, power: -0.03 });
    expect(head.touch.z).toBeLessThan(calm.touch.z - 4 * IN);
    expect(tail.touch.z).toBeGreaterThan(calm.touch.z + 1 * IN);
  });

  it('aiming off for the wind still rings the stake', () => {
    // Cross, quartering and head winds from either end, cancelled by aim and power.
    const mass = shoeTraits(DEFAULT_LOADOUT).massKg;
    for (const end of [1, 0] as const)
      for (const wind of [{ x: 8, z: 0 }, { x: -6, z: 6 }, { x: 0, z: -8 }]) {
        const aim = windAim(delivery(end), wind, mass);
        expect(fly(wind, { ...ZERO_ERROR, ...aim }, delivery(end)).o.result.ringer, `${end} ${wind.x},${wind.z}`).toBe(true);
      }
  });
});

describe('rain', () => {
  it('wet sand holds a skidding shoe sooner', () => {
    const err = { ...ZERO_ERROR, power: -0.012 };
    const dry = fly({ x: 0, z: 0 }, err);
    const wet = fly({ x: 0, z: 0 }, err, delivery(), true);
    expect(wet.rest.z - wet.touch.z).toBeLessThan(dry.rest.z - dry.touch.z);
  });

  it('a dry grip is unchanged and a wet one is rougher', () => {
    const m = { power: P_IDEAL, rel: 0, drift: 0, sway: 0, dev: 0 };
    expect(gestureError(m, 'pro', mulberry32(4), 0)).toEqual(gestureError(m, 'pro', mulberry32(4)));
    const spread = (slick: number) => {
      const r = mulberry32(8);
      let s = 0;
      for (let i = 0; i < 400; i++) s += Math.abs(gestureError(m, 'pro', r, slick).yaw);
      return s;
    };
    expect(spread(0.3)).toBeGreaterThan(spread(0) * 1.15);
  });
});

describe('AI in the weather', () => {
  /** Ringer rate for an AI pitcher over n shoes in a weather (each shoe its own gust). */
  function rate(rating: number, weather: Weather, n: number, allow = true) {
    const rng = mulberry32(rating * 31 + weather.length);
    const p: PlayerInfo = { id: 'ai', name: 'AI', isHuman: false, hand: 1, grip: 'flip', loadout: DEFAULT_LOADOUT, rating };
    let ringers = 0;
    for (let i = 0; i < n; i++) {
      const end = (i % 2) as 0 | 1;
      const wind = throwWind(weather, 1000 + i * 7, i);
      const err = aiDeliveryError(p, rng, 0, allow ? { delivery: delivery(end), wind, wet: WEATHER[weather].wet } : undefined);
      if (fly(wind, err, delivery(end), WEATHER[weather].wet).o.result.ringer) ringers++;
    }
    return ringers / n;
  }

  it('reads the wind well enough that ratings stay roughly honest', () => {
    const n = 90;
    const calm = rate(65, 'calm', n);
    const windy = rate(65, 'windy', n);
    const rain = rate(65, 'rain', n);
    const blind = rate(65, 'windy', n, false);
    // Wind costs some ringers but not most of them; ignoring it costs far more.
    expect(windy).toBeGreaterThan(calm * 0.6);
    expect(windy).toBeLessThan(calm + 0.08);
    expect(rain).toBeGreaterThan(calm * 0.6);
    expect(blind).toBeLessThan(windy);
  }, 120000);
});
