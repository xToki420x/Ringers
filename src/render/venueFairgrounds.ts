import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { boardFence, Bunting, lampPost, place, roundBale, squareBale, StringLights, windowUnit } from './props';
import { bannerTexture, fbm, hash } from './textures';
import { Forest, type TreePlacement } from './trees';
import { Batch, beam, box, buildGround, contactShadows, gableRoof, gambrelLine, gambrelShell, horizonRing, mapped, propMaterial, ribbon, rng, rod, roofOnLine, type VenueContext, type VenueScene } from './venueKit';
import { Crowd, type Seat } from './venueStands';
import { awningTexture, corrugatedMaps, edgeFade, glowTexture, gravelMaps, plankMaps, shingleMaps, strawMaps } from './venueTextures';

/**
 * The county fairgrounds: three courts on the fair's lawn between a
 * covered wooden grandstand with a modest crowd and a show pen, under
 * strings of pennant bunting. Beyond: a big red gambrel barn and the
 * livestock sheds, hay bales everywhere, a row of game booths and a food
 * stand on the midway, a striped exhibition tent, and the Ferris wheel
 * turning in the distance (its bulbs, the booths' festoons and the lamps
 * light up at night). Farmland rolls away to the horizon.
 */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Covered grandstand west of the courts: front row x, length along z. */
const STAND = { x: -8.6, z: 0, len: 12, rows: 5, step: 0.72, rise: 0.4 };
/** Big barn (gable end toward the courts) and livestock shed. */
const BARN = { x: 33, z: 7, w: 11, len: 16, wall: 4.2, ridge: 9.4 };
const SHED = { x: 4, z: -33, w: 7, len: 24 };
/** Show pen between the courts and the barns. */
const PEN = { x0: 15, x1: 24, z0: -9, z1: 4 };
const FOOD = { x: 11.5, z: -13.5, rot: Math.PI * 0.2 };
/** Midway booths in a row behind the north end, facing the courts. */
const MIDWAY_Z = 30;
const WHEEL = { x: -34, z: 74, hub: 13.5, r: 11.5 };
const TENT = { x: 34, z: 44, r: 9 };
/** Dirt paths of the midway. */
const PATHS: [number, number][][] = [
  [[-70, MIDWAY_Z - 3.4], [-20, MIDWAY_Z - 3.6], [20, MIDWAY_Z - 3.2], [70, MIDWAY_Z - 3.6]],
  [[14, -60], [13, -24], [12.6, -10], [12.2, 10], [12.6, MIDWAY_Z - 3.4]],
];

export function buildFairgrounds(ctx: VenueContext): VenueScene {
  const { q } = ctx;
  const group = new THREE.Group();
  const grass = buildGround(ctx, 'park', group, {
    blocked: (x, z) => pathDistance(x, z) < 1.2 || (x < STAND.x + 0.4 && x > STAND.x - 5 && Math.abs(z - STAND.z) < STAND.len / 2 + 0.5),
  });

  const m = {
    stand: mapped(plankMaps(q, 5), { color: 0x9aa58c, roughness: 0.85 }),
    seat: mapped(plankMaps(q, 3), { color: 0xc4b39c, roughness: 0.8 }),
    green: propMaterial({ color: 0x2f5a3a, roughness: 0.6 }),
    barn: mapped(plankMaps(q, 6), { color: 0xa8453a, roughness: 0.85 }),
    trim: propMaterial({ color: 0xece8de, roughness: 0.6 }),
    tin: mapped(corrugatedMaps(q), { color: 0xa9aeb2, roughness: 0.5, metalness: 0.6, normal: 1.2 }),
    redTin: mapped(corrugatedMaps(q), { color: 0x8c3a30, roughness: 0.6, metalness: 0.3, normal: 1.2 }),
    roof: mapped(shingleMaps(q), { color: 0x5a5550, roughness: 0.9, normal: 1.2 }),
    fence: mapped(plankMaps(q, 2), { color: 0xe6e2d8, roughness: 0.75 }),
    straw: mapped(strawMaps(q), { roughness: 0.95, normal: 1.4 }),
    twine: propMaterial({ color: 0x3d3324, roughness: 0.9 }),
    booth: mapped(plankMaps(q, 7), { color: 0xd8cdb8, roughness: 0.8 }),
    steel: propMaterial({ color: 0xe9e9e4, roughness: 0.45, metalness: 0.35 }),
    iron: propMaterial({ color: 0x1d2420, roughness: 0.45, metalness: 0.5 }),
    glass: propMaterial({ color: 0x141b20, roughness: 0.05, metalness: 0.2, envMapIntensity: 1.5 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xe9e4d8 }),
  };
  const b = new Batch();
  const seats: Seat[] = [];
  grandstand(b, m, seats, q);
  barn(b, m);
  livestockShed(b, m);
  showPen(b, m);
  bales(b, m, seats);
  const lampGlass: THREE.BufferGeometry[] = [];
  const glowAt: THREE.Vector3[] = [];
  for (const [x, z] of [[14.2, -22], [14.2, -5], [13.8, 9], [-14, MIDWAY_Z - 5.6], [4, MIDWAY_Z - 5.6], [24, MIDWAY_Z - 5.6]]) {
    const lp = lampPost(3.8);
    b.add(m.iron, place(lp.metal, x, z));
    lampGlass.push(...place(lp.lamp, x, z));
    glowAt.push(lp.light.add(V(x, 0, z)));
  }
  b.add(m.lamp, lampGlass);

  // Food stand by the courts and game booths along the midway, each with a festoon over its awning.
  const festoons: { a: THREE.Vector3; b: THREE.Vector3; sag: number }[] = [];
  const booths: [number, number, number, string, string, string[]][] = [
    [FOOD.x, FOOD.z, FOOD.rot, '#b8201c', '#f4efe2', ['CORN DOGS', 'LEMONADE · FUNNEL CAKES']],
    [-21, MIDWAY_Z, Math.PI, '#1f5aa6', '#f4efe2', ['RING TOSS']],
    [-14.5, MIDWAY_Z + 0.3, Math.PI, '#e2a21a', '#b8201c', ['BALLOON DARTS']],
    [-7.5, MIDWAY_Z, Math.PI, '#2f7a3a', '#f4efe2', ['DUCK POND']],
    [7.5, MIDWAY_Z + 0.2, Math.PI, '#b8201c', '#f4efe2', ['HIGH STRIKER']],
    [14.5, MIDWAY_Z, Math.PI, '#6a2a86', '#f2d04e', ['KETTLE CORN']],
    [21.5, MIDWAY_Z + 0.3, Math.PI, '#1f5aa6', '#f2d04e', ['SNOW CONES']],
  ];
  const signs: THREE.Mesh[] = [];
  for (const [x, z, rot, a, c, text] of booths) {
    signs.push(booth(b, m, group, x, z, rot, awningTexture(a, c, 10), text, a, festoons));
  }
  b.build(group);

  const dirt = new THREE.MeshStandardMaterial(dirtParams(q));
  for (const path of PATHS) {
    const mesh = new THREE.Mesh(ribbon(path, 3.4), dirt);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const lights = new StringLights(festoons, q === 'low' ? 0.6 : 0.4, m.iron, glowTexture());
  group.add(lights.object);
  const glows = new THREE.Points(
    new THREE.BufferGeometry().setFromPoints(glowAt),
    new THREE.PointsMaterial({ map: glowTexture(), color: 0xffd9a0, size: 1.6, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  glows.visible = false;
  group.add(glows);

  // Pennant bunting down the east side and across both ends; the west strands tie off on the grandstand roof.
  const roofFront = STAND.x + 0.35;
  const bunting = new Bunting(
    [
      { a: V(8.3, 4.2, -12.6), b: V(8.3, 4.2, 0), sag: 0.6 },
      { a: V(8.3, 4.2, 0), b: V(8.3, 4.2, 12.6), sag: 0.6 },
      { a: V(-8.3, 4.2, -12.6), b: V(8.3, 4.2, -12.6), sag: 0.7 },
      { a: V(-8.3, 4.2, 12.6), b: V(8.3, 4.2, 12.6), sag: 0.7 },
      { a: V(-8.3, 4.2, -12.6), b: V(roofFront, 3.55, -STAND.len / 2), sag: 0.25 },
      { a: V(-8.3, 4.2, 12.6), b: V(roofFront, 3.55, STAND.len / 2), sag: 0.25 },
    ],
    [0xc8202a, 0xf2f0e8, 0x1f4fa8, 0xf2c230, 0x2f8a3e],
    m.twine,
  );
  group.add(bunting.object);
  const poles = new Batch();
  for (const [x, z] of [[8.3, -12.6], [8.3, 0], [8.3, 12.6], [-8.3, -12.6], [-8.3, 12.6]]) poles.add(m.stand, rod(V(x, 0, z), V(x, 4.35, z), 0.07, 8), 1, true);
  poles.build(group);

  const crowd = new Crowd(group, seats, ctx.crowdBody);
  const wheel = ferrisWheel(group, m, q);
  tent(group);
  farmland(group, q);
  const forest = new Forest(trees(q), q);
  group.add(forest.object);

  contactShadows(group, [
    [STAND.x - 2.2, STAND.z, 5.6, STAND.len + 1.2, 0, 0.55],
    [BARN.x, BARN.z, BARN.len + 1.6, BARN.w + 1.6, 0, 0.6],
    [SHED.x, SHED.z, SHED.len + 1.2, SHED.w + 1.2, 0, 0.55],
    ...booths.map(([x, z, rot]): [number, number, number, number, number, number] => [x, z, 4.2, 3.2, rot, 0.5]),
  ]);

  return {
    group,
    scoreboards: [],
    crowd,
    setLighting({ night }) {
      lights.setNight(night);
      wheel.setNight(night);
      glows.visible = night;
      if (night) m.lamp.color.setRGB(6, 5, 3.4);
      else m.lamp.color.set(0xe9e4d8);
      m.glass.emissive.set(night ? 0xffb35c : 0x000000);
      m.glass.emissiveIntensity = night ? 0.9 : 0;
      // Signs are lit from below their awnings at night.
      for (const s of signs) (s.material as THREE.MeshStandardMaterial).emissiveIntensity = night ? 0.55 : 0;
    },
    update(dt, time) {
      crowd.update(dt, time);
      grass.update(time);
      forest.update(time);
      bunting.update(time);
      wheel.update(time);
    },
  };
}

type Mats = Record<'stand' | 'seat' | 'green' | 'barn' | 'trim' | 'tin' | 'redTin' | 'roof' | 'fence' | 'straw' | 'twine' | 'booth' | 'steel' | 'iron' | 'glass', THREE.MeshStandardMaterial>;

/** Distance from (x, z) to the nearest midway path centreline. */
function pathDistance(x: number, z: number): number {
  let best = Infinity;
  for (const path of PATHS)
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, az] = path[i], [bx, bz] = path[i + 1];
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  return best;
}

/** Packed dirt for the midway paths (gravel maps, browned), feathered at the edges. */
function dirtParams(q: VenueContext['q']): THREE.MeshStandardMaterialParameters {
  const gravel = gravelMaps(q);
  const map = gravel.map.clone();
  map.repeat.set(0.45, 1);
  map.needsUpdate = true;
  return { map, color: 0x9a7a5a, roughness: 1, alphaMap: edgeFade(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 };
}

/**
 * Covered wooden grandstand facing the courts: stepped plank seats and
 * footboards on a timber frame, boarded back and ends, and a tin shed roof
 * on posts. Adds its seats (most of them taken) to `seats`.
 */
function grandstand(b: Batch, m: Mats, seats: Seat[], q: VenueContext['q']) {
  const { x, z, len, rows, step, rise } = STAND;
  const back = x - (rows - 1) * step - 0.55;
  const r = rng(13);
  const perRow = q === 'low' ? 9 : 15;
  for (let k = 0; k < rows; k++) {
    const sx = x - k * step, y = 0.45 + k * rise;
    b.add(m.seat, box(0.34, 0.05, len, sx, y, z), 1);
    b.add(m.seat, box(0.3, 0.04, len, sx + 0.33, y - 0.43, z), 1);
    b.add(m.stand, box(0.04, rise, len, sx + 0.18, y - 0.43 + rise / 2 - 0.02, z), 1, true);
    for (let i = 0; i < perRow; i++) {
      if (r() < 0.38) continue;
      seats.push({ x: sx, y, z: z - len / 2 + (len * (i + 0.5)) / perRow + (r() - 0.5) * 0.2, facing: Math.PI / 2 + (r() - 0.5) * 0.3, stand: 0 });
    }
  }
  // Frame: stringers under the seats and posts down to the ground.
  for (let i = 0; i <= 4; i++) {
    const pz = z - len / 2 + (len * i) / 4;
    b.add(m.stand, beam(V(x + 0.2, 0.0, pz), V(x - (rows - 1) * step, 0.45 + (rows - 1) * rise, pz), 0.1, 0.2), 1);
    for (let k = 0; k < rows; k += 2) b.add(m.stand, box(0.1, 0.42 + k * rise, 0.1, x - k * step, (0.42 + k * rise) / 2, pz), 1, true);
  }
  const top = 0.45 + rows * rise;
  const roofBack = top + 1.9, roofFront = 3.55;
  // Boarded back wall and ends.
  b.add(m.stand, box(0.06, roofBack, len, back, roofBack / 2, z), 1.2, true);
  for (const s of [-1, 1]) {
    const end = new THREE.Shape([new THREE.Vector2(back, 0), new THREE.Vector2(x + 0.3, 0), new THREE.Vector2(x + 0.3, 0.9), new THREE.Vector2(back, top + 0.6)]);
    b.add(m.stand, new THREE.ExtrudeGeometry(end, { depth: 0.05, bevelEnabled: false }).translate(0, 0, z + s * (len / 2 + 0.03) - 0.025), 1.2, true);
  }
  // Front roof posts and the tin roof sloping down toward the courts.
  for (let i = 0; i <= 3; i++) b.add(m.green, box(0.14, roofFront, 0.14, x + 0.35, roofFront / 2, z - len / 2 + (len * i) / 3));
  const slope = Math.atan2(roofBack - roofFront, x + 0.35 - back);
  const run = Math.hypot(roofBack - roofFront, x + 0.35 - back) + 0.9;
  b.add(m.tin, box(run, 0.05, len + 0.6, 0, 0, 0).rotateZ(-slope).translate((x + 0.35 + back) / 2 + 0.35, (roofFront + roofBack) / 2 + 0.06, z), 1.4, true);
  b.add(m.green, box(0.1, 0.25, len + 0.6, x + 0.75, roofFront - 0.05, z));
}

/** Big red gambrel barn, gable end to the courts: white trim, X-braced sliding doors, a hayloft door with a hay hood and windows down the sides. */
function barn(b: Batch, m: Mats) {
  const { x, z, w, len, wall, ridge } = BARN;
  b.add(m.barn, gambrelShell(w, len, wall, ridge, x, z), 1.3, true);
  b.add(m.roof, roofOnLine(gambrelLine(w, wall, ridge), len, x, z, { eave: 0.45, rake: 0.4, t: 0.14 }), 1.1, true);
  b.add(m.trim, box(len + 0.1, 0.5, w + 0.1, x, 0.25, z), 2);
  const fx = x - len / 2 - 0.04;
  // Sliding doors with white frames and X braces.
  for (const s of [-1, 1]) {
    const dz = z + s * 1.4;
    b.add(m.barn, box(0.06, 3.3, 2.6, fx, 1.65, dz), 1.3, true);
    b.add(m.trim, [box(0.08, 3.4, 0.14, fx - 0.03, 1.7, dz - 1.3), box(0.08, 3.4, 0.14, fx - 0.03, 1.7, dz + 1.3), box(0.08, 0.14, 2.74, fx - 0.03, 3.33, dz), box(0.08, 0.14, 2.74, fx - 0.03, 0.07, dz)]);
    b.add(m.trim, [beam(V(fx - 0.04, 0.12, dz - 1.2), V(fx - 0.04, 3.28, dz + 1.2), 0.1, 0.06), beam(V(fx - 0.04, 0.12, dz + 1.2), V(fx - 0.04, 3.28, dz - 1.2), 0.1, 0.06)]);
  }
  b.add(m.iron, box(0.08, 0.1, 6.4, fx - 0.08, 3.45, z));
  // Hayloft door and hood.
  b.add(m.barn, box(0.06, 1.8, 1.6, fx, wall + 1.4, z), 1.3, true);
  b.add(m.trim, [box(0.08, 1.9, 0.12, fx - 0.03, wall + 1.4, z - 0.82), box(0.08, 1.9, 0.12, fx - 0.03, wall + 1.4, z + 0.82), beam(V(fx - 0.04, wall + 0.55, z - 0.75), V(fx - 0.04, wall + 2.25, z + 0.75), 0.1, 0.06)]);
  b.add(m.roof, box(1.6, 0.1, 2.2, fx - 0.7, ridge - 0.5, z), 1.1, true);
  // Trim along the gable.
  const line = gambrelLine(w, wall, ridge);
  for (let i = 0; i + 1 < line.length; i++) b.add(m.trim, beam(V(fx - 0.05, line[i][1], z - line[i][0]), V(fx - 0.05, line[i + 1][1], z - line[i + 1][0]), 0.18, 0.06));
  for (const s of [-1, 1])
    for (let k = -2; k <= 2; k++) {
      const u = windowUnit(0.8, 0.8);
      b.add(m.trim, place(u.trim, x + k * 3, z + s * (w / 2), s > 0 ? 0 : Math.PI, 2.4));
      b.add(m.glass, place(u.glass, x + k * 3, z + s * (w / 2), s > 0 ? 0 : Math.PI, 2.4));
    }
}

/** Long, open-fronted livestock shed: timber posts, low gable tin roof, pens of white boards and straw on the floor. */
function livestockShed(b: Batch, m: Mats) {
  const { x, z, w, len } = SHED;
  const eave = 2.5, ridge = 3.8;
  for (let i = 0; i <= 7; i++) {
    const px = x - len / 2 + (len * i) / 7;
    for (const s of [-1, 1]) b.add(m.stand, box(0.16, eave, 0.16, px, eave / 2, z + s * (w / 2 - 0.1)), 1, true);
    if (i < 7) b.add(m.fence, boardFence(px + 0.1, z - w / 2 + 0.3, px + 0.1, z + w / 2 - 0.3, 1.1, 2), 1, true);
  }
  b.add(m.stand, box(len, 2.2, 0.05, x, 1.1, z - w / 2 + 0.05), 1.2, true);
  b.add(m.redTin, gableRoof(w, len, eave, ridge, x, z, { eave: 0.5, rake: 0.3, t: 0.06 }), 1.4, true);
  b.add(m.straw, box(len - 0.4, 0.04, w - 0.6, x, 0.02, z), 1.5);
}

/** Show pen: a white three-board fence around a raked dirt ring, with a gate gap toward the courts. */
function showPen(b: Batch, m: Mats) {
  const { x0, x1, z0, z1 } = PEN;
  b.add(m.fence, [
    ...boardFence(x0, z0, x1, z0),
    ...boardFence(x1, z0, x1, z1),
    ...boardFence(x1, z1, x0, z1),
    ...boardFence(x0, z1, x0, (z0 + z1) / 2 + 1.6),
    ...boardFence(x0, (z0 + z1) / 2 - 1.6, x0, z0),
  ], 1, true);
}

/** Hay everywhere: square-bale seats with spectators by the east bunting, stacks by the grandstand, round bales by the barn. */
function bales(b: Batch, m: Mats, seats: Seat[]) {
  const sq = (x: number, z: number, rot: number, y = 0) => {
    const s = squareBale();
    b.add(m.straw, place(s.straw, x, z, rot, y), 0.9);
    b.add(m.twine, place(s.twine, x, z, rot, y));
  };
  // A row of bale seats along the east side, a few people on them.
  for (let i = 0; i < 5; i++) {
    const z = -4.2 + i * 1.75;
    sq(9.6, z, Math.PI / 2 + (i % 2 ? 0.05 : -0.04));
    sq(9.6, z + 0.92, Math.PI / 2 + (i % 2 ? -0.03 : 0.04));
    if (i !== 2) seats.push({ x: 9.6, y: 0.37, z: z + 0.46, facing: -Math.PI / 2, stand: 1 });
  }
  // Stepped stacks at the grandstand's ends.
  for (const s of [-1, 1])
    for (let k = 0; k < 3; k++)
      for (let j = 0; j < 3 - k; j++) sq(-9.1 - j * 0.5 - k * 0.25, s * (STAND.len / 2 + 1.6), 0.02 * j, k * 0.36);
  // Round bales by the barn and the shed.
  for (const [x, z, rot] of [[23.5, 15.5, 0.3], [25.2, 16.2, 0.1], [24.2, 17.8, 1.4], [18.5, -30, 1.2], [19.9, -31.6, 0.9], [-12, -31, 0.4]] as const) b.add(m.straw, place(roundBale(), x, z, rot), 1);
}

/**
 * A fair booth (local front +z): boarded back and sides, a counter, a
 * striped awning sloping out over the front with a festoon of bulbs, and a
 * painted sign on top (its own mesh, returned, so it can glow at night).
 */
function booth(b: Batch, m: Mats, group: THREE.Group, x: number, z: number, rot: number, awning: THREE.Texture, text: string[], signBg: string, festoons: { a: THREE.Vector3; b: THREE.Vector3; sag: number }[]): THREE.Mesh {
  const W = 3.6, D = 2.4, H = 2.5;
  const to = <T extends THREE.BufferGeometry | THREE.BufferGeometry[]>(g: T) => place(g, x, z, rot);
  b.add(m.booth, to([box(W, H, 0.06, 0, H / 2, -D / 2), box(0.06, H, D, -W / 2, H / 2, 0), box(0.06, H, D, W / 2, H / 2, 0)]), 1.2, true);
  b.add(m.booth, to(box(W, 1.0, 0.45, 0, 0.5, D / 2 - 0.22)), 1.2, true);
  b.add(m.trim, to([box(W + 0.1, 0.05, 0.55, 0, 1.02, D / 2 - 0.22), box(W + 0.2, 0.1, D + 0.2, 0, H + 0.05, 0)]));
  for (const s of [-1, 1]) b.add(m.trim, to(box(0.1, H, 0.1, s * (W / 2 - 0.03), H / 2, D / 2 - 0.03)));
  // Awning: a striped canvas slab out over the front.
  const mat = propMaterial({ map: awning, roughness: 0.9, ao: 1 });
  b.add(mat, to(new THREE.BoxGeometry(W + 0.3, 0.025, 1.3).rotateX(0.32).translate(0, H - 0.2, D / 2 + 0.6)));
  const lip = new THREE.Vector3(0, H - 0.42, D / 2 + 1.22);
  const ends = [-1, 1].map((s) => lip.clone().setX((s * (W + 0.2)) / 2).applyAxisAngle(V(0, 1, 0), rot).add(V(x, 0, z)));
  festoons.push({ a: ends[0], b: ends[1], sag: 0.12 });
  // Sign board on the roof.
  const tex = bannerTexture(text, signBg, '#fbf3dc', 1024, 256, '#fbf3dc');
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(W, 0.9), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.8 }));
  sign.position.set(0, H + 0.55, D / 2 - 0.1).applyAxisAngle(V(0, 1, 0), rot).add(V(x, 0, z));
  sign.rotation.y = rot;
  group.add(sign);
  b.add(m.booth, to(box(W, 0.95, 0.05, 0, H + 0.55, D / 2 - 0.14)), 1.2, true);
  return sign;
}

/**
 * The Ferris wheel: twin white rims on spokes, turning slowly on an
 * A-frame, with gondolas that stay level as it turns and rings of bulbs
 * that light up after dark.
 */
function ferrisWheel(group: THREE.Group, m: Mats, q: VenueContext['q']): { update(time: number): void; setNight(n: boolean): void } {
  const { x, z, hub, r: R } = WHEEL;
  const root = new THREE.Group();
  root.position.set(x, hub, z);
  // Face the courts.
  root.rotation.y = Math.atan2(-x, -z);
  group.add(root);
  const rotor = new THREE.Group();
  root.add(rotor);
  const frame = new Batch();
  const N = 16, half = 0.85;
  const rimPts = (zz: number, rr: number, n: number) => Array.from({ length: n }, (_, i) => V(Math.cos((i / n) * Math.PI * 2) * rr, Math.sin((i / n) * Math.PI * 2) * rr, zz));
  for (const s of [-1, 1]) {
    const rim = rimPts(s * half, R, N * 2), inner = rimPts(s * half, R * 0.42, N);
    rim.forEach((p, i) => frame.add(m.steel, rod(p, rim[(i + 1) % rim.length], 0.11, 6)));
    inner.forEach((p, i) => frame.add(m.steel, rod(p, inner[(i + 1) % inner.length], 0.07, 5)));
    for (let i = 0; i < N; i++) frame.add(m.steel, rod(V(0, 0, s * 0.5), rim[i * 2], 0.055, 5));
  }
  const pivots = rimPts(0, R, N);
  for (const p of pivots) frame.add(m.steel, rod(p.clone().setZ(-half - 0.1), p.clone().setZ(half + 0.1), 0.06, 6));
  frame.add(m.steel, new THREE.CylinderGeometry(0.55, 0.55, 1.4, 14).rotateX(Math.PI / 2));
  frame.build(rotor);
  const legs = new Batch();
  for (const s of [-1, 1]) for (const f of [-1, 1]) legs.add(m.steel, rod(V(f * 5.2, -hub, s * 2.6), V(0, 0, s * 0.75), 0.16, 8));
  for (const s of [-1, 1]) legs.add(m.steel, rod(V(-3.4, -hub * 0.62, s * 1.9), V(3.4, -hub * 0.62, s * 1.9), 0.08, 6));
  legs.add(m.iron, box(12, 0.4, 6.4, 0, -hub + 0.2, 0));
  legs.build(root);
  // Gondolas: open tubs under little canopies, kept level.
  const tub = [
    new THREE.BoxGeometry(1.3, 0.62, 0.95).translate(0, -1.45, 0),
    new THREE.BoxGeometry(1.45, 0.07, 1.05).translate(0, -0.42, 0),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => rod(V(sx * 0.6, -1.15, sz * 0.42), V(sx * 0.6, -0.42, sz * 0.42), 0.02, 4))),
    rod(V(0, 0, 0), V(0, -0.42, 0), 0.03, 4),
  ];
  const gondolas = new THREE.InstancedMesh(mergeGeometries(tub.map((g) => g.toNonIndexed()))!, propMaterial({ roughness: 0.5, metalness: 0.2, ao: 1 }), N);
  const palette = [0xc8202a, 0xf2c230, 0x1f5aa6, 0x2f8a3e, 0xe0701c, 0x1aa2a0];
  for (let i = 0; i < N; i++) gondolas.setColorAt(i, new THREE.Color(palette[i % palette.length]));
  root.add(gondolas);
  // Bulbs along the spokes and rims, for night.
  const bulbPos: number[] = [], bulbCol: number[] = [];
  const warm = new THREE.Color(1, 0.8, 0.5), colours = [new THREE.Color(1, 0.25, 0.2), new THREE.Color(0.3, 0.5, 1), new THREE.Color(1, 0.85, 0.2)];
  const step = q === 'low' ? 1.6 : 0.9;
  for (const s of [-1, 1])
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      for (let d = 1.2; d <= R; d += step) {
        bulbPos.push(Math.cos(a) * d, Math.sin(a) * d, s * (half + 0.12));
        const c = d > R - step ? colours[i % 3] : warm;
        bulbCol.push(c.r, c.g, c.b);
      }
    }
  const bulbGeo = new THREE.BufferGeometry();
  bulbGeo.setAttribute('position', new THREE.Float32BufferAttribute(bulbPos, 3));
  bulbGeo.setAttribute('color', new THREE.Float32BufferAttribute(bulbCol, 3));
  const bulbs = new THREE.Points(bulbGeo, new THREE.PointsMaterial({ map: glowTexture(), vertexColors: true, size: 0.9, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  bulbs.visible = false;
  rotor.add(bulbs);
  const mat = new THREE.Matrix4();
  const turn = (angle: number) => {
    rotor.rotation.z = angle;
    pivots.forEach((p, i) => {
      const a = angle + (i / N) * Math.PI * 2;
      gondolas.setMatrixAt(i, mat.makeTranslation(Math.cos(a) * p.length(), Math.sin(a) * p.length(), 0));
    });
    gondolas.instanceMatrix.needsUpdate = true;
  };
  turn(0);
  gondolas.computeBoundingSphere();
  gondolas.boundingSphere!.radius = R + 3;
  return {
    update: (time) => turn(time * 0.05),
    setNight(n) {
      bulbs.visible = n;
    },
  };
}

/** Big-top exhibition tent: red and white striped walls and roof on a centre pole with a pennant. */
function tent(group: THREE.Group) {
  const { x, z, r } = TENT;
  const wall = new THREE.CylinderGeometry(r, r, 3, 32, 1, true).translate(0, 1.5, 0);
  const roof = new THREE.ConeGeometry(r + 0.6, 5.5, 32, 1, true).translate(0, 3 + 2.75 - 0.3, 0);
  const stripes = (g: THREE.BufferGeometry) => {
    const f = g.toNonIndexed();
    const p = f.getAttribute('position');
    const col: number[] = [];
    const red = new THREE.Color(0xb8201c), white = new THREE.Color(0xf2ede2);
    for (let i = 0; i < p.count; i += 3) {
      const cx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, cz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
      const c = Math.floor(((Math.atan2(cz, cx) / (Math.PI * 2) + 1) * 16) % 2) ? red : white;
      for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
    }
    f.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    f.deleteAttribute('uv');
    return f;
  };
  const g = mergeGeometries([stripes(wall), stripes(roof), stripes(new THREE.CylinderGeometry(0.12, 0.12, 2.2, 8).translate(0, 9.2, 0))])!;
  const mesh = new THREE.Mesh(g.translate(x, 0, z), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
  group.add(mesh);
}

/** Rolling farmland to the horizon: a patchwork of green and harvested-gold fields with darker hedgerows on the rises. */
function farmland(group: THREE.Group, q: VenueContext['q']) {
  const greens = [new THREE.Color(0x3c5226), new THREE.Color(0x4e6230), new THREE.Color(0x7a7a3a), new THREE.Color(0x8c7f48), new THREE.Color(0x34481f)];
  const hedge = new THREE.Color(0x1e2c16);
  horizonRing(group, {
    r0: 100,
    r1: 380,
    segments: q === 'low' ? 240 : 480,
    rings: 10,
    height: (u, t) => {
      const swell = 6 + 26 * fbm(u * 7, 0.5, 7, 4, 121);
      return Math.max(0, swell * Math.sin(Math.min(1, t * 1.3) * Math.PI * 0.5) * (1 - 0.3 * t)) - 0.4;
    },
    color: (u, t, y, out) => {
      out.copy(greens[Math.floor(hash(Math.floor(u * 70), Math.floor(t * 5), 122) * greens.length)]);
      out.lerp(hedge, Math.min(1, Math.max(0, (y - 12) / 14)) * 0.7);
    },
  });
}

/** Shade trees round the fairgrounds (clear of the buildings, the midway and the Ferris wheel). */
function trees(q: VenueContext['q']): TreePlacement[] {
  const out: TreePlacement[] = [
    { x: -15, z: -14, scale: 1.5, rot: 0.6, species: 'oak', seed: 3 },
    { x: -16, z: 15, scale: 1.6, rot: 2.1, species: 'maple', seed: 4 },
    { x: 8, z: 24, scale: 1.4, rot: 4.2, species: 'oak', seed: 5 },
  ];
  const r = rng(61);
  const count = q === 'low' ? 24 : q === 'medium' ? 40 : 56;
  let guard = 0;
  while (out.length < count && guard++ < 4000) {
    const a = r() * Math.PI * 2, d = 38 + r() * 55;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.abs(z - MIDWAY_Z) < 7 && Math.abs(x) < 40) continue;
    if (Math.hypot(x - WHEEL.x, z - WHEEL.z) < 18 || Math.hypot(x - TENT.x, z - TENT.z) < 14) continue;
    // Keep the view from the courts to the Ferris wheel and the tent open.
    const toWheel = Math.atan2(WHEEL.x, WHEEL.z), toTent = Math.atan2(TENT.x, TENT.z), a2 = Math.atan2(x, z);
    if ((Math.abs(a2 - toWheel) < 0.3 && d < 85) || (Math.abs(a2 - toTent) < 0.22 && d < 50)) continue;
    if (Math.abs(x - BARN.x) < 14 && Math.abs(z - BARN.z) < 12) continue;
    if (Math.abs(x - SHED.x) < 16 && Math.abs(z - SHED.z) < 8) continue;
    if (pathDistance(x, z) < 4) continue;
    out.push({ x, z, scale: 1.1 + r() * 0.7, rot: r() * Math.PI * 2, species: r() < 0.6 ? 'oak' : 'maple', seed: 300 + out.length });
  }
  return out;
}
