import { GRAVITY } from '../core/constants';
import { mulberry32 } from './errorModel';
import { planRelease, ZERO_ERROR, type Delivery, type DeliveryError } from './throwModel';

/**
 * Match weather: a mean wind for the match with gusts that change from throw
 * to throw, and rain (a wet pit and a slick shoe).
 *
 * Every throw's wind is a pure function of the match seed and the throw's
 * number in the match, so online clients and replays agree without sending
 * anything beyond the seed (online: the match id).
 */

export type Weather = 'calm' | 'breeze' | 'windy' | 'rain';

export const WEATHER_IDS: readonly Weather[] = ['calm', 'breeze', 'windy', 'rain'];

export interface WeatherInfo {
  name: string;
  blurb: string;
  /** Mean wind speed range for a match (m/s). */
  speed: [number, number];
  /** Gust: fractional speed swing (one standard deviation) from throw to throw. */
  gust: number;
  /** Direction swing (radians, one standard deviation) from throw to throw. */
  veer: number;
  /** Rain: wet pit fill and a slick shoe. */
  wet: boolean;
  /** How hard grass, trees and flags move (1 = the gentle default). */
  sway: number;
}

export const WEATHER: Record<Weather, WeatherInfo> = {
  calm: { name: 'Calm', blurb: 'Still air', speed: [0, 0], gust: 0, veer: 0, wet: false, sway: 1 },
  breeze: { name: 'Breeze', blurb: 'A light drift', speed: [2.2, 3.6], gust: 0.3, veer: 0.22, wet: false, sway: 1.7 },
  windy: { name: 'Windy', blurb: 'Gusts move shoes', speed: [6, 8], gust: 0.22, veer: 0.16, wet: false, sway: 3 },
  rain: { name: 'Rain', blurb: 'Wet pit, slick grip', speed: [2.5, 4.5], gust: 0.3, veer: 0.2, wet: true, sway: 2 },
};

/** Any stored value as a weather (older saves and rooms have none: calm). */
export function weatherOf(w: unknown): Weather {
  return WEATHER_IDS.includes(w as Weather) ? (w as Weather) : 'calm';
}

/** Air velocity in the ground plane, world frame (m/s). */
export interface Wind {
  x: number;
  z: number;
}

export const NO_WIND: Readonly<Wind> = { x: 0, z: 0 };

/** Stable 32-bit hash of a string (FNV-1a), for seeding a match from its id. */
export function hashSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Normal sample that always draws exactly two numbers (keeps streams aligned). */
function normal(r: () => number): number {
  const u = Math.max(1e-12, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/** The match's prevailing wind: direction it blows toward (radians from +z toward +x) and mean speed. */
export function prevailingWind(weather: Weather, seed: number): { dir: number; speed: number } {
  const w = WEATHER[weather];
  if (w.speed[1] <= 0) return { dir: 0, speed: 0 };
  const r = mulberry32(seed ^ 0x5bd1e995);
  const dir = r() * Math.PI * 2;
  return { dir, speed: w.speed[0] + (w.speed[1] - w.speed[0]) * r() };
}

/** Wind for throw `n` of a match: the prevailing wind plus that moment's gust and veer. */
export function throwWind(weather: Weather, seed: number, n: number): Wind {
  const w = WEATHER[weather];
  const base = prevailingWind(weather, seed);
  if (base.speed <= 0) return { x: 0, z: 0 };
  const r = mulberry32((seed + Math.imul(n + 1, 0x9e3779b1)) >>> 0);
  const speed = base.speed * Math.max(0.3, 1 + normal(r) * w.gust);
  const dir = base.dir + normal(r) * w.veer;
  return { x: Math.sin(dir) * speed, z: Math.cos(dir) * speed };
}

/** Range the gusts typically span this match (about ±1.5 σ), for the HUD. */
export function gustRange(weather: Weather, seed: number): [number, number] {
  const w = WEATHER[weather];
  const s = prevailingWind(weather, seed).speed;
  return [s * Math.max(0.3, 1 - 1.5 * w.gust), s * (1 + 1.5 * w.gust)];
}

/**
 * Aerodynamic drag of a tumbling shoe: ½ ρ C_d A (kg/m), divided by the
 * shoe's mass in the physics. C_d·A ≈ 0.0045 m² — a 7-inch steel band
 * seen at every angle as it turns over.
 */
export const AIR_DRAG = 0.5 * 1.2 * 0.0045;

/**
 * Wind's extra acceleration on a body moving at v through air moving at w.
 *
 * The throw model already treats flight in still air as drag-free (the
 * pitcher's natural throw carries it), so only the difference the moving air
 * makes is applied: k·(|v−w|(v−w) − |v|v). In still air it is exactly zero.
 */
export function windAccel(vx: number, vy: number, vz: number, w: Wind, invMass: number, out: [number, number, number]) {
  const rx = vx - w.x, rz = vz - w.z;
  const rs = Math.sqrt(rx * rx + vy * vy + rz * rz);
  const s = Math.sqrt(vx * vx + vy * vy + vz * vz);
  const k = AIR_DRAG * invMass;
  out[0] = -k * (rs * rx - s * vx);
  out[1] = -k * (rs * vy - s * vy);
  out[2] = -k * (rs * rz - s * vz);
}

/** Wind components relative to a throw heading (unit vector in the ground plane): tail (+) / head (−), and toward the pitcher's right (+). */
export function windRelative(w: Wind, headingX: number, headingZ: number): { along: number; right: number } {
  // Pitcher's left is up × heading = (hz, 0, −hx); right is its opposite.
  return { along: w.x * headingX + w.z * headingZ, right: -(w.x * headingZ - w.z * headingX) };
}

/** Rain: how much rougher the release is (scales the hand's release noise). */
export const WET_GRIP = 0.3;

/** Where a shoe released with `err` first comes down to pit level (point mass, same air model as the physics). */
function landing(d: Delivery, err: DeliveryError, w: Wind, invMass: number): [number, number] {
  const s = planRelease(d, err).state;
  let px = s.position.x, py = s.position.y, pz = s.position.z;
  let vx = s.linvel.x, vy = s.linvel.y, vz = s.linvel.z;
  const h = 1 / 240;
  const a: [number, number, number] = [0, 0, 0];
  for (let t = 0; t < 4 && !(vy < 0 && py < 0.02); t += h) {
    windAccel(vx, vy, vz, w, invMass, a);
    vx += a[0] * h;
    vy += (a[1] - GRAVITY) * h;
    vz += a[2] * h;
    px += vx * h;
    py += vy * h;
    pz += vz * h;
  }
  return [px, pz];
}

/**
 * The aim a pitcher would take to cancel this wind on a perfect delivery:
 * yaw (into a crosswind) and power (into a headwind) corrections, found by
 * flying the shoe in the mind's eye and adjusting twice.
 */
export function windAim(d: Delivery, w: Wind, massKg: number): { yaw: number; power: number } {
  if (!w.x && !w.z) return { yaw: 0, power: 0 };
  const inv = 1 / massKg;
  const [tx, tz] = landing(d, ZERO_ERROR, NO_WIND, inv);
  const plan = planRelease(d);
  const hx = plan.heading.x, hz = plan.heading.z;
  const dist = Math.hypot(tx - plan.releasePoint.x, tz - plan.releasePoint.z);
  let yaw = 0, power = 0;
  for (let i = 0; i < 3; i++) {
    const [x, z] = landing(d, { ...ZERO_ERROR, yaw, power }, w, inv);
    const ex = x - tx, ez = z - tz;
    const along = ex * hx + ez * hz;
    const left = ex * hz - ez * hx;
    // Range grows about twice as fast as speed; a yaw of θ moves the landing θ·D to the left.
    power -= along / (2 * dist);
    yaw -= left / dist;
  }
  return { yaw, power };
}
