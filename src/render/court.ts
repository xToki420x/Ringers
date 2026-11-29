import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOX, FT, HALF_COURT, IN, PIT, STAKE } from '../core/constants';
import { makeStake, stakeZ } from '../physics/physicsWorld';
import { canvasTex, hash, makeCanvas, type MapSet } from './textures';
import { flat } from './geo';

/**
 * Regulation court furniture, laid out as the NHPA court diagram: a 6 ft
 * wide court framed by timber edging from backboard to backboard; at each
 * end a backboard, a 1 ft gap, then the 6 ft pitching box (pit in timber
 * frame, platforms either side, foul line at its front), extended platforms
 * running 10 ft further toward the middle, and 14 ft of open court between
 * them. Stakes are painted like a barber pole with a solid band on top.
 * The main court gets full detail; neighbouring courts are merged into a
 * handful of meshes.
 */

/** Timber edging along both sides of every court: centre-line offset, width, and how far it runs either way from the middle. */
export const COURT_EDGE = {
  x: BOX.width / 2 + IN,
  width: 2 * IN,
  halfLength: HALF_COURT + BOX.backboardDistance + 0.14,
} as const;

export interface CourtMaterials {
  timber: THREE.MeshStandardMaterial;
  platform: THREE.MeshStandardMaterial;
  backboard: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  paint: THREE.MeshStandardMaterial;
  stake: THREE.MeshStandardMaterial;
  post: THREE.MeshStandardMaterial;
  sandFlat: THREE.MeshStandardMaterial;
  edging: THREE.MeshStandardMaterial;
}

export function courtMaterials(wood: MapSet, darkWood: MapSet, concrete: MapSet, sand: MapSet): CourtMaterials {
  const clone = (t: THREE.Texture, rx: number, ry: number) => {
    const c = t.clone();
    c.repeat.set(rx, ry);
    c.needsUpdate = true;
    return c;
  };
  return {
    timber: new THREE.MeshStandardMaterial({ map: darkWood.map, normalMap: darkWood.normalMap, roughness: 0.85, color: 0x9a8a78 }),
    platform: new THREE.MeshStandardMaterial({ map: clone(wood.map, 1, 2), normalMap: clone(wood.normalMap, 1, 2), roughness: 0.8 }),
    backboard: new THREE.MeshStandardMaterial({ map: clone(darkWood.map, 2, 1), normalMap: clone(darkWood.normalMap, 2, 1), roughness: 0.85, color: 0xb8a58c }),
    concrete: new THREE.MeshStandardMaterial({ map: clone(concrete.map, 1, 3), normalMap: clone(concrete.normalMap, 1, 3), roughness: 0.95, color: 0x9a968c }),
    paint: new THREE.MeshStandardMaterial({ color: 0xf2f0e8, roughness: 0.7 }),
    stake: stakePaint(),
    post: new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 0.9 }),
    sandFlat: new THREE.MeshStandardMaterial({ map: clone(sand.map, 2.2, 3.6), normalMap: clone(sand.normalMap, 2.2, 3.6), roughness: 1, color: 0xf0e6d6 }),
    edging: new THREE.MeshStandardMaterial({ map: clone(wood.map, 1, 0.22), normalMap: clone(wood.normalMap, 1, 0.22), roughness: 0.85, color: 0xa08a74 }),
  };
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, uvScale = 1): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (uvScale !== 1) {
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uvScale, uv.getY(i));
  }
  g.translate(x, y, z);
  return g;
}

/** Stake length above the pit surface (measured along the leaning stake), and how far the mesh continues below it. */
const STAKE_LEN = STAKE.height / Math.cos(STAKE.lean);
const STAKE_SUNK = 0.02;

/**
 * Painted stake: red and white barber-pole spirals up to a solid blue band
 * over the top 3 in (set off by a thin white ring), as on the court
 * diagram. The enamel is chipped back to bare steel where shoes strike it,
 * mostly low down and on the top band. Texture u runs around the stake, v
 * along it from the bottom of the mesh to the top.
 */
function stakePaint(): THREE.MeshStandardMaterial {
  const W = 64, H = 512;
  const col = makeCanvas(W, H), mr = makeCanvas(W, H);
  const ci = col.getContext('2d')!.createImageData(W, H), mi = mr.getContext('2d')!.createImageData(W, H);
  const total = STAKE_LEN + STAKE_SUNK;
  const band = STAKE_LEN - 3 * IN;
  const pitch = 0.1;
  const red = [176, 22, 24], white = [236, 232, 222], blue = [22, 58, 138], steel = [150, 152, 156];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      // Canvas rows run top-down; the texture's v runs bottom-up.
      const s = (1 - (y + 0.5) / H) * total - STAKE_SUNK;
      let c: number[];
      if (s > band) c = blue;
      else if (s > band - 0.25 * IN) c = white;
      else {
        // Two-start helix: two red and two white stripes around the stake.
        const ph = (2 * (u + s / pitch)) % 1;
        const e = Math.min(Math.abs(ph - 0.5), ph, 1 - ph) * 2;
        c = Math.abs(ph - 0.5) < 0.25 ? red : white;
        if (e < 0.04) c = c.map((v, k) => (v + (c === red ? white : red)[k]) / 2);
      }
      // Chips where shoes strike: ringer height and the top.
      const hits = Math.max(1 - Math.abs(s - 0.06) / 0.07, s > band ? 0.6 : 0, 0.05);
      const chip = hash(Math.floor(u * 26), Math.floor(s * 300), 5) < hits * 0.07 && hash(x, y, 6) < 0.7;
      if (chip) c = steel;
      const i = (y * W + x) * 4;
      const grime = 0.94 + 0.06 * hash(x >> 2, y >> 3, 7);
      ci.data[i] = c[0] * grime;
      ci.data[i + 1] = c[1] * grime;
      ci.data[i + 2] = c[2] * grime;
      ci.data[i + 3] = 255;
      // Roughness in green, metalness in blue (glossy enamel; chips are bare steel).
      mi.data[i] = 0;
      mi.data[i + 1] = chip ? 110 : 95 + 20 * hash(x >> 3, y >> 4, 8);
      mi.data[i + 2] = chip ? 170 : 0;
      mi.data[i + 3] = 255;
    }
  col.getContext('2d')!.putImageData(ci, 0, 0);
  mr.getContext('2d')!.putImageData(mi, 0, 0);
  const map = canvasTex(col, true), metal = canvasTex(mr, false);
  return new THREE.MeshStandardMaterial({ map, roughnessMap: metal, metalnessMap: metal, roughness: 1, metalness: 1 });
}

/** Stake mesh: painted steel rod with a battered, rounded top. */
export function stakeMesh(end: 0 | 1, mat: THREE.Material): THREE.Mesh {
  const s = makeStake(end);
  const len = STAKE_LEN + STAKE_SUNK;
  const g = new THREE.CylinderGeometry(STAKE.radius, STAKE.radius, len, 20, 1);
  // Slightly mushroomed, rounded top from years of hits, painted with the top band.
  const top = new THREE.SphereGeometry(STAKE.radius * 1.04, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  top.scale(1, 0.55, 1);
  top.translate(0, len / 2, 0);
  const tuv = top.getAttribute('uv');
  for (let i = 0; i < tuv.count; i++) tuv.setY(i, 0.995);
  const geo = mergeGeometries([flat(g), flat(top)])!;
  geo.translate(0, len / 2 - STAKE_SUNK, 0);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(s.base);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), s.axis);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export interface CourtBuild {
  group: THREE.Group;
  /** Positions (world) where scoreboards / signs can hang. */
  backboardCentres: [THREE.Vector3, THREE.Vector3];
}

/**
 * One full court. If `withPits` is false the pits are drawn as flat raked
 * sand (neighbour courts); the main court's deformable pits are added by the stage.
 */
export function buildCourt(mats: CourtMaterials, x: number, withPits: boolean, detail: boolean): CourtBuild {
  const group = new THREE.Group();
  group.position.x = x;
  const timber: THREE.BufferGeometry[] = [];
  const platform: THREE.BufferGeometry[] = [];
  const backboard: THREE.BufferGeometry[] = [];
  const concrete: THREE.BufferGeometry[] = [];
  const paint: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];
  const sand: THREE.BufferGeometry[] = [];
  const edging: THREE.BufferGeometry[] = [];
  const fw = BOX.frameWidth;
  const ft = 0.012;
  const centres: THREE.Vector3[] = [];
  for (const end of [0, 1] as const) {
    const z = stakeZ(end);
    const back = end === 0 ? -1 : 1;
    // Pit frame timbers (top proud of the fill).
    const h = 0.06;
    timber.push(box(PIT.width + 2 * fw, h, fw, 0, ft - h / 2, z - PIT.length / 2 - fw / 2, 3));
    timber.push(box(PIT.width + 2 * fw, h, fw, 0, ft - h / 2, z + PIT.length / 2 + fw / 2, 3));
    timber.push(box(fw, h, PIT.length, -PIT.width / 2 - fw / 2, ft - h / 2, z, 4));
    timber.push(box(fw, h, PIT.length, PIT.width / 2 + fw / 2, ft - h / 2, z, 4));
    // Platforms (6 ft long, either side of the pit).
    const pw = BOX.platformWidth - fw;
    for (const sx of [-1, 1]) {
      platform.push(box(pw, 0.04, BOX.length, sx * (PIT.width / 2 + fw + pw / 2), 0.004 - 0.02, z));
      // Extended 30-ft platform (concrete) out to the 27 ft foul line.
      const front = -back;
      const ext = 10 * FT - (BOX.length / 2 - 3 * FT);
      const zFront = z + front * (BOX.length / 2);
      concrete.push(box(pw, 0.03, ext, sx * (PIT.width / 2 + fw + pw / 2), -0.012, zFront + front * (ext / 2)));
    }
    // Foul lines: 37 ft (front of the box) and 27 ft.
    const z37 = z - back * 3 * FT;
    const z27 = z - back * 13 * FT;
    for (const zl of [z37, z27]) {
      for (const sx of [-1, 1]) paint.push(box(pw, 0.002, 0.05, sx * (PIT.width / 2 + fw + pw / 2), zl === z37 ? 0.0055 : 0.0045, zl));
    }
    // Backboard with posts.
    const bz = z + back * BOX.backboardDistance;
    backboard.push(box(BOX.width, BOX.backboardHeight, 0.05, 0, BOX.backboardHeight / 2 - 0.03, bz, 3));
    for (const sx of [-1, 0, 1]) posts.push(box(0.09, BOX.backboardHeight + 0.15, 0.09, sx * (BOX.width / 2 - 0.05), BOX.backboardHeight / 2 - 0.02, bz + back * 0.07));
    centres.push(new THREE.Vector3(x, BOX.backboardHeight, bz));
    if (!withPits) {
      const g = new THREE.PlaneGeometry(PIT.width, PIT.length);
      g.rotateX(-Math.PI / 2);
      g.translate(0, -0.002, z);
      sand.push(g);
    }
  }
  // Edging boards (8 ft lengths, butted) frame the court's full 6 ft width from backboard to backboard.
  const edgeLen = 2 * COURT_EDGE.halfLength;
  const boards = Math.ceil(edgeLen / (8 * FT));
  for (const sx of [-1, 1])
    for (let i = 0; i < boards; i++) {
      const len = edgeLen / boards - 0.004;
      // Built along x (so the grain runs along the board), then turned to run down the court.
      const g = box(len, 0.1, COURT_EDGE.width, 0, 0, 0, len / 1.6).rotateY(Math.PI / 2);
      edging.push(g.translate(sx * COURT_EDGE.x, 0.022 - 0.05, -COURT_EDGE.halfLength + (i + 0.5) * (edgeLen / boards)));
    }
  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material, cast = true) => {
    if (!geos.length) return;
    const m = new THREE.Mesh(mergeGeometries(geos.map((g) => flat(g)))!, mat);
    m.castShadow = cast && detail;
    m.receiveShadow = true;
    group.add(m);
  };
  add(timber, mats.timber);
  add(platform, mats.platform, false);
  add(backboard, mats.backboard);
  add(concrete, mats.concrete, false);
  add(paint, mats.paint, false);
  add(posts, mats.post);
  add(sand, mats.sandFlat, false);
  add(edging, mats.edging, false);
  group.add(stakeMesh(0, mats.stake), stakeMesh(1, mats.stake));
  return { group, backboardCentres: [centres[0], centres[1]] };
}

export const COURT_SPACING = 12 * FT;
export const COURT_LENGTH = 2 * HALF_COURT;
export const INCH = IN;
