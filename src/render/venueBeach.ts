import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Lighting } from './environment';
import { lampPost, parkBench, place, windowUnit } from './props';
import { bannerTexture, fbm } from './textures';
import { Forest, type TreePlacement } from './trees';
import { angleStripes, Batch, box, buildGround, contactShadows, gableRoof, gableShell, horizonRing, mapped, propMaterial, ribbon, rng, rod, type VenueContext, type VenueScene } from './venueKit';
import { Crowd, type Seat } from './venueStands';
import { awningTexture, beachSandMaps, edgeFade, glowTexture, plankMaps, shingleMaps, sidingMaps } from './venueTextures';
import { rippleWater } from './venueWater';

/**
 * Boardwalk beach: two courts on a grassy strip between the beach town and
 * a raised timber boardwalk. Over the rail: dune grass, a row of painted
 * beach huts, striped umbrellas on the sand, a lifeguard tower, surf
 * washing up the beach and the open sea to the horizon, with the fishing
 * pier striding out on its piles. Boardwalk and pier lamps, the snack
 * shack's sign and the town's windows light up at night.
 */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The boardwalk runs along x between these z lines, deck `y` above the grass. */
const WALK = { z0: 12.6, z1: 16.6, y: 0.45 };
/** Where the dry sand ends and the surf begins (the sea lies beyond, +z). */
const SHORE_Z = 47;
/** Steps up from the grass and down to the sand, off to the side of the courts. */
const STEPS_X = -7.5;
const PIER = { x: -46, z0: WALK.z1, z1: 175, w: 6, y: 3.1 };
const TOWER = { x: 17, z: 31 };
const SHACK = { x: 1.8, z: -27 };
/** Beach huts on the sand just past the boardwalk: x positions. */
const HUTS = [-35, -31.6, -28.2, -24.8, -21.4, -18, 12.5, 15.9, 19.3, 22.7, 26.1, 29.5];
const HUT_Z = 20.8;
/** Benches beside the courts on the grass: x, z, facing. */
const BENCHES: [number, number, number][] = [
  [-4.6, -3.2, Math.PI / 2], [-4.6, 2.2, Math.PI / 2],
  [8.4, -3.2, -Math.PI / 2], [8.4, 2.2, -Math.PI / 2],
];

export function buildBeach(ctx: VenueContext): VenueScene {
  const { q } = ctx;
  const group = new THREE.Group();
  const grass = buildGround(ctx, 'park', group, {
    blocked: (x, z) => z > WALK.z0 - 0.4 || BENCHES.some(([bx, bz]) => Math.abs(x - bx) < 0.7 && Math.abs(z - bz) < 1.2),
  });

  const m = {
    deck: mapped(plankMaps(q, 7), { color: 0xa8a098, roughness: 0.9 }),
    timber: mapped(plankMaps(q, 2), { color: 0x8a7a6a, roughness: 0.9 }),
    rail: propMaterial({ color: 0xece9e0, roughness: 0.6 }),
    wood: mapped(plankMaps(q, 5), { color: 0xa79583, roughness: 0.8 }),
    iron: propMaterial({ color: 0x1d2420, roughness: 0.45, metalness: 0.5 }),
    red: propMaterial({ color: 0xc2302a, roughness: 0.6 }),
    roof: mapped(shingleMaps(q), { color: 0x5e5a56, roughness: 0.9, normal: 1.2 }),
    trim: propMaterial({ color: 0xf1efe8, roughness: 0.55 }),
    glass: propMaterial({ color: 0x18222a, roughness: 0.05, metalness: 0.2, envMapIntensity: 1.5 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xe9e4d8 }),
  };
  /** Hut and house paints. */
  const paints = [0x6fb3c8, 0xf2d27a, 0xe58f84, 0x9cc79a, 0xf0ede4, 0x7f9fd6].map((c) => mapped(plankMaps(q, 6), { color: c, roughness: 0.75 }));
  const siding = [0xe9e2cf, 0xa9c7cf, 0xf0d9b5, 0xc9d3b0, 0xdcc0c8].map((c) => mapped(sidingMaps(q), { color: c, roughness: 0.75, normal: 0.8 }));

  const b = new Batch();
  const glowAt: THREE.Vector3[] = [];
  const lampGlass: THREE.BufferGeometry[] = [];
  boardwalk(b, m, glowAt, lampGlass);
  pier(b, m, glowAt, lampGlass);
  lifeguardTower(b, m);
  HUTS.forEach((x, i) => hut(b, m, paints[i % paints.length], x, HUT_Z));
  town(b, m, siding);
  for (const [x, z, rot] of BENCHES) {
    const bench = parkBench();
    b.add(m.wood, place(bench.wood, x, z, rot), 1);
    b.add(m.iron, place(bench.iron, x, z, rot));
  }
  b.add(m.lamp, lampGlass);
  b.build(group);
  const sign = snackShack(group, m, q);

  sand(group, q);
  const sea = rippleWater(new THREE.PlaneGeometry(1600, 720).rotateX(-Math.PI / 2).translate(0, 0.05, SHORE_Z + 360), q, {
    color: 0x0b2a36,
    shore: `1.0 - smoothstep(${(SHORE_Z + 1).toFixed(1)}, ${(SHORE_Z + 14).toFixed(1)}, p.y)`,
    farShore: 0x6a8ea4,
    ripple: 0.22,
    tile: 12,
  });
  group.add(sea.mesh);
  const surf = surfLine(group);
  duneGrass(group, q);
  const umbrellas = beachUmbrellas(group, q);
  coast(group, q);
  const forest = new Forest(trees(q), q);
  group.add(forest.object);

  // A few locals on the benches.
  const r = rng(23);
  const seats: Seat[] = [];
  BENCHES.forEach(([x, z, rot], i) => {
    const n = i === 1 ? 1 : 2;
    for (let k = 0; k < n; k++) {
      const along = (k - (n - 1) / 2) * 0.66 + (r() - 0.5) * 0.12;
      seats.push({ x: x + Math.cos(rot) * along, y: 0.47, z: z - Math.sin(rot) * along, facing: rot, stand: x > 0 ? 1 : 0 });
    }
  });
  const crowd = new Crowd(group, seats, ctx.crowdBody);

  const glows = new THREE.Points(
    new THREE.BufferGeometry().setFromPoints(glowAt),
    new THREE.PointsMaterial({ map: glowTexture(), color: 0xffd9a0, size: 1.6, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  glows.visible = false;
  group.add(glows);

  contactShadows(group, [
    [0, (WALK.z0 + WALK.z1) / 2, 260, WALK.z1 - WALK.z0 + 1.4, 0, 0.45],
    [TOWER.x, TOWER.z, 3.6, 3.6, 0, 0.45],
    [SHACK.x, SHACK.z, 5.2, 4.2, 0, 0.55],
    ...HUTS.map((x): [number, number, number, number, number, number] => [x, HUT_Z, 3, 3, 0, 0.5]),
    ...umbrellas.map(([x, z]): [number, number, number, number, number, number] => [x + 0.4, z + 0.3, 2.2, 2.2, 0, 0.35]),
    ...BENCHES.map(([x, z, rot]): [number, number, number, number, number, number] => [x, z, 2.1, 0.9, rot, 0.4]),
  ]);

  return {
    group,
    scoreboards: [],
    crowd,
    setLighting(L: Lighting) {
      const n = L.night;
      sea.setLighting(L);
      glows.visible = n;
      if (n) m.lamp.color.setRGB(6, 5, 3.4);
      else m.lamp.color.set(0xe9e4d8);
      m.glass.emissive.set(n ? 0xffb35c : 0x000000);
      m.glass.emissiveIntensity = n ? 0.8 : 0;
      (sign.material as THREE.MeshStandardMaterial).emissiveIntensity = n ? 0.6 : 0;
    },
    update(dt, time) {
      sea.update(time);
      surf.value = time;
      crowd.update(dt, time);
      grass.update(time);
      forest.update(time);
    },
  };
}

type Mats = Record<'deck' | 'timber' | 'rail' | 'wood' | 'iron' | 'red' | 'roof' | 'trim' | 'glass', THREE.MeshStandardMaterial>;

/** Raised timber boardwalk along the beach: decking across its length, a skirt, a white rail on the sand side, steps down at the courts, benches facing the sea and lamps. */
function boardwalk(b: Batch, m: Mats, glowAt: THREE.Vector3[], lampGlass: THREE.BufferGeometry[]) {
  const { z0, z1, y } = WALK;
  const x0 = -130, x1 = 130, zc = (z0 + z1) / 2, w = z1 - z0;
  b.add(m.deck, box(x1 - x0, 0.06, w, 0, y, zc), 1.2, true);
  for (const z of [z0, z1]) b.add(m.timber, box(x1 - x0, y, 0.06, 0, y / 2, z), 1);
  // Sea-side rail: posts, a top rail and a mid rail, open where the steps go down to the sand.
  for (const [a, c] of [[x0, PIER.x - PIER.w / 2], [PIER.x + PIER.w / 2, STEPS_X - 1.7], [STEPS_X + 1.7, x1]] as const) {
    if (a > c) continue;
    const len = c - a, n = Math.max(1, Math.round(len / 2.2));
    for (let i = 0; i <= n; i++) b.add(m.rail, box(0.1, 1.05, 0.1, a + (len * i) / n, y + 0.52, z1 - 0.08));
    b.add(m.rail, [box(len, 0.06, 0.14, (a + c) / 2, y + 1.06, z1 - 0.08), box(len, 0.05, 0.05, (a + c) / 2, y + 0.55, z1 - 0.08)]);
  }
  // Steps from the grass up to the deck, and from the deck down to the sand.
  for (let k = 0; k < 3; k++) {
    // Solid treads from the ground up, so each step has its riser.
    const up = (k + 1) * (y / 3), down = y - (k + 1) * (y / 3.2);
    b.add(m.deck, box(3.2, up, 0.32, STEPS_X, up / 2, z0 - 0.8 + k * 0.32), 1.2, true);
    b.add(m.deck, box(3.2, down, 0.32, STEPS_X, down / 2, z1 + 0.16 + k * 0.32), 1.2, true);
  }
  // Benches facing the sea and lamp posts along the rail.
  for (const x of [-26, -14, 14, 26, 40]) {
    const bench = parkBench();
    b.add(m.wood, place(bench.wood, x, z1 - 0.75, 0, y + 0.03), 1);
    b.add(m.iron, place(bench.iron, x, z1 - 0.75, 0, y + 0.03));
  }
  for (const x of [-38, -20, -10, 8, 20, 34, 48]) {
    const lp = lampPost(3.4);
    b.add(m.iron, place(lp.metal, x, z0 + 0.4, 0, y));
    lampGlass.push(...place(lp.lamp, x, z0 + 0.4, 0, y));
    glowAt.push(lp.light.add(V(x, y, z0 + 0.4)));
  }
}

/** The fishing pier: a deck on pairs of piles striding out to sea, rails both sides, lamps, and a bait shop at the end. */
function pier(b: Batch, m: Mats, glowAt: THREE.Vector3[], lampGlass: THREE.BufferGeometry[]) {
  const { x, z0, z1, w, y } = PIER;
  const len = z1 - z0;
  b.add(m.deck, box(w, 0.1, len, x, y, (z0 + z1) / 2), 1.2);
  // A ramp up from the boardwalk.
  const ramp = 14;
  const slope = Math.atan2(y - WALK.y, ramp);
  b.add(m.deck, box(w, 0.08, ramp / Math.cos(slope), 0, 0, 0).rotateX(-slope).translate(x, (y + WALK.y) / 2, z0 + ramp / 2), 1.2);
  const piles = Math.round((len - ramp) / 7);
  for (let i = 0; i <= piles; i++) {
    const z = z0 + ramp + ((len - ramp) * i) / piles;
    for (const s of [-1, 1]) b.add(m.timber, rod(V(x + s * (w / 2 - 0.2), -1, z), V(x + s * (w / 2 - 0.2), y, z), 0.2, 8));
    b.add(m.timber, box(w, 0.3, 0.3, x, y - 0.25, z), 1);
  }
  for (const s of [-1, 1]) {
    b.add(m.rail, box(0.08, 0.08, len - ramp, x + s * (w / 2 - 0.06), y + 1.05, z0 + ramp + (len - ramp) / 2));
    for (let i = 0; i <= 24; i++) b.add(m.rail, box(0.09, 1.05, 0.09, x + s * (w / 2 - 0.06), y + 0.52, z0 + ramp + ((len - ramp) * i) / 24));
  }
  for (let i = 1; i <= 6; i++) {
    const z = z0 + ramp + ((len - ramp) * i) / 7, lx = x + (i % 2 ? -1 : 1) * (w / 2 - 0.3);
    const lp = lampPost(3.2);
    b.add(m.iron, place(lp.metal, lx, z, 0, y));
    lampGlass.push(...place(lp.lamp, lx, z, 0, y));
    glowAt.push(lp.light.add(V(lx, y, z)));
  }
  // Bait shop at the end.
  const sz = z1 - 5;
  b.add(m.trim, gableShell(4.5, 7, 2.8, 4.2, x, sz, Math.PI / 2), 1.2, true);
  b.add(m.red, gableRoof(4.5, 7, 2.8, 4.2, x, sz, { eave: 0.35, rake: 0.3, t: 0.1, rotY: Math.PI / 2 }));
  for (const s of [-1, 1]) {
    const u = windowUnit(1.1, 0.9);
    b.add(m.trim, place(u.trim, x + s * 2.25, sz, s * Math.PI / 2, y + 1.6));
    b.add(m.glass, place(u.glass, x + s * 2.25, sz, s * Math.PI / 2, y + 1.6));
  }
}

/** Lifeguard tower on the sand: four splayed legs, a white cabin with a red roof, a ramp and a flag. */
function lifeguardTower(b: Batch, m: Mats) {
  const { x, z } = TOWER;
  const deck = 2.2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(m.trim, rod(V(x + sx * 1.3, 0, z + sz * 1.3), V(x + sx * 0.9, deck, z + sz * 0.9), 0.07, 6));
  b.add(m.deck, box(2.4, 0.08, 2.6, x, deck, z), 1.2);
  b.add(m.trim, gableShell(1.8, 1.9, 1.7, 2.3, x, z - 0.15, 0).translate(0, deck, 0), 1);
  b.add(m.red, gableRoof(1.8, 1.9, 1.7, 2.3, x, z - 0.15, { eave: 0.25, rake: 0.2, t: 0.07 }).map((g) => g.translate(0, deck, 0)));
  b.add(m.glass, box(1.5, 0.7, 0.02, x, deck + 1.1, z + 0.76));
  b.add(m.trim, [box(2.4, 0.06, 0.06, x, deck + 0.9, z + 1.27), box(0.06, 0.9, 0.06, x - 1.17, deck + 0.45, z + 1.27), box(0.06, 0.9, 0.06, x + 1.17, deck + 0.45, z + 1.27)]);
  const slope = Math.atan2(deck, 3.6);
  b.add(m.deck, box(0.9, 0.06, Math.hypot(deck, 3.6), 0, 0, 0).rotateX(slope).translate(x - 0.6, deck / 2, z - 1.3 - 1.8), 1.2);
  b.add(m.trim, rod(V(x + 0.95, deck, z - 1.1), V(x + 0.95, deck + 4.2, z - 1.1), 0.03, 5));
  b.add(m.red, box(0.02, 0.5, 0.75, x + 0.97, deck + 3.85, z - 0.7));
}

/** A painted beach hut on the sand (door toward the sea): plank walls, white trim, a shingle roof. */
function hut(b: Batch, m: Mats, paint: THREE.MeshStandardMaterial, x: number, z: number) {
  const w = 2.6, len = 2.4, h = 2.1, ridge = 3.0;
  b.add(paint, gableShell(w, len, h, ridge, x, z, Math.PI / 2), 1, true);
  b.add(m.roof, gableRoof(w, len, h, ridge, x, z, { eave: 0.25, rake: 0.2, t: 0.08, rotY: Math.PI / 2 }), 1.1, true);
  b.add(m.trim, [box(0.9, 1.85, 0.05, x, 0.95, z + w / 2 + 0.02), box(1.1, 0.08, 0.08, x, 1.9, z + w / 2 + 0.04)]);
  b.add(m.deck, box(len + 0.4, 0.06, 0.8, x, 0.12, z + w / 2 + 0.4), 1.2);
  for (const sx of [-1, 1]) b.add(m.trim, box(0.08, h, 0.08, x + (sx * len) / 2, h / 2, z + w / 2));
}

/** The beach town on the land side: two-storey houses with windows (lit at night), clear of the court axis. */
function town(b: Batch, m: Mats, siding: THREE.MeshStandardMaterial[]) {
  const homes: [number, number, number][] = [[-52, -30, 6.2], [-38, -32, 3.4], [-24, -29, 6.2], [-12, -33, 3.4], [15, -32, 3.4], [27, -29, 6.2], [41, -31, 6.2], [55, -30, 3.4]];
  homes.forEach(([x, z, wall], i) => {
    const depth = 8, len = 10, ridge = wall + 2.4;
    b.add(siding[i % siding.length], gableShell(depth, len, wall, ridge, x, z), 1.4);
    b.add(i % 2 ? m.roof : m.red, gableRoof(depth, len, wall, ridge, x, z, { eave: 0.4, rake: 0.3, t: 0.12 }), 1.1, true);
    for (let k = -1; k <= 1; k++)
      for (let f = 0; f < (wall > 4 ? 2 : 1); f++) {
        const u = windowUnit(1.0, 1.2);
        b.add(m.trim, place(u.trim, x + k * 3.2, z + depth / 2, 0, 1.5 + f * 2.8));
        b.add(m.glass, place(u.glass, x + k * 3.2, z + depth / 2, 0, 1.5 + f * 2.8));
      }
  });
}

/** Snack shack behind the south end: a low kiosk with a striped canopy and a sign (returned, it glows at night). */
function snackShack(group: THREE.Group, m: Mats, q: VenueContext['q']): THREE.Mesh {
  const { x, z } = SHACK;
  const b = new Batch();
  const paint = mapped(plankMaps(q, 6), { color: 0x6fb3c8, roughness: 0.75 });
  b.add(paint, box(4.2, 2.6, 3, x, 1.3, z), 1, true);
  b.add(m.trim, [box(4.4, 0.12, 3.2, x, 2.66, z), box(3.2, 0.06, 0.5, x, 1.05, z + 1.75)]);
  b.add(m.glass, box(3.0, 1.0, 0.02, x, 1.65, z + 1.51));
  b.add(propMaterial({ map: awningTexture('#f2ede2', '#d24a3c', 12), roughness: 0.9, ao: 1 }), new THREE.BoxGeometry(4.6, 0.025, 1.4).rotateX(0.3).translate(x, 2.45, z + 2.1));
  b.build(group);
  const tex = bannerTexture(['ICE CREAM', 'COLD DRINKS · HOT DOGS'], '#1f4f86', '#fbf3dc', 1024, 256, '#fbf3dc');
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.8 }));
  sign.position.set(x, 3.45, z + 0.6);
  group.add(sign);
  return sign;
}

/** Dry sand from the boardwalk down to the surf, with a darker band of wet sand at the waterline. */
function sand(group: THREE.Group, q: VenueContext['q']) {
  const maps = beachSandMaps(q);
  const geo = new THREE.PlaneGeometry(260, SHORE_Z + 20 - WALK.z1, 1, 1).rotateX(-Math.PI / 2).translate(0, 0.02, (WALK.z1 + SHORE_Z + 20) / 2);
  const p = geo.getAttribute('position'), uv = geo.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 3, p.getZ(i) / 3);
  const mat = new THREE.MeshStandardMaterial({ map: maps.map, normalMap: maps.normalMap, color: 0xd6c6a6, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  group.add(mesh);
  const wetMap = maps.map.clone();
  wetMap.repeat.set(0.33, 1);
  wetMap.needsUpdate = true;
  const wet = new THREE.Mesh(
    ribbon([[-130, SHORE_Z + 1], [0, SHORE_Z + 1.4], [130, SHORE_Z + 1]], 9, 0.03, 4),
    new THREE.MeshStandardMaterial({ map: wetMap, color: 0x6e5e4a, roughness: 0.35, alphaMap: edgeFade(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3 }),
  );
  group.add(wet);
}

/**
 * Surf: lines of foam that roll in along the waterline, run up the wet
 * sand and fade as they spread. Returns the time uniform.
 */
function surfLine(group: THREE.Group): { value: number } {
  const time = { value: 0 };
  const geo = new THREE.PlaneGeometry(260, 16, 1, 1).rotateX(-Math.PI / 2).translate(0, 0.07, SHORE_Z + 6);
  const mat = new THREE.MeshStandardMaterial({ color: 0xf4f6f4, roughness: 0.6, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurfXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurfXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurfXZ;\nuniform float uTime;')
      .replace(
        '#include <alphamap_fragment>',
        `#include <alphamap_fragment>
        {
          float foam = 0.0;
          for (int k = 0; k < 3; k++) {
            float fk = float(k);
            // Each wave: born offshore, rolling up the beach as its phase runs 0..1.
            float ph = fract(uTime * 0.075 + fk / 3.0 + 0.04 * sin(vSurfXZ.x * 0.05 + fk * 2.0));
            float front = ${(SHORE_Z + 12).toFixed(1)} - 13.0 * sqrt(ph);
            float d = vSurfXZ.y - front;
            float band = exp(-abs(d) * (d < 0.0 ? 2.2 : 0.5));
            float lace = 0.6 + 0.4 * sin(vSurfXZ.x * 1.7 + fk * 3.0 + vSurfXZ.y * 2.3) * sin(vSurfXZ.x * 0.63 - fk);
            foam += band * lace * (1.0 - ph) * smoothstep(0.0, 0.15, ph);
          }
          float edge = smoothstep(${(SHORE_Z - 1.5).toFixed(1)}, ${(SHORE_Z + 1).toFixed(1)}, vSurfXZ.y) * (1.0 - smoothstep(${(SHORE_Z + 11).toFixed(1)}, ${(SHORE_Z + 13.5).toFixed(1)}, vSurfXZ.y));
          diffuseColor.a *= clamp(foam * 1.4, 0.0, 0.9) * edge;
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'surf';
  group.add(new THREE.Mesh(geo, mat));
  return time;
}

/** Tufts of marram grass on the dunes between the boardwalk and the huts, and along the town side. */
function duneGrass(group: THREE.Group, q: VenueContext['q']) {
  const r = rng(37);
  const pos: number[] = [], nrm: number[] = [];
  const clumps = q === 'low' ? 70 : q === 'medium' ? 140 : 220;
  const blades = q === 'low' ? 7 : 11;
  const up = V(0, 1, 0);
  let placed = 0, guard = 0;
  while (placed < clumps && guard++ < 5000) {
    const x = (r() - 0.5) * 220, z = WALK.z1 + 0.8 + r() * r() * 9;
    if (Math.abs(x - PIER.x) < PIER.w / 2 + 1 || Math.abs(x) < 3) continue;
    if (HUTS.some((hx) => Math.abs(x - hx) < 1.6) && Math.abs(z - HUT_Z) < 2.2) continue;
    placed++;
    const size = 0.5 + r() * 0.45;
    for (let i = 0; i < blades; i++) {
      const a = r() * Math.PI * 2, lean = 0.2 + r() * 0.5;
      const base = V(x + Math.cos(a) * 0.08, 0.02, z + Math.sin(a) * 0.08);
      const dir = V(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean));
      const tip = base.clone().addScaledVector(dir, size * (0.7 + r() * 0.5));
      const side = new THREE.Vector3().crossVectors(dir, up).normalize().multiplyScalar(0.012);
      if (side.lengthSq() < 1e-8) side.set(0.012, 0, 0);
      const n = new THREE.Vector3().crossVectors(side, dir).normalize();
      for (const p of [base.clone().sub(side), base.clone().add(side), tip]) {
        pos.push(p.x, p.y, p.z);
        nrm.push(n.x * 0.4, 0.9, n.z * 0.4);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const nn = new Float32Array(nrm);
  for (let i = 0; i < nn.length; i += 3) {
    const l = Math.hypot(nn[i], nn[i + 1], nn[i + 2]);
    nn[i] /= l;
    nn[i + 1] /= l;
    nn[i + 2] /= l;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
  group.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x9c9a5c, roughness: 0.85, side: THREE.DoubleSide })));
}

/** Striped umbrellas and towels on the sand, clear of the court axis; returns where they stand. */
function beachUmbrellas(group: THREE.Group, q: VenueContext['q']): [number, number][] {
  const r = rng(53);
  const palettes = [[0xd2463c, 0xf2ede2], [0x2f6fb0, 0xf2ede2], [0xf0b830, 0xf2ede2], [0x2f8a6e, 0xf2d27a]];
  const canopies: THREE.BufferGeometry[] = [], poles: THREE.BufferGeometry[] = [], towels: THREE.BufferGeometry[] = [];
  const spots: [number, number][] = [];
  const count = q === 'low' ? 10 : 18;
  let guard = 0;
  while (spots.length < count && guard++ < 500) {
    const x = (r() - 0.5) * 110, z = 25 + r() * 17;
    if (Math.abs(x) < 8 || Math.abs(x - PIER.x) < 6 || Math.hypot(x - TOWER.x, z - TOWER.z) < 4 || spots.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 4)) continue;
    spots.push([x, z]);
    const tilt = (r() - 0.5) * 0.3;
    const pal = palettes[spots.length % palettes.length].map((c) => new THREE.Color(c));
    const canopy = angleStripes(new THREE.ConeGeometry(1.15, 0.42, 12, 1, true), pal, 12).rotateZ(tilt).translate(x + 2 * Math.sin(-tilt), 2.05, z);
    canopies.push(canopy);
    poles.push(rod(V(x, 0, z), V(x + 2.2 * Math.sin(-tilt), 2.2, z), 0.022, 5).toNonIndexed());
    const towel = new THREE.PlaneGeometry(0.8, 1.7).rotateX(-Math.PI / 2).rotateY(r() * 0.6 - 0.3).translate(x + 0.9, 0.035, z + 0.5).toNonIndexed();
    const tc = new THREE.Color(pal[0]).lerp(new THREE.Color(0xffffff), 0.2);
    towel.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: 6 }, () => [tc.r, tc.g, tc.b]).flat(), 3));
    towel.deleteAttribute('uv');
    towels.push(towel);
  }
  const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  group.add(new THREE.Mesh(mergeGeometries([...canopies, ...towels])!, vc));
  group.add(new THREE.Mesh(mergeGeometries(poles)!, new THREE.MeshStandardMaterial({ color: 0xd8d4cc, roughness: 0.5, metalness: 0.4 })));
  return spots;
}

/** Low coastal hills inland and along the shore both ways; seaward the ring dips below the water. */
function coast(group: THREE.Group, q: VenueContext['q']) {
  const sandy = new THREE.Color(0xc8b48e), scrub = new THREE.Color(0x5c6634), dark = new THREE.Color(0x34422a);
  horizonRing(group, {
    r0: 125,
    r1: 400,
    segments: q === 'low' ? 200 : 400,
    rings: 9,
    height: (u, t) => {
      const a = u * Math.PI * 2, r = 125 + 275 * t;
      const z = Math.sin(a) * r;
      if (z > SHORE_Z - 4) return -1.5;
      const land = Math.min(1, (SHORE_Z - 4 - z) / 60);
      return Math.max(0, (4 + 26 * fbm(u * 6, 0.3, 6, 4, 141)) * Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.5) * land) - 0.3;
    },
    color: (u, t, y, out) => {
      const z = Math.sin(u * Math.PI * 2) * (125 + 275 * t);
      out.copy(scrub).lerp(dark, Math.min(1, y / 22)).lerp(sandy, Math.min(1, Math.max(0, (z + 10) / 40)));
    },
  });
}

/** Coastal pines behind the town and at the ends of the boardwalk. */
function trees(q: VenueContext['q']): TreePlacement[] {
  const out: TreePlacement[] = [];
  const r = rng(71);
  const count = q === 'low' ? 16 : 34;
  let guard = 0;
  while (out.length < count && guard++ < 3000) {
    const x = (r() - 0.5) * 160, z = -18 - r() * 50;
    if (Math.abs(x) < 9 && z > -45) continue;
    if (Math.abs(z + 31) < 7 && Math.abs(x) < 60) continue;
    out.push({ x, z, scale: 0.9 + r() * 0.6, rot: r() * Math.PI * 2, species: 'pine', seed: 400 + out.length });
  }
  return out;
}
