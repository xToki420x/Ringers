import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { beam, box, catenary, rod } from './venueKit';

/**
 * Furniture and fittings shared by the venues: picnic tables, benches,
 * windows, trash cans, lamp posts, string lights, bunting, hay bales and
 * fences. Each builder returns
 * geometry in its own local frame, split by the material it wants, for
 * the venue to `place` and batch.
 */

/** Turn local geometry `rot` about the vertical and move it to (x, y, z). */
export function place<T extends THREE.BufferGeometry | THREE.BufferGeometry[]>(geo: T, x: number, z: number, rot = 0, y = 0): T {
  for (const g of Array.isArray(geo) ? geo : [geo]) {
    if (rot) g.rotateY(rot);
    g.translate(x, y, z);
  }
  return geo;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Classic picnic table with attached benches: 1.8 m long along x. */
export function picnicTable(): THREE.BufferGeometry[] {
  const g: THREE.BufferGeometry[] = [];
  const len = 1.8;
  for (let i = 0; i < 5; i++) g.push(box(len, 0.04, 0.135, 0, 0.76, (i - 2) * 0.15));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 2; i++) g.push(box(len, 0.04, 0.12, 0, 0.45, s * (0.55 + i * 0.13)));
    // A-frame legs from the bench rail up under the top, splayed out to the bench feet.
    for (const lx of [-0.62, 0.62]) {
      g.push(beam(V(lx + s * 0.02, 0.74, s * 0.28), V(lx, 0.02, s * 0.72), 0.04, 0.09));
      g.push(beam(V(lx, 0.74, -0.32), V(lx, 0.74, 0.32), 0.04, 0.09));
    }
  }
  for (const lx of [-0.62, 0.62]) g.push(box(0.05, 0.09, 1.55, lx, 0.4, 0));
  g.push(beam(V(-0.6, 0.42, 0), V(0, 0.72, 0), 0.04, 0.08), beam(V(0.6, 0.42, 0), V(0, 0.72, 0), 0.04, 0.08));
  return g;
}

/** Park bench (1.8 m along x, facing +z): timber slats on cast-iron ends. */
export function parkBench(): { wood: THREE.BufferGeometry[]; iron: THREE.BufferGeometry[] } {
  const wood: THREE.BufferGeometry[] = [];
  const iron: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) wood.push(box(1.8, 0.035, 0.11, 0, 0.45, 0.12 - i * 0.125));
  for (let i = 0; i < 2; i++) wood.push(box(1.8, 0.1, 0.03, 0, 0, 0).rotateX(-0.22).translate(0, 0.63 + i * 0.15, -0.21 - i * 0.034));
  for (const lx of [-0.78, 0.78]) {
    iron.push(beam(V(lx, 0, 0.2), V(lx, 0.44, 0.12), 0.05, 0.035));
    iron.push(beam(V(lx, 0, -0.2), V(lx, 0.9, -0.26), 0.05, 0.035));
    iron.push(beam(V(lx, 0.43, 0.2), V(lx, 0.43, -0.22), 0.05, 0.03));
    iron.push(beam(V(lx, 0.66, 0.18), V(lx, 0.62, -0.22), 0.045, 0.03));
  }
  return { wood, iron };
}

/**
 * Window on a wall facing +z (local origin at the centre of the opening on
 * the wall face): painted trim, a sill, glazing bars and the glass set just
 * proud of the wall, inside the trim.
 */
export function windowUnit(w: number, h: number, bars = true): { trim: THREE.BufferGeometry[]; glass: THREE.BufferGeometry[] } {
  const t = 0.09, d = 0.05;
  const trim = [
    box(w + 2 * t, t, d, 0, h / 2 + t / 2, d / 2),
    box(t, h, d, -w / 2 - t / 2, 0, d / 2),
    box(t, h, d, w / 2 + t / 2, 0, d / 2),
    box(w + 2 * t + 0.08, 0.05, d + 0.06, 0, -h / 2 - 0.025, (d + 0.06) / 2),
  ];
  if (bars) trim.push(box(0.035, h, 0.02, 0, 0, 0.026), box(w, 0.035, 0.02, 0, 0, 0.026));
  return { trim, glass: [box(w, h, 0.01, 0, 0, 0.01)] };
}

/** Green steel litter bin, about 0.9 m tall, with a full liner showing at the top. */
export function trashCan(): THREE.BufferGeometry[] {
  return [
    new THREE.CylinderGeometry(0.29, 0.27, 0.86, 16, 1, true).translate(0, 0.45, 0),
    new THREE.CylinderGeometry(0.275, 0.275, 0.02, 16).translate(0, 0.8, 0),
    new THREE.CylinderGeometry(0.27, 0.27, 0.03, 16).translate(0, 0.035, 0),
    new THREE.TorusGeometry(0.29, 0.02, 6, 16).rotateX(Math.PI / 2).translate(0, 0.88, 0),
    new THREE.TorusGeometry(0.283, 0.012, 4, 16).rotateX(Math.PI / 2).translate(0, 0.3, 0),
    new THREE.TorusGeometry(0.288, 0.012, 4, 16).rotateX(Math.PI / 2).translate(0, 0.6, 0),
  ];
}

/** Black lamp post with a lantern head; `lamp` is the glowing glass. */
export function lampPost(height: number): { metal: THREE.BufferGeometry[]; lamp: THREE.BufferGeometry[]; light: THREE.Vector3 } {
  const metal = [
    new THREE.CylinderGeometry(0.11, 0.14, 0.45, 10).translate(0, 0.225, 0),
    rod(V(0, 0.4, 0), V(0, height, 0), 0.055, 10, 0.045),
    new THREE.CylinderGeometry(0.12, 0.07, 0.12, 10).translate(0, height + 0.06, 0),
    new THREE.ConeGeometry(0.26, 0.24, 10, 1, true).translate(0, height + 0.62, 0),
    new THREE.CylinderGeometry(0.035, 0.035, 0.1, 6).translate(0, height + 0.78, 0),
  ];
  const lamp = [new THREE.CylinderGeometry(0.17, 0.12, 0.38, 10).translate(0, height + 0.31, 0)];
  return { metal, lamp, light: V(0, height + 0.32, 0) };
}

/** Thin wire along a polyline of points (for string lights). */
export function wire(points: THREE.Vector3[], r = 0.006): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i + 1 < points.length; i++) if (points[i].distanceTo(points[i + 1]) > 1e-3) out.push(rod(points[i], points[i + 1], r, 4));
  return out;
}

/**
 * Festoon string lights hung between points: dark wire, a small bulb every
 * `spacing` metres, and at night the bulbs burn bright (blooming on capable
 * devices) with a soft glow sprite each.
 */
export class StringLights {
  readonly object = new THREE.Group();
  private bulbMat = new THREE.MeshBasicMaterial({ color: 0xd9d2c4 });
  private glow: THREE.Points;

  constructor(strands: { a: THREE.Vector3; b: THREE.Vector3; sag: number }[], spacing: number, wireMat: THREE.Material, glowMap: THREE.Texture) {
    const wires: THREE.BufferGeometry[] = [];
    const bulbs: THREE.BufferGeometry[] = [];
    const glowPos: number[] = [];
    for (const { a, b, sag } of strands) {
      const n = Math.max(2, Math.round(a.distanceTo(b) / spacing));
      const pts = catenary(a, b, sag, n);
      wires.push(...wire(pts));
      for (let i = 1; i < n; i++) {
        const p = pts[i];
        bulbs.push(new THREE.CylinderGeometry(0.012, 0.012, 0.04, 5).translate(p.x, p.y - 0.025, p.z));
        bulbs.push(new THREE.IcosahedronGeometry(0.028, 0).scale(1, 1.25, 1).translate(p.x, p.y - 0.07, p.z));
        glowPos.push(p.x, p.y - 0.07, p.z);
      }
    }
    this.object.add(new THREE.Mesh(mergeGeometries(wires.map((g) => g.toNonIndexed()))!, wireMat));
    this.object.add(new THREE.Mesh(mergeGeometries(bulbs.map((g) => (g.index ? g.toNonIndexed() : g)).map(stripUV))!, this.bulbMat));
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(glowPos, 3));
    this.glow = new THREE.Points(
      pg,
      new THREE.PointsMaterial({ map: glowMap, color: 0xffc77a, size: 0.5, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.glow.visible = false;
    this.object.add(this.glow);
  }

  setNight(night: boolean) {
    // Above the bloom threshold at night: the filaments glow on high quality.
    if (night) this.bulbMat.color.setRGB(7, 4.6, 2.2);
    else this.bulbMat.color.set(0xd9d2c4);
    this.glow.visible = night;
  }
}

/** Round hay bale lying on its side (axis along x): straw wrapped around, cut-face rings at the ends. */
export function roundBale(r = 0.75, len = 1.2): THREE.BufferGeometry[] {
  const side = new THREE.CylinderGeometry(r, r, len, 20, 1, true).rotateZ(Math.PI / 2);
  const uv = side.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * len * 0.8, uv.getX(i) * 4);
  const ends = [-1, 1].map((s) => new THREE.CircleGeometry(r * 0.98, 20).rotateY((s * Math.PI) / 2).translate((s * len) / 2, 0, 0));
  return [side, ...ends].map((g) => g.translate(0, r * 0.96, 0));
}

/** Small square bale (0.9 × 0.45 × 0.36 m) with two twine bands, sitting on the ground. */
export function squareBale(): { straw: THREE.BufferGeometry[]; twine: THREE.BufferGeometry[] } {
  const w = 0.9, d = 0.45, h = 0.36;
  const twine = [-0.22, 0.22].map((x) => box(0.012, h + 0.006, d + 0.006, x, h / 2, 0));
  return { straw: [box(w, h, d, 0, h / 2, 0)], twine };
}

/**
 * Painted three-board fence from (ax, az) to (bx, bz): square posts every
 * ~2.4 m, boards on one face, `h` tall.
 */
export function boardFence(ax: number, az: number, bx: number, bz: number, h = 1.25, boards = 3): THREE.BufferGeometry[] {
  const len = Math.hypot(bx - ax, bz - az);
  const rot = -Math.atan2(bz - az, bx - ax);
  const n = Math.max(1, Math.round(len / 2.4));
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push(box(0.11, h + 0.08, 0.11, ax + (bx - ax) * t, (h + 0.08) / 2, az + (bz - az) * t, rot));
  }
  const cx = (ax + bx) / 2, cz = (az + bz) / 2;
  for (let k = 0; k < boards; k++) {
    const y = h - 0.08 - (k * (h - 0.35)) / Math.max(1, boards - 1);
    out.push(box(len + 0.06, 0.14, 0.025, 0, 0, 0).translate(0, 0, 0.07).rotateY(rot).translate(cx, y, cz));
  }
  return out;
}

/**
 * Split-rail fence from (ax, az) to (bx, bz): rough round posts every ~3 m
 * with `rails` hand-split rails let through them, each a little crooked.
 */
export function splitRailFence(ax: number, az: number, bx: number, bz: number, seed: number, rails = 3): THREE.BufferGeometry[] {
  let s = seed * 9301 + 49297;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.round(len / 3));
  const out: THREE.BufferGeometry[] = [];
  const at = (t: number, y: number, side = 0) => V(ax + (bx - ax) * t + side * (az - bz) / len, y, az + (bz - az) * t + side * (bx - ax) / len);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = at(t, 0);
    out.push(new THREE.CylinderGeometry(0.075, 0.09, 1.45, 7).rotateY(r() * 3).translate(p.x + (r() - 0.5) * 0.04, 0.72, p.z + (r() - 0.5) * 0.04));
  }
  for (let i = 0; i < n; i++)
    for (let k = 0; k < rails; k++) {
      const y = 0.38 + (k * 0.82) / Math.max(1, rails - 1);
      const a = at(i / n - 0.02, y + (r() - 0.5) * 0.06, (r() - 0.5) * 0.04), b = at((i + 1) / n + 0.02, y + (r() - 0.5) * 0.06, (r() - 0.5) * 0.04);
      // Split rails are roughly triangular in section, turned a little at random.
      out.push(rod(a, b, 0.055, 3));
    }
  return out;
}

/**
 * Strings of pennant bunting hung between points: a thin cord with
 * triangular flags in rotating colours that flutter in the breeze (all in
 * one mesh; a vertex shader swings each flag's tip).
 */
export class Bunting {
  readonly object = new THREE.Group();
  private readonly time = { value: 0 };

  constructor(strands: { a: THREE.Vector3; b: THREE.Vector3; sag: number }[], colors: number[], cordMat: THREE.Material, spacing = 0.42) {
    const cords: THREE.BufferGeometry[] = [];
    const pos: number[] = [], nrm: number[] = [], col: number[] = [], flutter: number[] = [];
    const c = new THREE.Color();
    let k = 0;
    for (const { a, b, sag } of strands) {
      const n = Math.max(2, Math.round(a.distanceTo(b) / spacing));
      const pts = catenary(a, b, sag, n * 2);
      cords.push(...wire(pts, 0.005));
      const side = V(b.z - a.z, 0, a.x - b.x).normalize();
      for (let i = 0; i < n; i++) {
        const p0 = pts[i * 2], p1 = pts[i * 2 + 1].clone().lerp(pts[i * 2 + 2], 0.6);
        const tip = p0.clone().lerp(p1, 0.5).setY((p0.y + p1.y) / 2 - 0.3);
        c.setHex(colors[k++ % colors.length]);
        const phase = k * 1.7;
        for (const [p, f] of [[p0, 0], [p1, 0], [tip, 1]] as const) {
          pos.push(p.x, p.y, p.z);
          nrm.push(side.x, side.y, side.z);
          col.push(c.r, c.g, c.b);
          flutter.push(f, phase);
        }
      }
    }
    this.object.add(new THREE.Mesh(mergeGeometries(cords.map((g) => g.toNonIndexed()))!, cordMat));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('flutter', new THREE.Float32BufferAttribute(flutter, 2));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.time;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 flutter;\nuniform float uTime;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += objectNormal * flutter.x * (0.06 * sin(uTime * 3.1 + flutter.y) + 0.03 * sin(uTime * 7.3 + flutter.y * 2.3));');
    };
    mat.customProgramCacheKey = () => 'bunting';
    this.object.add(new THREE.Mesh(g, mat));
  }

  update(time: number) {
    this.time.value = time;
  }
}

function stripUV(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  return g;
}
