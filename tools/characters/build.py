#!/usr/bin/env python3
"""
Build the game's two signature pitchers, Cody and Sarah, as skinned GLB
models from MakeHuman's CC0 assets (base mesh, targets, skins, eyes, hair and
clothes), using the data packaged in the npm module `makehuman-data`:

    npm pack makehuman-data@0.0.2 && tar xzf makehuman-data-0.0.2.tgz
    python3 tools/characters/build.py package/public/data src/assets/characters [cody|sarah]

For each character this
  1. shapes the base body with MakeHuman's macro targets (gender, age,
     muscle, weight, height, proportions, ethnicity, breast) and a few face
     and body targets from the character sheet;
  2. fits eyes, eyebrows, eyelashes, hair, clothes and shoes (MakeHuman
     proxies) to the shaped body and hides the skin under the clothes;
  3. bakes a game rest pose — arms hanging by the sides, fingers relaxed —
     with MakeHuman's skin weights;
  4. folds MakeHuman's skeleton into the game's 17 bones (hips, spine, chest,
     neck, head, upper arm, forearm, hand, thigh, shin, foot) with translation-
     only joints, so the game's procedural delivery drives it unchanged;
  5. recolours garments to the character's colours (garment textures become
     neutral detail maps tinted by material colour, so other looks can reuse
     the same model), paints stubble onto Cody's skin, and writes a GLB.
"""

import io
import json
import math
import os
import struct
import sys

import numpy as np
from PIL import Image, ImageFilter

DATA = sys.argv[1] if len(sys.argv) > 1 else 'package/public/data'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'src/assets/characters'
SRC = os.path.join(DATA, '..', '..', 'src', 'json')

# ---------------------------------------------------------------- base data

base = json.load(open(os.path.join(DATA, 'models', 'human_full_size.json')))
V0 = np.array(base['vertices'], dtype=np.float64).reshape(-1, 3)
NV = len(V0)
JOINTS = base['metadata']['joint_pos_idxs']
BONES_MH = base['bones']


def parse_faces(d):
    """Faces of a three.js JSON (format 3.1) model: (vertex idx, uv idx, material) per face."""
    f = d['faces']
    out = []
    i = 0
    nuv = len(d.get('uvs', [])) and (1 if d['uvs'][0] else 0)
    while i < len(f):
        t = f[i]
        i += 1
        n = 4 if t & 1 else 3
        vs = f[i:i + n]
        i += n
        mat = 0
        if t & 2:
            mat = f[i]
            i += 1
        if t & 4:
            i += nuv
        uvs = None
        if t & 8:
            uvs = f[i:i + n]
            i += n * max(nuv, 1)
        if t & 16:
            i += 1
        if t & 32:
            i += n
        if t & 64:
            i += 1
        if t & 128:
            i += n
        out.append((vs, uvs, mat))
    return out


BASE_FACES = parse_faces(base)
BASE_UV = np.array(base['uvs'][0], dtype=np.float64).reshape(-1, 2)
MATS = [m['DbgName'] for m in base['materials']]
BODY_MAT = MATS.index('body')

# Targets: Int16 rows (x1e-3) for every target, in sorted path order.
TARGET_PATHS = sorted(p.lower() for p in json.load(open(os.path.join(SRC, 'targets', 'target-list.json')))['targets'])
TARGET_INDEX = {p: i for i, p in enumerate(TARGET_PATHS)}
TARGETS = np.memmap(os.path.join(DATA, 'targets', 'targets.bin'), dtype=np.int16, mode='r').reshape(len(TARGET_PATHS), NV * 3)
assert int(TARGETS[3].astype(np.int64).sum()) == 2952, 'target data out of order'
CATEGORIES = json.load(open(os.path.join(SRC, 'targets', 'target-category-data.json')))


def macro_factors(s):
    """MakeHuman macro variable values (see makehuman's humanmodifier / factors)."""
    f = {}
    g = s['gender']
    f['female'], f['male'] = 1 - g, g
    a = s['age']
    if a < 0.5:
        f['old'] = 0
        f['baby'] = max(0, 1 - a * 5.333)
        f['young'] = max(0, (a - 0.1875) * 3.2)
        f['child'] = max(0, min(1, 5.333 * a) - f['young'])
    else:
        f['child'] = f['baby'] = 0
        f['old'] = max(0, a * 2 - 1)
        f['young'] = 1 - f['old']

    def tri(v, lo, mid, hi):
        f[hi] = max(0, v * 2 - 1)
        f[lo] = max(0, 1 - v * 2)
        f[mid] = 1 - max(f[hi], f[lo])

    tri(s['muscle'], 'minmuscle', 'averagemuscle', 'maxmuscle')
    tri(s['weight'], 'minweight', 'averageweight', 'maxweight')
    tri(s['height'], 'minheight', 'averageheight', 'maxheight')
    tri(s.get('cup', 0.5), 'mincup', 'averagecup', 'maxcup')
    tri(s.get('firmness', 0.5), 'minfirmness', 'averagefirmness', 'maxfirmness')
    tri(s.get('proportions', 0.5), 'uncommonproportions', 'regularproportions', 'idealproportions')
    race = s['race']
    tot = sum(race.values())
    for k in ('african', 'asian', 'caucasian'):
        f[k] = race.get(k, 0) / tot
    return f


def shaped(spec):
    """Base vertices with the character's targets applied (decimetres)."""
    f = macro_factors(spec)
    w = np.zeros(len(TARGET_PATHS))
    for i, p in enumerate(TARGET_PATHS):
        if '/macrodetails' in p or p.startswith('data/targets/breast/female-') or p.startswith('data/targets/breast/male-'):
            name = p.rsplit('/', 1)[1][:-len('.target')]
            val = 1.0
            for tok in name.split('-'):
                if tok in CATEGORIES:
                    val *= f.get(tok, 0)
            w[i] = val
    for path, val in spec['targets'].items():
        w[TARGET_INDEX[f'data/targets/{path}.target']] += val
    nz = np.nonzero(w)[0]
    d = (w[nz, None] * TARGETS[nz].astype(np.float64)).sum(0) * 1e-3
    return V0 + d.reshape(-1, 3)


# ------------------------------------------------------------ MH skeleton

MH_NAMES = [b['name'] for b in BONES_MH]
MH_REAL = [i for i, n in enumerate(MH_NAMES) if not n.endswith('____head')]


def mh_parent(i):
    """Real parent bone of real bone i (skipping the '____head' helpers)."""
    p = BONES_MH[i]['parent']
    while p >= 0 and MH_NAMES[p].endswith('____head'):
        p = BONES_MH[p]['parent']
    return p


def joint(V, name):
    return V[JOINTS[name]].mean(0)


def rot(axis, ang):
    axis = np.asarray(axis, dtype=np.float64)
    axis = axis / np.linalg.norm(axis)
    x, y, z = axis
    c, s = math.cos(ang), math.sin(ang)
    C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s],
                     [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
                     [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def pose_transforms(V, rots):
    """World affine transforms (3x4) for every MH bone given per-bone rotations
    (in the rest frame, about the bone's head), composed down the hierarchy."""
    T = {}
    order = sorted(MH_REAL, key=lambda i: depth(i))
    for i in order:
        p = mh_parent(i)
        Mp = T[p] if p >= 0 else (np.eye(3), np.zeros(3))
        name = MH_NAMES[i]
        R = rots.get(name)
        if R is None:
            T[i] = Mp
            continue
        h = joint(V, name + '____head')
        # local: x -> R (x - h) + h ; then parent's.
        Rl, tl = R, h - R @ h
        T[i] = (Mp[0] @ Rl, Mp[0] @ tl + Mp[1])
    return T


_depth = {}


def depth(i):
    if i not in _depth:
        p = mh_parent(i)
        _depth[i] = 0 if p < 0 else depth(p) + 1
    return _depth[i]


def skin(P, idx, wts, T):
    """Linear blend skinning of points P with MH bone indices/weights."""
    out = np.zeros_like(P)
    for k in range(idx.shape[1]):
        for b in np.unique(idx[:, k]):
            if b not in T:
                continue
            m = (idx[:, k] == b) & (wts[:, k] > 0)
            if not m.any():
                continue
            R, t = T[b]
            out[m] += wts[m, k:k + 1] * (P[m] @ R.T + t)
    s = wts.sum(1, keepdims=True)
    lost = s[:, 0] < 1e-6
    out[lost] = P[lost]
    out[~lost] /= s[~lost]
    return out


# Weights reference the '____head' helper entries; point them at the real bones.
_REAL_OF = np.array([MH_NAMES.index(n[:-len('____head')]) if n.endswith('____head') and n[:-len('____head')] in MH_NAMES else i
                     for i, n in enumerate(MH_NAMES)])


def real_idx(idx):
    return _REAL_OF[np.asarray(idx)]


BASE_IDX = real_idx(np.array(base['skinIndices']).reshape(-1, 4))
BASE_W = np.array(base['skinWeights'], dtype=np.float64).reshape(-1, 4)

# ------------------------------------------------------------- game rig

GAME_BONES = [
    ('hips', None, 'spine05'), ('spine', 'hips', 'spine03'), ('chest', 'spine', 'spine01'),
    ('neck', 'chest', 'neck01'), ('head', 'neck', 'head'),
    ('upperArmL', 'chest', 'upperarm01.L'), ('forearmL', 'upperArmL', 'lowerarm01.L'), ('handL', 'forearmL', 'wrist.L'),
    ('upperArmR', 'chest', 'upperarm01.R'), ('forearmR', 'upperArmR', 'lowerarm01.R'), ('handR', 'forearmR', 'wrist.R'),
    ('thighL', 'hips', 'upperleg01.L'), ('shinL', 'thighL', 'lowerleg01.L'), ('footL', 'shinL', 'foot.L'),
    ('thighR', 'hips', 'upperleg01.R'), ('shinR', 'thighR', 'lowerleg01.R'), ('footR', 'shinR', 'foot.R'),
]
GAME_INDEX = {n: i for i, (n, _, _) in enumerate(GAME_BONES)}
# MakeHuman bones that open a game bone's region; everything below follows it.
REGION = {
    'root': 'hips', 'spine05': 'hips', 'pelvis.L': 'hips', 'pelvis.R': 'hips',
    'spine04': 'spine', 'spine03': 'spine',
    'spine02': 'chest', 'spine01': 'chest', 'clavicle.L': 'chest', 'clavicle.R': 'chest', 'breast.L': 'chest', 'breast.R': 'chest',
    'neck01': 'neck', 'head': 'head',
    'shoulder01.L': 'upperArmL', 'upperarm01.L': 'upperArmL', 'lowerarm01.L': 'forearmL', 'wrist.L': 'handL',
    'shoulder01.R': 'upperArmR', 'upperarm01.R': 'upperArmR', 'lowerarm01.R': 'forearmR', 'wrist.R': 'handR',
    'upperleg01.L': 'thighL', 'lowerleg01.L': 'shinL', 'foot.L': 'footL',
    'upperleg01.R': 'thighR', 'lowerleg01.R': 'shinR', 'foot.R': 'footR',
}


def game_bone_of(i):
    j = i
    while j >= 0:
        n = MH_NAMES[j]
        if n in REGION:
            return GAME_INDEX[REGION[n]]
        j = mh_parent(j)
    return 0


MH_TO_GAME = {i: game_bone_of(i) for i in MH_REAL}


def game_weights(idx, wts):
    """Fold MH weights into the game bones, keeping the four largest."""
    n = len(idx)
    acc = np.zeros((n, len(GAME_BONES)))
    for k in range(idx.shape[1]):
        g = np.array([MH_TO_GAME.get(int(b), 0) for b in idx[:, k]])
        np.add.at(acc, (np.arange(n), g), wts[:, k])
    order = np.argsort(-acc, axis=1)[:, :4]
    w = np.take_along_axis(acc, order, 1)
    s = w.sum(1, keepdims=True)
    s[s == 0] = 1
    w = w / s
    w[:, 0] += 1 - w.sum(1)  # exact sum
    return order.astype(np.uint16), w.astype(np.float32)


# ---------------------------------------------------------------- proxies

def load_proxy(rel):
    path = os.path.join(DATA, 'proxies', rel)
    d = json.load(open(path))
    d['_dir'] = os.path.dirname(path)
    return d


def fit_proxy(d, V):
    ref = np.array(d['ref_vIdxs'])
    w = np.array(d['weights'], dtype=np.float64)
    off = np.array(d['offsets'], dtype=np.float64)
    return (V[ref] * w[:, :, None]).sum(1) + off


# ------------------------------------------------------------- geometry

def outward(faces, P):
    """Wind each face so its normal points away from the centre of its eyeball."""
    out = []
    centre = {s: P[(P[:, 0] > 0) == (s > 0)].mean(0) for s in (1, -1)}
    for vs, uvs, m in faces:
        a, b, c = P[vs[0]], P[vs[1]], P[vs[2]]
        n = np.cross(b - a, c - a)
        mid = P[list(vs)].mean(0)
        if n @ (mid - centre[1 if mid[0] > 0 else -1]) < 0:
            vs, uvs = vs[::-1], (uvs[::-1] if uvs else uvs)
        out.append((vs, uvs, m))
    return out


def lift_over(P, faces, below_y, amount, mask=None):
    """Push the vertices of a garment that hang below `below_y` out along their
    normals, so a shirt's hem lies over the pants' waistband instead of through it."""
    tris = [t for t, k in zip(tri_faces(faces), mask or [True] * len(tri_faces(faces))) if k]
    N = vertex_normals(P, [t[0] for t in tris])
    used = np.zeros(len(P), bool)
    for vs, _ in tris:
        used[list(vs)] = True
    w = used & (P[:, 1] < below_y)
    out = P.copy()
    out[w] += N[w] * amount
    return out


def tri_faces(faces):
    """Split quads; returns list of (v-triple, uv-triple)."""
    out = []
    for vs, uvs, _ in faces:
        uvs = uvs or vs
        out.append(((vs[0], vs[1], vs[2]), (uvs[0], uvs[1], uvs[2])))
        if len(vs) == 4:
            out.append(((vs[0], vs[2], vs[3]), (uvs[0], uvs[2], uvs[3])))
    return out


def vertex_normals(P, tris):
    n = np.zeros_like(P)
    t = np.array(tris)
    a, b, c = P[t[:, 0]], P[t[:, 1]], P[t[:, 2]]
    fn = np.cross(b - a, c - a)
    for k in range(3):
        np.add.at(n, t[:, k], fn)
    l = np.linalg.norm(n, axis=1, keepdims=True)
    bad = l[:, 0] < 1e-12
    n[bad] = [0, 1, 0]
    l[bad] = 1
    return n / l


def build_primitive(P, UV, faces, idx, wts, keep=None, tri_map=None):
    """GL arrays for faces (vertex/uv index pairs), splitting vertices at UV seams.
    Normals are smooth across seams. Degenerate triangles are dropped. If
    `tri_map` is a list it receives, per input triangle, its three GL indices
    (None if dropped), so subsets can share these vertices."""
    tris = tri_faces(faces) if keep is None else [t for t, k in zip(tri_faces(faces), keep) if k]
    good = []
    for vs, uvs in tris:
        a, b, c = P[vs[0]], P[vs[1]], P[vs[2]]
        ok = np.linalg.norm(np.cross(b - a, c - a)) > 1e-10
        good.append((vs, uvs) if ok else None)
    N = vertex_normals(P, [t[0] for t in good if t])
    key = {}
    pos, nor, uv, ji, jw, index = [], [], [], [], [], []
    for t in good:
        if t is None:
            if tri_map is not None:
                tri_map.append(None)
            continue
        tri = []
        for v, u in zip(*t):
            k = (v, u)
            if k not in key:
                key[k] = len(pos)
                pos.append(P[v])
                nor.append(N[v])
                uv.append(UV[u])
                ji.append(idx[v])
                jw.append(wts[v])
            tri.append(key[k])
        index.extend(tri)
        if tri_map is not None:
            tri_map.append(tri)
    return {
        'position': np.array(pos, dtype=np.float32), 'normal': np.array(nor, dtype=np.float32),
        'uv': np.array(uv, dtype=np.float32), 'joints': np.array(ji, dtype=np.uint16), 'weights': np.array(jw, dtype=np.float32),
        'index': np.array(index, dtype=np.uint32),
    }


# --------------------------------------------------------------- textures

def detail_map(img, strength=1.0):
    """Neutral (grey) detail from a garment texture: luminance relative to its
    smoothed self, so the material colour sets the hue and shade. Unused
    (transparent) texels take the average so seams don't bleed dark."""
    im = img.convert('RGBA')
    a = np.asarray(im).astype(np.float64) / 255
    lum = a[..., :3] @ np.array([0.299, 0.587, 0.114])
    used = a[..., 3] > 0.5
    lum[~used] = lum[used].mean()
    blur = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(24))).astype(np.float64) / 255
    det = np.clip(0.8 + ((lum - blur) * 1.4 + (lum - lum[used].mean()) * 0.2) * strength, 0.6, 1)
    out = np.dstack([det, det, det, a[..., 3]])
    return Image.fromarray((out * 255).astype(np.uint8), 'RGBA')


def png_bytes(img, fmt='PNG', **kw):
    b = io.BytesIO()
    img.save(b, fmt, **kw)
    return b.getvalue()


# --------------------------------------------------------------- GLB writer

class GLB:
    def __init__(self):
        self.g = {'asset': {'version': '2.0', 'generator': 'Ringers character builder (MakeHuman CC0 assets)'},
                  'buffers': [], 'bufferViews': [], 'accessors': [], 'meshes': [], 'nodes': [], 'materials': [],
                  'textures': [], 'images': [], 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
                  'skins': [], 'scenes': [{'nodes': []}], 'scene': 0}
        self.bin = bytearray()

    def view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        off = len(self.bin)
        self.bin += data
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target:
            v['target'] = target
        self.g['bufferViews'].append(v)
        return len(self.g['bufferViews']) - 1

    def accessor(self, arr, kind, target=None, minmax=False, normalized=False):
        ct = {np.float32: 5126, np.uint16: 5123, np.uint32: 5125, np.uint8: 5121, np.int8: 5120}[arr.dtype.type]
        if target == 34962 and arr.ndim == 2 and arr.itemsize * arr.shape[1] % 4:
            # Vertex attributes must be 4-byte aligned per element: pad (e.g. byte normals to 4 bytes).
            pad = (4 - arr.itemsize * arr.shape[1] % 4) // arr.itemsize
            data = np.hstack([arr, np.zeros((len(arr), pad), arr.dtype)])
            bv = self.view(data.tobytes(), target)
            self.g['bufferViews'][bv]['byteStride'] = data.itemsize * data.shape[1]
        else:
            bv = self.view(arr.tobytes(), target)
        a = {'bufferView': bv, 'componentType': ct, 'count': len(arr), 'type': kind}
        if normalized:
            a['normalized'] = True
        if minmax:
            a['min'] = arr.min(0).tolist()
            a['max'] = arr.max(0).tolist()
        self.g['accessors'].append(a)
        return len(self.g['accessors']) - 1

    def image(self, data, mime):
        bv = self.view(data)
        self.g['images'].append({'bufferView': bv, 'mimeType': mime})
        src = len(self.g['images']) - 1
        if mime == 'image/webp':
            for k in ('extensionsUsed', 'extensionsRequired'):
                self.g.setdefault(k, [])
                if 'EXT_texture_webp' not in self.g[k]:
                    self.g[k].append('EXT_texture_webp')
            self.g['textures'].append({'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': src}}})
        else:
            self.g['textures'].append({'sampler': 0, 'source': src})
        return len(self.g['textures']) - 1

    def webp(self, img, quality=82):
        """A texture from a PIL image, stored as lossy WebP (alpha kept)."""
        return self.image(png_bytes(img, 'WEBP', quality=quality, method=6), 'image/webp')

    def material(self, m):
        self.g['materials'].append(m)
        return len(self.g['materials']) - 1

    def write(self, path):
        self.g['buffers'] = [{'byteLength': len(self.bin)}]
        js = json.dumps(self.g, separators=(',', ':')).encode()
        js += b' ' * ((4 - len(js) % 4) % 4)
        while len(self.bin) % 4:
            self.bin.append(0)
        total = 12 + 8 + len(js) + 8 + len(self.bin)
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546C67, 2, total))
            f.write(struct.pack('<II', len(js), 0x4E4F534A))
            f.write(js)
            f.write(struct.pack('<II', len(self.bin), 0x004E4942))
            f.write(self.bin)


# ------------------------------------------------------------ characters

# Body shapes: MakeHuman macro and feature targets for each build.
BUILDS = {
    'male': {
        # Lean athletic, 6'1", broad shoulders, strong forearms, square jaw.
        'gender': 1.0, 'age': 0.554, 'muscle': 0.7, 'weight': 0.45, 'height': 0.62, 'proportions': 0.8,
        'race': {'caucasian': 0.85, 'african': 0.05, 'asian': 0.1},
        'targets': {
            'head/head-square': 0.45, 'chin/chin-width-max': 0.3, 'chin/chin-prominent-more': 0.25, 'chin/chin-height-max': 0.15,
            'torso/torso-vshape-more': 0.45, 'neck/neck-scale-horiz-more': 0.25,
            'armslegs/l-lowerarm-muscle-incr': 0.5, 'armslegs/r-lowerarm-muscle-incr': 0.5,
            'eyebrows/eyebrows-trans-vert-less': 0.25, 'nose/nose-scale-horiz-decr': 0.15,
        },
        'height_m': 1.85,
    },
    'female': {
        # Athletic, 5'8", strong lower body, toned arms, heart-shaped face.
        'gender': 0.0, 'age': 0.523, 'muscle': 0.64, 'weight': 0.44, 'height': 0.55, 'proportions': 0.85,
        'cup': 0.5, 'firmness': 0.65,
        'race': {'caucasian': 0.5, 'african': 0.15, 'asian': 0.35},
        'targets': {
            'head/head-invertedtriangular': 0.35, 'chin/chin-width-min': 0.15,
            'buttocks/buttocks-volume-incr': 0.2, 'armslegs/l-upperleg-muscle-incr': 0.3, 'armslegs/r-upperleg-muscle-incr': 0.3,
            'mouth/mouth-lowerlip-volume-inflate': 0.2, 'mouth/mouth-upperlip-volume-inflate': 0.15,
            'breast/breast-point-min': 0.8, 'breast/breast-volume-vert-up': 0.2,
        },
        'height_m': 1.73,
    },
}

# What each build can wear. Outfits list their garments: 'split' garments are
# one-piece shirt-and-pants proxies divided by fabric panel; 'shirt-only'
# keeps just the shirt panels; `clean` paints out printed logos and trims.
WARDROBE = {
    'male': {
        'skins': {
            'light': 'skins/young_caucasian_male/textures/young_lightskinned_male_diffuse.png',
            'olive': 'skins/young_asian_male/textures/young_lightskinned_male_diffuse3.png',
            'dark': 'skins/young_african_male/textures/young_darkskinned_male_diffuse.png',
        },
        'stubble': True,
        'eyes': 'blue_eye.png',
        'eyebrows': 'eyebrows/eyebrow001/eyebrow001.json',
        'hair': {
            'crop': 'hair/short04/short04.json',
            'short': 'hair/short02/short02.json',
            'classic': 'hair/short01/short01.json',
            'swept': 'hair/short03/short03.json',
        },
        'shoes': 'clothes/shoes02/shoes02.json',
        'outfits': {
            'm-tee': [('clothes/male_casualsuit04/male_casualsuit04.json', 'split', True)],
            'm-whitetee': [('clothes/male_casualsuit06/male_casualsuit06.json', 'split', True)],
            'm-longsleeve': [('clothes/male_casualsuit01/male_casualsuit01.json', 'split', False)],
            'm-plaid': [('clothes/male_casualsuit03/male_casualsuit03.json', 'split', False)],
            'm-jacket': [('clothes/male_casualsuit05/male_casualsuit05.json', 'split', False)],
            'm-overalls': [('clothes/male_casualsuit06/male_casualsuit06.json', 'shirt-only', True),
                           ('clothes/male_worksuit01/male_worksuit01.json', 'overalls', True)],
        },
    },
    'female': {
        'skins': {
            'light': 'skins/young_caucasian_female/textures/young_lightskinned_female_diffuse.png',
            'olive': 'skins/young_asian_female/textures/young_lightskinned_female_diffuse3.png',
            'dark': 'skins/young_african_female/textures/young_darkskinned_female_diffuse.png',
        },
        'stubble': False,
        'eyes': 'brownlight_eye.png',
        'eyebrows': 'eyebrows/eyebrow010/eyebrow010.json',
        'hair': {
            'braid': 'hair/Braid01/Braid01.json',
            'ponytail': 'hair/ponytail01/ponytail01.json',
            'bob': 'hair/bob01/bob01.json',
            'long': 'hair/long01/long01.json',
            'pixie': 'hair/short03/short03.json',
        },
        'shoes': 'clothes/shoes06/shoes06.json',
        'outfits': {
            'f-tank': [('clothes/Tank_Top_01/Tank_Top_01.json', 'shirt', False), ('clothes/Tightjeans/Tightjeans.json', 'pants', False)],
            'f-tee': [('clothes/female_casualsuit01/female_casualsuit01.json', 'split', True)],
            'f-shorts': [('clothes/female_casualsuit02/female_casualsuit02.json', 'split', True)],
            'f-sport': [('clothes/female_sportsuit01/female_sportsuit01.json', 'split', True)],
            'f-sleeveless': [('clothes/Sleeveless/Sleeveless.json', 'shirt', False), ('clothes/Tightjeans/Tightjeans.json', 'pants', False)],
        },
    },
}


def align(a, b):
    """Smallest rotation taking direction a onto direction b."""
    a = a / np.linalg.norm(a)
    b = b / np.linalg.norm(b)
    ax = np.cross(a, b)
    s = np.linalg.norm(ax)
    if s < 1e-9:
        return np.eye(3)
    return rot(ax, math.atan2(s, float(a @ b)))


def rest_pose_rots(V):
    """The game's rest pose: arms hanging by the sides with soft elbows, hands
    straight off the forearms, fingers relaxed and gently curled.

    Each segment is turned onto a target direction; rotations are in the rest
    frame about the bone's head, so a child's rotation undoes its parent's."""
    rots = {}
    for side, s in (('L', 1), ('R', -1)):
        sh, el = joint(V, f'upperarm01.{side}____head'), joint(V, f'lowerarm01.{side}____head')
        wr = joint(V, f'wrist.{side}____head')
        knuckle = joint(V, f'finger3-1.{side}____head')
        up_t = np.array([s * math.sin(math.radians(11)), -math.cos(math.radians(11)), -0.02])
        fore_t = np.array([s * 0.07, -0.97, 0.24])
        hand_t = np.array([s * 0.0, -0.97, 0.2])
        R_up = align(el - sh, up_t)
        # Share the shoulder's turn with the shoulder bone for a smoother deltoid.
        ax = np.cross(el - sh, up_t)
        ang = math.acos(np.clip(float((el - sh) @ up_t) / np.linalg.norm(el - sh) / np.linalg.norm(up_t), -1, 1))
        rots[f'shoulder01.{side}'] = rot(ax, ang * 0.2)
        rots[f'upperarm01.{side}'] = rot(ax, ang * 0.8)
        R_fore = R_up.T @ align(R_up @ (wr - el), fore_t) @ R_up
        rots[f'lowerarm01.{side}'] = R_fore
        R_arm = R_up @ R_fore
        rots[f'wrist.{side}'] = R_arm.T @ align(R_arm @ (knuckle - wr), hand_t) @ R_arm
        # Fingers: curl toward the palm about an axis across the knuckles.
        across = joint(V, f'finger2-1.{side}____head') - joint(V, f'finger5-1.{side}____head')
        along = knuckle - wr
        palm = np.cross(along, across) * s
        axis = np.cross(along, palm) if palm[1] < 0 else np.cross(along, -palm)
        for f, (a1, a2, a3) in {2: (0.3, 0.45, 0.3), 3: (0.35, 0.5, 0.3), 4: (0.4, 0.5, 0.3), 5: (0.45, 0.5, 0.3)}.items():
            rots[f'finger{f}-1.{side}'] = rot(axis, a1)
            rots[f'finger{f}-2.{side}'] = rot(axis, a2)
            rots[f'finger{f}-3.{side}'] = rot(axis, a3)
        rots[f'finger1-2.{side}'] = rot(axis, 0.2)
        rots[f'finger1-3.{side}'] = rot(axis, 0.25)
    return rots


def uv_islands(faces):
    """Connected fabric panels: faces sharing a UV vertex belong together."""
    parent = {}

    def find(a):
        while parent.setdefault(a, a) != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for _, uvs, _ in faces:
        uvs = list(uvs)
        for u in uvs[1:]:
            ra, rb = find(uvs[0]), find(u)
            if ra != rb:
                parent[ra] = rb
    return [find(list(uvs)[0]) for _, uvs, _ in faces]


LEG_BONES = {GAME_INDEX[n] for n in ('thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR')}
TORSO_BONES = {GAME_INDEX[n] for n in ('spine', 'chest', 'neck', 'upperArmL', 'forearmL', 'upperArmR', 'forearmR')}
BODY_GAME_BONE = np.array([MH_TO_GAME.get(int(i), 0) for i in BASE_IDX[np.arange(NV), np.argmax(BASE_W, 1)]])


def split_panels(d, faces, img):
    """Per face: True for shirt, False for pants. Panels covering the legs are
    pants, panels over the torso and arms shirt; panels only at the hips go
    with whichever side their fabric colour matches."""
    ref = np.array(d['ref_vIdxs'])[:, 0]
    bone = BODY_GAME_BONE[ref]
    isl = uv_islands(faces)
    uv = np.array(d['uvs'][0], dtype=np.float64).reshape(-1, 2)
    px = np.asarray(img.convert('RGB')).astype(np.float64)
    h, w, _ = px.shape

    def colour(uvs):
        c = uv[list(uvs)].mean(0)
        return px[int(np.clip((1 - c[1]) * (h - 1), 0, h - 1)), int(np.clip(c[0] * (w - 1), 0, w - 1))]

    groups = {}
    for (vs, uvs, _), k in zip(faces, isl):
        g = groups.setdefault(k, {'legs': 0, 'torso': 0, 'n': 0, 'col': []})
        for v in vs:
            g['legs'] += bone[v] in LEG_BONES
            g['torso'] += bone[v] in TORSO_BONES
            g['n'] += 1
        g['col'].append(colour(uvs))
    side = {}
    for k, g in groups.items():
        if g['legs'] / g['n'] > 0.3:
            side[k] = False
        elif g['torso'] / g['n'] > 0.5:
            side[k] = True
    known = {v: [np.mean(groups[k]['col'], 0) for k in side if side[k] == v] for v in (True, False)}
    for k, g in groups.items():
        if k in side:
            continue
        c = np.mean(g['col'], 0)
        dist = {v: min((np.abs(c - m).sum() for m in known[v]), default=1e9) for v in (True, False)}
        side[k] = dist[True] <= dist[False]
    return [side[k] for k in isl]


def clean_prints(img, faces, d, keep):
    """Paint out logos and trim on the kept panels: texels far from their
    panel's typical colour take that colour."""
    from PIL import ImageDraw
    a = np.asarray(img.convert('RGB')).astype(np.float64).copy()
    h, w, _ = a.shape
    uv = np.array(d['uvs'][0], dtype=np.float64).reshape(-1, 2)
    isl = uv_islands(faces)
    for k in set(i for i, kp in zip(isl, keep) if kp):
        mask = Image.new('L', (w, h), 0)
        dr = ImageDraw.Draw(mask)
        for (vs, uvs, _), i in zip(faces, isl):
            if i == k:
                dr.polygon([(uv[u, 0] * w, (1 - uv[u, 1]) * h) for u in uvs], fill=255)
        m = np.asarray(mask.filter(ImageFilter.MinFilter(3))) > 0
        if m.sum() < 50:
            continue
        med = np.median(a[m], 0)
        off = (np.abs(a - med).sum(2) > 70) & m
        off = np.asarray(Image.fromarray((off * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0
        a[off & m] = med
    return Image.fromarray(a.astype(np.uint8))


def hair_detail(img):
    """Hair texture as neutral grey with its alpha, so the material colour sets the hair colour."""
    a = np.asarray(img.convert('RGBA')).astype(np.float64) / 255
    lum = a[..., :3] @ np.array([0.299, 0.587, 0.114])
    used = a[..., 3] > 0.5
    lum = np.clip(lum / max(lum[used].mean(), 1e-3) * 0.62, 0, 1)
    return Image.fromarray((np.dstack([lum, lum, lum, a[..., 3]]) * 255).astype(np.uint8), 'RGBA')


def build(build_id):
    spec, wardrobe = BUILDS[build_id], WARDROBE[build_id]
    print('building', build_id)
    V = shaped(spec)
    T = pose_transforms(V, rest_pose_rots(V))
    VP = skin(V, BASE_IDX, BASE_W, T)

    def pjoint(n):
        i = MH_NAMES.index(n)
        p = mh_parent(i)
        h = joint(V, n + '____head')
        if p < 0:
            return h
        R, t = T[p]
        return R @ h + t

    heads = {g: pjoint(mh) for g, _, mh in GAME_BONES}
    cache = {}

    def fitted(rel):
        """A proxy fitted to the posed body: (data, points, MH bone idx, weights)."""
        if rel not in cache:
            d = load_proxy(rel)
            k = d.get('influencesPerVertex', 4)
            cache[rel] = (d, fit_proxy(d, VP), real_idx(np.array(d['skinIndices']).reshape(-1, k)),
                          np.array(d['skinWeights'], dtype=np.float64).reshape(-1, k))
        return cache[rel]

    # Units: decimetres -> metres, feet on the ground, hips over the origin, exact height.
    ymin = min(VP[:, 1].min(), fitted(wardrobe['shoes'])[1][:, 1].min())
    crown = VP[:, 1].max()
    scale = spec['height_m'] / ((crown - ymin) * 0.1) * 0.1
    origin = np.array([0.0, ymin, heads['hips'][2]])

    def tx(p):
        return (p - origin) * scale

    glb = GLB()
    nodes = glb.g['nodes']
    # Skeleton: translation-only joints.
    for g, parent, _ in GAME_BONES:
        h = tx(heads[g])
        ph = tx(heads[parent]) if parent else np.zeros(3)
        nodes.append({'name': g, 'translation': (h - ph).tolist()})
    for i, (g, parent, _) in enumerate(GAME_BONES):
        if parent:
            nodes[GAME_INDEX[parent]].setdefault('children', []).append(i)
    ibm = np.zeros((len(GAME_BONES), 16), np.float32)
    for i, (g, _, _) in enumerate(GAME_BONES):
        m = np.eye(4)
        m[:3, 3] = -tx(heads[g])
        ibm[i] = m.T.reshape(-1)
    glb.g['skins'].append({'joints': list(range(len(GAME_BONES))), 'inverseBindMatrices': glb.accessor(ibm, 'MAT4'), 'skeleton': 0})
    root = len(nodes)
    nodes.append({'name': build_id, 'children': [0]})
    glb.g['scenes'][0]['nodes'] = [root]

    def add_mesh(label, a, material, attrs=None):
        """Adds a skinned mesh; `attrs` reuses another mesh's vertex accessors. Returns the accessors."""
        if len(a['index']) == 0:
            return attrs
        if attrs is None:
            # Compact vertex data (KHR_mesh_quantization): byte normals, 16-bit UVs, byte joints and weights.
            for k in ('extensionsUsed', 'extensionsRequired'):
                glb.g.setdefault(k, [])
                if 'KHR_mesh_quantization' not in glb.g[k]:
                    glb.g[k].append('KHR_mesh_quantization')
            wq = np.round(a['weights'] * 255).astype(np.int32)
            wq[:, 0] += 255 - wq.sum(1)
            attrs = {
                'POSITION': glb.accessor(a['position'], 'VEC3', 34962, True),
                'NORMAL': glb.accessor(np.round(a['normal'] * 127).astype(np.int8), 'VEC3', 34962, normalized=True),
                'TEXCOORD_0': glb.accessor(np.round(np.clip(a['uv'], 0, 1) * 65535).astype(np.uint16), 'VEC2', 34962, normalized=True),
                'JOINTS_0': glb.accessor(a['joints'].astype(np.uint8), 'VEC4', 34962),
                'WEIGHTS_0': glb.accessor(np.clip(wq, 0, 255).astype(np.uint8), 'VEC4', 34962, normalized=True),
            }
        ind = a['index'].astype(np.uint16) if a['index'].max() < 65535 else a['index']
        glb.g['meshes'].append({'name': label, 'primitives': [{'attributes': attrs, 'indices': glb.accessor(ind, 'SCALAR', 34963), 'material': material}]})
        nodes.append({'name': label, 'mesh': len(glb.g['meshes']) - 1, 'skin': 0})
        nodes[root]['children'].append(len(nodes) - 1)
        return attrs

    def uv_of(d):
        uv = np.array(d['uvs'][0], dtype=np.float64).reshape(-1, 2)
        uv[:, 1] = 1 - uv[:, 1]
        return uv

    def material(name, tex, rough, normal=None, alpha=False, double=False):
        m = {'name': name, 'pbrMetallicRoughness': {'baseColorTexture': {'index': tex}, 'metallicFactor': 0, 'roughnessFactor': rough}}
        if normal is not None:
            m['normalTexture'] = {'index': normal}
        if alpha:
            m['alphaMode'] = 'MASK'
            m['alphaCutoff'] = 0.35
        if double:
            m['doubleSided'] = True
        return glb.material(m)

    tex_cache = {}

    def normal_of(d):
        key = ('n', id(d))
        if key not in tex_cache:
            tex_cache[key] = normal_image(d)
        return tex_cache[key]

    def normal_image(d):
        n = d['materials'][0].get('mapNormal')
        if n and os.path.exists(os.path.join(d['_dir'], n)):
            return glb.webp(Image.open(os.path.join(d['_dir'], n)).convert('RGB'), 85)
        return None

    def garment_texture(d, shirt_faces=None, clean=False):
        """Neutral detail texture for a garment, one per proxy; `clean` paints out prints on its shirt panels."""
        key = ('t', id(d), clean)
        if key not in tex_cache:
            img = Image.open(os.path.join(d['_dir'], d['materials'][0]['mapDiffuse']))
            if clean:
                img = clean_prints(img, parse_faces(d), d, shirt_faces)
            tex_cache[key] = glb.webp(detail_map(img, 0.5).convert('RGB'), 85)
        return tex_cache[key]

    def add_garment(label, d, P, idx, w, keep=None):
        gi, gw = game_weights(idx, w)
        add_mesh(label, build_primitive(tx(P), uv_of(d), parse_faces(d), gi, gw, keep), None)

    # Eyes, eyebrows, eyelashes.
    d, P, idx, w = fitted('eyes/HighPolyEyes/HighPolyEyes.json')
    gi, gw = game_weights(idx, w)
    eye_tex = glb.webp(Image.open(os.path.join(d['_dir'], 'textures', wardrobe['eyes'])).convert('RGBA'), 90)
    add_mesh('eyes', build_primitive(tx(P), uv_of(d), outward(parse_faces(d), P), gi, gw), material('eyes', eye_tex, 0.15, alpha=True))
    for key, rel, hair_tint in (('eyebrows', wardrobe['eyebrows'], True), ('eyelashes', 'eyelashes/Eyelashes01/Eyelashes01.json', False)):
        d, P, idx, w = fitted(rel)
        gi, gw = game_weights(idx, w)
        img = Image.open(os.path.join(d['_dir'], d['materials'][0]['mapDiffuse']))
        t = glb.webp(hair_detail(img) if hair_tint else img.convert('RGBA'))
        add_mesh(key, build_primitive(tx(P), uv_of(d), parse_faces(d), gi, gw), material(key, t, 0.55, alpha=True, double=True))

    # Hair styles: neutral grey, tinted at runtime.
    for hid, rel in wardrobe['hair'].items():
        d, P, idx, w = fitted(rel)
        gi, gw = game_weights(idx, w)
        t = glb.webp(hair_detail(Image.open(os.path.join(d['_dir'], d['materials'][0]['mapDiffuse']))))
        add_mesh(f'hair_{hid}', build_primitive(tx(P), uv_of(d), parse_faces(d), gi, gw), material('hair', t, 0.5, alpha=True, double=True))

    # Shoes.
    d, P, idx, w = fitted(wardrobe['shoes'])
    gi, gw = game_weights(idx, w)
    add_mesh('shoes', build_primitive(tx(P), uv_of(d), parse_faces(d), gi, gw), material('shoes', garment_texture(d), 0.6, normal_of(d)))
    shoe_hide = np.array(d['metadata']['deleteVerts'], bool)

    # Outfits, each with its own body (skin under the clothes removed).
    gi_b, gw_b = game_weights(BASE_IDX, BASE_W)
    body_faces = [f for f in BASE_FACES if f[2] == BODY_MAT]
    buv = BASE_UV.copy()
    buv[:, 1] = 1 - buv[:, 1]
    VPt = tx(VP)
    body_full = None
    body_tris = []
    for oid, garments in wardrobe['outfits'].items():
        hide = shoe_hide.copy()
        parts = []
        for rel, role, clean in garments:
            d, P, idx, w = fitted(rel)
            hide |= np.array(d['metadata']['deleteVerts'], bool)
            faces = parse_faces(d)
            if role in ('split', 'shirt-only'):
                img = Image.open(os.path.join(d['_dir'], d['materials'][0]['mapDiffuse']))
                up = split_panels(d, faces, img)
                tri_up = [u for (vs, _, _), u in zip(faces, up) for _ in range(2 if len(vs) == 4 else 1)]
                parts.append(('shirt', d, P, idx, w, tri_up, faces, up, clean))
                if role == 'split':
                    parts.append(('pants', d, P, idx, w, [not u for u in tri_up], faces, up, clean))
            else:
                n = sum(2 if len(vs) == 4 else 1 for vs, _, _ in faces)
                parts.append(('pants' if role in ('pants', 'overalls') else 'shirt', d, P, idx, w, [True] * n, faces, [True] * len(faces), clean))
        # Shirts lie over the pants' waistband; overalls lie over the shirt.
        pants_top = max((P[[v for (vs, _, _), k in zip(f, kf) if k for v in vs]][:, 1].max() for part, d, P, _, _, _, f, kf, _ in parts if part == 'pants'), default=None)
        roles = [r for _, r, _ in garments]
        for part, d, P, idx, w, keep, faces, keep_faces, clean in parts:
            if part == 'shirt' and pants_top is not None and 'overalls' not in roles:
                P = lift_over(P, faces, pants_top + 0.1, 0.07, keep)
            if part == 'pants' and 'overalls' in roles:
                P = lift_over(P, faces, 1e9, 0.12)
            gi, gw = game_weights(idx, w)
            t = garment_texture(d, keep_faces, clean)
            add_mesh(f'{part}_{oid}', build_primitive(tx(P), uv_of(d), faces, gi, gw, keep), material(part, t, 0.85, normal_of(d)))
        keep = []
        for vs, uvs, _ in body_faces:
            k = not all(hide[v] for v in vs)
            keep.extend([k] * (2 if len(vs) == 4 else 1))
        if body_full is None:
            body_full = build_primitive(VPt, buv, body_faces, gi_b, gw_b, tri_map=body_tris)
            # Skin textures ship as separate images; the model carries the first.
            body_mat = material('skin', glb.image(skin_jpeg(wardrobe, next(iter(wardrobe['skins'])), body_full), 'image/jpeg'), 0.62)
            body_attrs = None
        sub = np.array([t for t, k in zip(body_tris, keep) if k and t is not None], dtype=np.uint32).reshape(-1)
        body_attrs = add_mesh(f'body_{oid}', {**body_full, 'index': sub}, body_mat, body_attrs)

    os.makedirs(OUT, exist_ok=True)
    for tone in wardrobe['skins']:
        with open(os.path.join(OUT, f'{build_id}-skin-{tone}.jpg'), 'wb') as f:
            f.write(skin_jpeg(wardrobe, tone, body_full))
    out = os.path.join(OUT, f'{build_id}.glb')
    glb.write(out)
    print('  wrote', out, round(os.path.getsize(out) / 1e6, 2), 'MB')


def skin_jpeg(wardrobe, tone, body):
    img = np.asarray(Image.open(os.path.join(DATA, wardrobe['skins'][tone])).convert('RGB')).astype(np.float64)
    if wardrobe['stubble']:
        img = paint_stubble(img, body)
    return png_bytes(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)), 'JPEG', quality=88)


def paint_stubble(sk, body):
    """Darken the skin texture along the jaw, chin and upper lip: light stubble.
    The region is found from facial landmarks of the shaped head."""
    from PIL import ImageDraw
    h, w, _ = sk.shape
    P, uv, tri = body['position'], body['uv'], body['index'].reshape(-1, 3)
    head = body['joints'][:, 0] == GAME_INDEX['head']
    front = head & (P[:, 2] > np.median(P[head, 2]))
    nose = P[front][np.argmax(P[front, 2])]  # nose tip
    chin = P[front & (np.abs(P[:, 0]) < 0.01)][:, 1].min()
    rel_y = (P[:, 1] - chin) / (nose[1] - chin)  # 0 at the chin, 1 at the nose tip
    x, z = np.abs(P[:, 0]), P[:, 2] - nose[2]
    jaw = smooth(-0.12, 0.02, rel_y) * (1 - smooth(0.82, 0.95, rel_y + (x > 0.03) * 0.12))
    jaw *= smooth(-0.11, -0.085, z) * (1 - smooth(0.062, 0.072, x)) * head
    # Clear around the lips.
    mouth_y = 0.42
    lips = (1 - smooth(0.018, 0.026, x)) * (1 - smooth(0.1, 0.17, np.abs(rel_y - mouth_y))) * smooth(-0.03, -0.018, z)
    m = np.clip(jaw - lips * 1.5, 0, 1)
    canvas = Image.new('L', (w, h), 0)
    dr = ImageDraw.Draw(canvas)
    for t in tri:
        mv = m[t].mean()
        if mv > 0.01:
            dr.polygon([(uv[i, 0] * w, uv[i, 1] * h) for i in t], fill=int(mv * 255))
    mask = np.asarray(canvas.filter(ImageFilter.GaussianBlur(3))).astype(np.float64) / 255
    grain = np.random.default_rng(3).random((h, w)) * 0.4 + 0.6
    beard = np.array([58, 45, 38], dtype=np.float64)
    k = (mask * 0.6 * grain)[..., None]
    return sk * (1 - k) + beard * k


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


if __name__ == '__main__':
    for b in sys.argv[3:] or list(BUILDS):
        build(b)
