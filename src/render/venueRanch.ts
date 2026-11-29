import * as THREE from 'three';
import type { Lighting } from './environment';
import { place, roundBale, splitRailFence, squareBale, windowUnit } from './props';
import { fbm, hash } from './textures';
import { Forest, type TreePlacement } from './trees';
import { Batch, beam, box, buildGround, contactShadows, gableRoof, gableShell, horizonRing, mapped, propMaterial, ribbon, rng, rod, type VenueContext, type VenueScene } from './venueKit';
import { Crowd, type Seat } from './venueStands';
import { corrugatedMaps, edgeFade, glowTexture, gravelMaps, plankMaps, sidingMaps, strawMaps } from './venueTextures';

/**
 * A high-desert ranch: one court in the dusty yard between a weathered
 * barn, the ranch house and a split-rail corral. Sagebrush, prickly pear
 * and a few junipers dot the dry bunchgrass; a steel windmill turns over
 * its stock tank beside a tin water tank, and red-rock mesas and buttes
 * ring the horizon, their layered cliffs catching the low sun. The barn
 * lamp, the yard light and the house windows glow at night.
 */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const BARN = { x: -24, z: 8, w: 10, len: 14, wall: 4.4, ridge: 7.6 };
const HOUSE = { x: -17, z: -27, w: 8, len: 13, wall: 2.9, ridge: 4.6 };
const CORRAL = { x0: 13, x1: 31, z0: -13, z1: 7 };
const MILL = { x: 21, z: 25, h: 10 };
const TANK = { x: 25.5, z: 29.5 };
/** Fence lines: (ax, az, bx, bz). */
const FENCES: [number, number, number, number][] = [
  [CORRAL.x0, CORRAL.z0, CORRAL.x1, CORRAL.z0],
  [CORRAL.x1, CORRAL.z0, CORRAL.x1, CORRAL.z1],
  [CORRAL.x1, CORRAL.z1, CORRAL.x0, CORRAL.z1],
  [CORRAL.x0, CORRAL.z1, CORRAL.x0, -1],
  [CORRAL.x0, -5, CORRAL.x0, CORRAL.z0],
  [-48, -17, -21, -17],
  [-12, -17, 48, -17],
];
/** The dirt drive from the house past the barn. */
const DRIVE: [number, number][] = [[-30, -60], [-22, -36], [-11, -21], [-11, -6], [-15, 6], [-18.5, 8]];

export function buildRanch(ctx: VenueContext): VenueScene {
  const { q } = ctx;
  const group = new THREE.Group();
  const grass = buildGround(ctx, 'dry', group, {
    blocked: (x, z) => driveDistance(x, z) < 2,
  });

  const m = {
    barn: mapped(plankMaps(q, 6), { color: 0x9a8a7a, roughness: 0.92 }),
    rails: mapped(plankMaps(q, 2), { color: 0x9c907e, roughness: 0.95 }),
    rust: mapped(corrugatedMaps(q), { color: 0x9a6a4a, roughness: 0.75, metalness: 0.35, normal: 1.2 }),
    galv: mapped(corrugatedMaps(q), { color: 0xb4b8ba, roughness: 0.45, metalness: 0.7, normal: 1.2 }),
    siding: mapped(sidingMaps(q), { color: 0xd8cbb0, roughness: 0.8, normal: 0.8 }),
    trim: propMaterial({ color: 0xece4d4, roughness: 0.6 }),
    steel: propMaterial({ color: 0x8e9296, roughness: 0.5, metalness: 0.7 }),
    dark: propMaterial({ color: 0x2a2826, roughness: 0.6, metalness: 0.4 }),
    glass: propMaterial({ color: 0x141b20, roughness: 0.05, metalness: 0.2, envMapIntensity: 1.5 }),
    straw: mapped(strawMaps(q), { roughness: 0.95, normal: 1.4 }),
    sage: propMaterial({ color: 0x6a7458, roughness: 0.95, ao: 0.45, envMapIntensity: 0.5 }),
    cactus: propMaterial({ color: 0x5a6e40, roughness: 0.7, flatShading: true }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xe9e4d8 }),
  };
  const b = new Batch();
  barn(b, m);
  house(b, m);
  FENCES.forEach(([ax, az, bx, bz], i) => b.add(m.rails, splitRailFence(ax, az, bx, bz, i + 1), 1.2));
  windmillTower(b, m);
  tanks(b, m);
  yard(b, m);
  const glowAt = lights(b, m);
  const seats: Seat[] = [];
  // Two hands watching from bales beside the court.
  for (const [z, rot] of [[-1.4, 0.05], [0.4, -0.04]] as const) {
    const s = squareBale();
    b.add(m.straw, place(s.straw, -5.2, z, Math.PI / 2 + rot), 0.9);
    b.add(m.dark, place(s.twine, -5.2, z, Math.PI / 2 + rot));
  }
  seats.push({ x: -5.2, y: 0.37, z: -1.4, facing: Math.PI / 2, stand: 0 }, { x: -5.2, y: 0.37, z: 0.6, facing: Math.PI / 2, stand: 0 });
  desertPlants(b, m, q);
  b.build(group);

  const gravel = gravelMaps(q);
  const dirtMap = gravel.map.clone();
  dirtMap.repeat.set(0.8, 3.4);
  dirtMap.needsUpdate = true;
  const drive = new THREE.Mesh(ribbon(DRIVE, 4.2), new THREE.MeshStandardMaterial({ map: dirtMap, color: 0xb08e6a, roughness: 1, alphaMap: edgeFade(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
  drive.receiveShadow = true;
  group.add(drive);

  const wheel = windmillHead(group, m);
  const crowd = new Crowd(group, seats, ctx.crowdBody);
  const glows = new THREE.Points(
    new THREE.BufferGeometry().setFromPoints(glowAt),
    new THREE.PointsMaterial({ map: glowTexture(), color: 0xffcf90, size: 1.5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  glows.visible = false;
  group.add(glows);
  const mesaLight = mesas(group, q);
  const forest = new Forest(trees(q), q);
  group.add(forest.object);

  contactShadows(group, [
    [BARN.x, BARN.z, BARN.w + 1.6, BARN.len + 1.6, 0, 0.6],
    [HOUSE.x, HOUSE.z + 0.8, HOUSE.len + 1.6, HOUSE.w + 3.2, 0, 0.55],
    [MILL.x, MILL.z, 3.4, 3.4, 0, 0.4],
    [TANK.x, TANK.z, 4.2, 4.2, 0, 0.5],
    [MILL.x - 3, MILL.z - 1, 4.4, 4.4, 0, 0.45],
  ]);

  return {
    group,
    scoreboards: [],
    crowd,
    setLighting(L: Lighting) {
      const n = L.night;
      mesaLight(L);
      glows.visible = n;
      if (n) m.lamp.color.setRGB(6, 4.6, 2.8);
      else m.lamp.color.set(0xe9e4d8);
      m.glass.emissive.set(n ? 0xffa850 : 0x000000);
      m.glass.emissiveIntensity = n ? 0.85 : 0;
    },
    update(dt, time) {
      crowd.update(dt, time);
      grass.update(time);
      forest.update(time);
      wheel.rotation.z = -time * 1.4;
    },
  };
}

type Mats = Record<'barn' | 'rails' | 'rust' | 'galv' | 'siding' | 'trim' | 'steel' | 'dark' | 'glass' | 'straw' | 'sage' | 'cactus', THREE.MeshStandardMaterial> & { lamp: THREE.MeshBasicMaterial };

/** Distance from (x, z) to the drive's centreline. */
function driveDistance(x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < DRIVE.length; i++) {
    const [ax, az] = DRIVE[i], [bx, bz] = DRIVE[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** Weathered board-and-batten barn (doors toward the yard) under a rusted tin roof, with a lean-to on the far side. */
function barn(b: Batch, m: Mats) {
  const { x, z, w, len, wall, ridge } = BARN;
  const rot = Math.PI / 2;
  b.add(m.barn, gableShell(w, len, wall, ridge, x, z, rot), 1.4, true);
  b.add(m.rust, gableRoof(w, len, wall, ridge, x, z, { eave: 0.5, rake: 0.4, t: 0.06, rotY: rot }), 1.6, true);
  // Length runs along z; the doors are on the long east wall, facing the yard.
  const fx = x + w / 2 + 0.04;
  for (const s of [-1, 1]) {
    b.add(m.barn, box(0.06, 3.4, 2.4, fx, 1.7, z + s * 1.25), 1.4, true);
    b.add(m.rails, [beam(V(fx + 0.04, 0.15, z + s * 0.15), V(fx + 0.04, 3.3, z + s * 2.35), 0.12, 0.06), box(0.08, 0.14, 2.4, fx + 0.03, 1.7, z + s * 1.25)], 1.2);
  }
  b.add(m.dark, box(0.08, 0.1, 6, fx + 0.08, 3.5, z));
  b.add(m.barn, box(0.06, 1.3, 1.2, fx, wall + 0.9, z), 1.4, true);
  // Lean-to shed roof on the west side over stacked hay.
  const lx = x - w / 2;
  b.add(m.rust, box(4.2, 0.05, len, 0, 0, 0).rotateZ(0.22).translate(lx - 2, wall - 0.9, z), 1.6, true);
  for (let i = 0; i <= 3; i++) b.add(m.rails, rod(V(lx - 3.9, 0, z - len / 2 + (len * i) / 3), V(lx - 3.9, wall - 1.35, z - len / 2 + (len * i) / 3), 0.09, 7), 1.2);
  for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) {
    const s = squareBale();
    b.add(m.straw, place(s.straw, lx - 1.0 - j * 0.5, z - 3.5 + i * 0.92, Math.PI / 2, k * 0.36), 0.9);
  }
}

/** Single-storey ranch house with a deep front porch facing the yard. */
function house(b: Batch, m: Mats) {
  const { x, z, w, len, wall, ridge } = HOUSE;
  b.add(m.siding, gableShell(w, len, wall, ridge, x, z), 1.4);
  b.add(m.galv, gableRoof(w, len, wall, ridge, x, z, { eave: 0.5, rake: 0.4, t: 0.06 }), 1.6, true);
  b.add(m.trim, box(len + 0.1, 0.4, w + 0.1, x, 0.2, z), 2);
  const front = z + w / 2;
  for (const k of [-4, -1.6, 2.4, 4.6]) {
    const u = windowUnit(1.1, 1.2);
    b.add(m.trim, place(u.trim, x + k, front, 0, 1.55));
    b.add(m.glass, place(u.glass, x + k, front, 0, 1.55));
  }
  b.add(m.rails, box(1.0, 2.05, 0.06, x + 0.4, 1.4, front + 0.02), 1, true);
  // Porch: deck, posts and a shallow roof.
  b.add(m.barn, box(len - 1, 0.1, 2.6, x, 0.35, front + 1.3), 1.2, true);
  for (let i = 0; i <= 4; i++) b.add(m.rails, box(0.14, wall - 0.35, 0.14, x - (len - 1.4) / 2 + ((len - 1.4) * i) / 4, 0.4 + (wall - 0.4) / 2, front + 2.5), 1);
  b.add(m.galv, box(len - 0.6, 0.05, 3, 0, 0, 0).rotateX(0.16).translate(x, wall + 0.05, front + 1.4), 1.6, true);
}

/** The windmill's steel lattice tower, with its pump rod. */
function windmillTower(b: Batch, m: Mats) {
  const { x, z, h } = MILL;
  const at = (s: number, t: number, y: number) => V(x + s * (1.3 - 0.95 * (y / h)), y, z + t * (1.3 - 0.95 * (y / h)));
  const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [s, t] of corners) b.add(m.steel, rod(at(s, t, 0), at(s, t, h), 0.05, 6));
  const levels = 6;
  for (let k = 0; k < levels; k++) {
    const y0 = (k * h) / levels, y1 = ((k + 1) * h) / levels;
    corners.forEach(([s, t], i) => {
      const [s2, t2] = corners[(i + 1) % 4];
      b.add(m.steel, rod(at(s, t, y1), at(s2, t2, y1), 0.025, 4));
      b.add(m.steel, rod(at(s, t, y0), at(s2, t2, y1), 0.015, 4));
    });
  }
  b.add(m.rails, box(1.2, 0.06, 1.2, x, h - 0.5, z), 1);
  b.add(m.steel, rod(V(x, 0.3, z), V(x, h, z), 0.02, 4));
  for (const [s, t] of corners) b.add(m.rails, box(0.4, 0.3, 0.4, at(s, t, 0).x, 0.1, at(s, t, 0).z), 1);
}

/** The windmill's turning wheel of sheet-steel blades on its head, with the tail vane; returns the wheel (it spins about its own z). */
function windmillHead(group: THREE.Group, m: Mats): THREE.Group {
  const head = new THREE.Group();
  head.position.set(MILL.x, MILL.h + 0.35, MILL.z);
  // Into the prevailing wind, which here blows toward the courts.
  head.rotation.y = Math.atan2(-MILL.x, -MILL.z) + 0.5;
  group.add(head);
  const fixed = new Batch();
  fixed.add(m.dark, box(0.3, 0.35, 0.9, 0, 0, 0));
  fixed.add(m.steel, rod(V(0, 0, -0.3), V(0, 0.1, -2.6), 0.03, 5));
  fixed.add(m.steel, box(0.02, 1.0, 1.4, 0, 0.25, -2.9));
  fixed.build(head);
  const wheel = new THREE.Group();
  wheel.position.z = 0.5;
  head.add(wheel);
  const blades = new Batch();
  const n = 18;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    // Each blade is a narrow plate from the inner to the outer ring, pitched to the wind.
    const blade = new THREE.BoxGeometry(0.02, 1.2, 0.26).rotateY(0.6).translate(0, 1.1, 0).rotateZ(a);
    blades.add(m.steel, blade);
  }
  for (const r of [0.5, 1.7]) blades.add(m.steel, new THREE.TorusGeometry(r, 0.025, 4, 36));
  blades.add(m.dark, new THREE.CylinderGeometry(0.12, 0.12, 0.3, 10).rotateX(Math.PI / 2));
  blades.build(wheel);
  return wheel;
}

/** Galvanised stock tank under the windmill (water in it) and a tall tin storage tank. */
function tanks(b: Batch, m: Mats) {
  const sx = MILL.x - 3, sz = MILL.z - 1;
  b.add(m.galv, new THREE.CylinderGeometry(1.8, 1.8, 0.7, 28, 1, true).translate(sx, 0.35, sz), 1.2);
  b.add(m.steel, new THREE.TorusGeometry(1.79, 0.035, 5, 28).rotateX(Math.PI / 2).translate(sx, 0.7, sz));
  b.add(m.dark, new THREE.CircleGeometry(1.78, 28).rotateX(-Math.PI / 2).translate(sx, 0.64, sz));
  b.add(m.steel, rod(V(MILL.x, 0.6, MILL.z), V(sx + 1.4, 0.75, sz + 0.5), 0.04, 6));
  const { x, z } = TANK;
  b.add(m.galv, new THREE.CylinderGeometry(1.7, 1.7, 3.4, 28, 1, true).translate(x, 1.9, z), 1.2, true);
  b.add(m.galv, new THREE.ConeGeometry(1.8, 0.6, 28, 1, true).translate(x, 3.9, z), 1.2);
  b.add(m.rails, box(4, 0.2, 4, x, 0.1, z), 1);
}

/** Yard clutter: round bales by the barn, a wooden water trough in the corral and a wagon wheel leaning on the fence. */
function yard(b: Batch, m: Mats) {
  for (const [x, z, rot] of [[-16.5, 18.5, 0.2], [-15, 20.5, 1.4], [-17.2, 21.2, 0.7]] as const) b.add(m.straw, place(roundBale(), x, z, rot), 1);
  b.add(m.rails, [box(2.4, 0.5, 0.7, 22, 0.25, -6), box(2.4, 0.04, 0.6, 22, 0.45, -6)], 1);
  const wx = CORRAL.x0 - 0.25, wz = 4.2;
  const ring = new THREE.TorusGeometry(0.6, 0.04, 5, 24);
  const spokes = Array.from({ length: 10 }, (_, i) => beam(V(0, 0, 0), V(Math.cos((i / 10) * Math.PI * 2) * 0.58, Math.sin((i / 10) * Math.PI * 2) * 0.58, 0), 0.04, 0.03));
  const hub = new THREE.CylinderGeometry(0.09, 0.09, 0.16, 10).rotateX(Math.PI / 2);
  b.add(m.rails, [ring, ...spokes, hub].map((g) => g.rotateY(Math.PI / 2).rotateZ(0.22).translate(wx, 0.6, wz)), 0.6);
}

/** The barn's gooseneck lamp over the doors, the porch light and a yard light on a pole; returns where their glows sit. */
function lights(b: Batch, m: Mats): THREE.Vector3[] {
  const fx = BARN.x + BARN.w / 2;
  b.add(m.dark, [rod(V(fx, 3.9, BARN.z), V(fx + 0.5, 4.15, BARN.z), 0.025, 5), new THREE.ConeGeometry(0.22, 0.18, 12, 1, true).translate(fx + 0.55, 4.05, BARN.z)]);
  b.add(m.lamp, new THREE.SphereGeometry(0.08, 8, 6).translate(fx + 0.55, 3.98, BARN.z));
  const pz = HOUSE.z + HOUSE.w / 2 + 0.1;
  b.add(m.lamp, new THREE.CylinderGeometry(0.07, 0.06, 0.2, 8).translate(HOUSE.x + 1.3, 2.2, pz));
  const yx = -9, yz = -12;
  b.add(m.rails, rod(V(yx, 0, yz), V(yx, 6, yz), 0.1, 8), 1.2);
  b.add(m.dark, [rod(V(yx, 5.8, yz), V(yx + 0.9, 6.0, yz), 0.025, 5), new THREE.ConeGeometry(0.28, 0.2, 12, 1, true).translate(yx + 0.95, 5.92, yz)]);
  b.add(m.lamp, new THREE.SphereGeometry(0.09, 8, 6).translate(yx + 0.95, 5.84, yz));
  return [V(fx + 0.55, 3.95, BARN.z), V(HOUSE.x + 1.3, 2.2, pz + 0.1), V(yx + 0.95, 5.8, yz)];
}

/**
 * Sagebrush clumps, prickly pear and barrel cactus scattered over the
 * dry grass, clear of the court, the buildings and the drive.
 */
function desertPlants(b: Batch, m: Mats, q: VenueContext['q']) {
  const r = rng(83);
  const sage: THREE.BufferGeometry[] = [], cactus: THREE.BufferGeometry[] = [];
  const count = q === 'low' ? 80 : q === 'medium' ? 140 : 200;
  const tufts = q === 'low' ? 9 : 16;
  const clear = (x: number, z: number) =>
    (Math.abs(x) < 5 && Math.abs(z) < 12.5) ||
    driveDistance(x, z) < 3 ||
    (x > BARN.x - 10 && x < BARN.x + 7 && Math.abs(z - BARN.z) < 10) ||
    (Math.abs(x - HOUSE.x) < 9 && Math.abs(z - HOUSE.z) < 8) ||
    (x > CORRAL.x0 - 1 && x < CORRAL.x1 + 1 && z > CORRAL.z0 - 1 && z < CORRAL.z1 + 1) ||
    Math.hypot(x - MILL.x, z - MILL.z) < 7 ||
    Math.hypot(x - TANK.x, z - TANK.z) < 4 ||
    (Math.abs(x + 5.2) < 1.2 && Math.abs(z) < 2.5);
  let placed = 0, guard = 0;
  while (placed < count && guard++ < 8000) {
    const a = r() * Math.PI * 2, d = 6 + r() * r() * 75;
    const x = Math.cos(a) * d, z = Math.sin(a) * d * 1.2;
    if (clear(x, z)) continue;
    placed++;
    if (r() < 0.86) {
      // Sagebrush: a loose, rounded mound of small silvery tufts on a few woody stems.
      const size = 0.25 + r() * 0.3;
      for (let k = 0; k < tufts; k++) {
        const a2 = r() * Math.PI * 2, rr = Math.sqrt(r()) * size;
        const h = size * (0.2 + 0.7 * (1 - rr / size) * (0.5 + 0.5 * r()));
        sage.push(puffy(new THREE.IcosahedronGeometry(size * (0.26 + r() * 0.14), 0).scale(1, 0.75, 1).rotateY(r() * 3).rotateX(r() * 3).translate(x + Math.cos(a2) * rr, h, z + Math.sin(a2) * rr), V(x, -size * 0.3, z)));
      }
    } else if (r() < 0.7) {
      // Prickly pear: flat oval pads on pads.
      const pads = 4 + Math.floor(r() * 4);
      for (let k = 0; k < pads; k++) {
        const pad = new THREE.SphereGeometry(0.17, 7, 5).scale(1, 1.25, 0.32).rotateZ((r() - 0.5) * 0.9).rotateY(r() * Math.PI);
        cactus.push(pad.translate(x + (r() - 0.5) * 0.5, 0.18 + (k > 2 ? 0.3 : 0) + r() * 0.08, z + (r() - 0.5) * 0.5));
      }
    } else {
      // Barrel cactus: a squat ribbed drum.
      cactus.push(new THREE.CylinderGeometry(0.17, 0.22, 0.45, 12, 1).translate(x, 0.22, z), new THREE.SphereGeometry(0.17, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1).translate(x, 0.44, z));
    }
  }
  b.add(m.sage, sage);
  b.add(m.cactus, cactus);
}

/**
 * Red-rock country on the horizon: flat-topped mesas with sheer cliffs
 * over talus slopes, a few lone buttes, and the desert floor running out
 * to them. Layered sandstone strata are painted in the shader by height,
 * so they stay crisp however coarse the ring's mesh.
 */
function mesas(group: THREE.Group, q: VenueContext['q']): (L: Lighting) => void {
  const buttes = [0.07, 0.21, 0.33, 0.58, 0.69, 0.88];
  const floor = new THREE.Color(0x9c8462), sageTint = new THREE.Color(0x7d7a5a), rock = new THREE.Color(0xa45a3c);
  const mesh = horizonRing(group, {
    r0: 90,
    r1: 400,
    segments: q === 'low' ? 360 : 900,
    rings: q === 'low' ? 18 : 30,
    height: (u, t) => {
      const radial = smooth(0.3, 0.4, t) * (1 - smooth(0.86, 0.97, t));
      const n = fbm(u * 28, t * 4, 28, 3, 151);
      const plateau = smooth(0.61, 0.63, n) * radial;
      const top = 16 + 30 * fbm(u * 3, 0.4, 3, 2, 152);
      // Talus: a skirt of scree below each cliff.
      const talus = smooth(0.55, 0.61, n) * radial * 0.3;
      let y = Math.max(plateau, talus) * top;
      for (const c of buttes) {
        const d = Math.abs(((u - c + 1.5) % 1) - 0.5) * 2 * Math.PI * (110 + 320 * t);
        const tc = 0.32 + (hash(Math.round(c * 100), 0, 153) - 0.5) * 0.1;
        const dr = Math.abs(t - tc) * 320;
        const spire = 1 - smooth(5, 8, Math.hypot(d, dr));
        y = Math.max(y, spire * (28 + 22 * hash(Math.round(c * 100), 1, 154)), (1 - smooth(8, 22, Math.hypot(d, dr))) * 9);
      }
      return y + 2.5 * fbm(u * 40, t * 6, 40, 2, 155) * smooth(0.05, 0.3, t) - 0.3;
    },
    color: (u, t, y, out) => {
      out.copy(floor).lerp(sageTint, fbm(u * 30, t * 4, 30, 2, 156) * 0.6).lerp(rock, smooth(1.5, 5, y));
    },
  });
  // Strata by height on the rock, and a light haze of its own: the dry desert
  // air is far clearer than the scene's fog, which would wash the mesas out.
  const mat = mesh.material as THREE.MeshStandardMaterial;
  mat.fog = false;
  const haze = { value: new THREE.Color() };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uHaze = haze;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRock;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRock = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRock;\nuniform vec3 uHaze;')
      .replace(
        '#include <opaque_fragment>',
        `{
          float far = length(vRock.xz - cameraPosition.xz) * 0.0022;
          outgoingLight = mix(outgoingLight, uHaze, 1.0 - exp(-far * far));
        }
        #include <opaque_fragment>`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float h = vRock.y + 1.5 * sin(vRock.x * 0.031 + vRock.z * 0.017);
          float layer = 0.5 + 0.5 * sin(h * 0.45 + sin(h * 0.13) * 2.0);
          float fine = 0.5 + 0.5 * sin(h * 2.3 + 1.7);
          vec3 strata = mix(vec3(0.24, 0.07, 0.035), vec3(0.36, 0.17, 0.08), layer * layer * layer) * (0.9 + 0.14 * fine);
          // Cap rock: a darker, harder band along the tops.
          strata = mix(strata, vec3(0.3, 0.18, 0.11), smoothstep(0.86, 0.98, fract(h / 34.0)) * 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, strata, smoothstep(3.0, 7.0, vRock.y));
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'mesa-strata';
  return (L) => haze.value.copy(L.fog);
}

/** Shade a sagebrush tuft as part of its rounded bush: normals point out from the bush's heart. */
function puffy(g: THREE.BufferGeometry, heart: THREE.Vector3): THREE.BufferGeometry {
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  const d = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).sub(heart);
    if (d.lengthSq() < 1e-8) d.set(0, 1, 0);
    d.normalize();
    n.setXYZ(i, d.x, d.y, d.z);
  }
  return g;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Cottonwoods by the water and shading the house and barn; the open range is treeless. */
function trees(q: VenueContext['q']): TreePlacement[] {
  const out: TreePlacement[] = [
    { x: 29, z: 33, scale: 1.25, rot: 0.6, species: 'oak', seed: 7 },
    { x: 15, z: 34, scale: 1.1, rot: 2.6, species: 'oak', seed: 8 },
  ];
  if (q !== 'low') out.push({ x: -30, z: -22, scale: 1.3, rot: 1.9, species: 'oak', seed: 9 }, { x: -33, z: 20, scale: 1.15, rot: 4.4, species: 'oak', seed: 10 });
  return out;
}
