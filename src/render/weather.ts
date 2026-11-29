import * as THREE from 'three';
import { PLANT_WIND } from './grassMaterial';
import type { Quality } from './textures';
import { setTreeWind } from './trees';

/**
 * Weather the player can see: falling rain and how hard the wind moves the
 * scenery.
 *
 * Rain is one draw call of thin camera-facing streaks. Every drop lives in a
 * box that travels with the camera; its position is a pure function of a
 * per-drop seed and the clock (wrapped into the box in the vertex shader), so
 * nothing is updated on the CPU but a few uniforms. Streaks are built along
 * the fall velocity and widened across the line of sight with a guarded
 * cross product, so no vertex can ever take a NaN.
 */

/** How the wind moves scenery: direction × strength in the ground plane (strength 1 = the gentle default), and whether there is a real wind to point flags downwind. */
export const SWAY = { x: 0.8, z: 0.6, strength: 1, blowing: false };

/**
 * Point the scenery's wind: `x`, `z` the air velocity (m/s), `perMs` sway
 * strength per m/s. Still air restores the gentle default breeze.
 */
export function setSceneWind(x: number, z: number, perMs: number) {
  const speed = Math.hypot(x, z);
  if (!(speed > 0.05) || !Number.isFinite(perMs)) {
    Object.assign(SWAY, { x: 0.8, z: 0.6, strength: 1, blowing: false });
  } else {
    const k = Math.max(1, speed * perMs);
    Object.assign(SWAY, { x: (x / speed) * k, z: (z / speed) * k, strength: k, blowing: true });
  }
  // Lawn plants are short and stiff: they move less than branches and flags.
  const g = Math.min(2.2, Math.sqrt(SWAY.strength));
  PLANT_WIND.value.set((SWAY.x / SWAY.strength) * g, (SWAY.z / SWAY.strength) * g);
  setTreeWind(SWAY.x, SWAY.z);
}

const DROPS: Record<Quality, number> = { high: 5000, medium: 3400, low: 1700 };
/** Rain box (m), centred a little ahead of the camera where the view is. */
const BOX = new THREE.Vector3(22, 11, 22);
const AHEAD = 7;
/** Fall speed of a raindrop (m/s). */
const FALL = 8.5;

const VS = /* glsl */ `
attribute vec3 seed;
attribute vec3 corner;
uniform float uTime;
uniform vec3 uBox;
uniform vec3 uVel;
uniform vec3 uCenter;
uniform float uLen;
uniform float uWidth;
varying vec2 vCorner;
varying float vFade;
void main() {
  vec3 vel = uVel * (0.85 + 0.3 * corner.z);
  vec3 p = seed * uBox + vel * uTime;
  // Wrap every drop into the box (centred ahead of the camera).
  p = mod(p - uCenter + 0.5 * uBox, uBox) - 0.5 * uBox + uCenter;
  vec3 toCam = cameraPosition - p;
  float dist = length(toCam);
  float speed = max(length(vel), 1e-3);
  vec3 dir = vel / speed;
  vec3 side = cross(dir, toCam);
  float sl = length(side);
  side = sl > 1e-4 ? side / sl : vec3(1.0, 0.0, 0.0);
  // Far streaks are drawn wider (and a little longer) so they stay visible.
  float grow = 0.7 + 0.09 * dist;
  vec3 pos = p - dir * (uLen * (0.8 + 0.035 * dist) * corner.y) + side * (uWidth * grow * corner.x);
  vCorner = corner.xy;
  // Fade out right at the lens (huge blurry streaks) and toward the box edge.
  vFade = smoothstep(0.5, 1.6, dist) * (1.0 - smoothstep(0.32, 0.5, max(abs(p.x - uCenter.x) / uBox.x, abs(p.z - uCenter.z) / uBox.z)));
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
}
`;

const FS = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vCorner;
varying float vFade;
void main() {
  float across = 1.0 - abs(vCorner.x);
  float along = 1.0 - vCorner.y;
  float a = uOpacity * vFade * across * across * (0.25 + 0.75 * along);
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`;

export class Rain {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    uTime: { value: 0 },
    uBox: { value: BOX.clone() },
    uVel: { value: new THREE.Vector3(0, -FALL, 0) },
    uCenter: { value: new THREE.Vector3() },
    uLen: { value: 0.24 },
    uWidth: { value: 0.0045 },
    uColor: { value: new THREE.Color(0.78, 0.82, 0.88) },
    uOpacity: { value: 0.32 },
  };
  private time = 0;
  private readonly ahead = new THREE.Vector3();

  constructor(q: Quality) {
    const n = DROPS[q];
    const seeds = new Float32Array(n * 4 * 3);
    const corners = new Float32Array(n * 4 * 3);
    const index = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const s = [Math.random(), Math.random(), Math.random()];
      const k = Math.random();
      const quad = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
      for (let v = 0; v < 4; v++) {
        seeds.set(s, (i * 4 + v) * 3);
        corners.set([quad[v][0], quad[v][1], k], (i * 4 + v) * 3);
      }
      index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    const g = new THREE.BufferGeometry();
    // Positions are computed in the shader; this attribute only sizes the draw.
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 4 * 3), 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seeds, 3));
    g.setAttribute('corner', new THREE.BufferAttribute(corners, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VS,
      fragmentShader: FS,
      transparent: true,
      depthWrite: false,
      // Streak winding depends on which side of the drop the camera is: draw both faces.
      side: THREE.DoubleSide,
      fog: false,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.visible = false;
  }

  set visible(on: boolean) {
    this.mesh.visible = on;
  }

  /** Drops drift with the wind as they fall (air velocity in the ground plane, m/s). */
  setWind(x: number, z: number) {
    this.uniforms.uVel.value.set(Number.isFinite(x) ? x * 0.8 : 0, -FALL, Number.isFinite(z) ? z * 0.8 : 0);
  }

  /** Streak colour and strength for the light (brighter under floodlights at night). */
  setLight(night: boolean) {
    this.uniforms.uColor.value.setRGB(night ? 0.85 : 0.74, night ? 0.86 : 0.78, night ? 0.82 : 0.85);
    this.uniforms.uOpacity.value = night ? 0.45 : 0.36;
  }

  update(dt: number, camera: THREE.Camera) {
    // Wrapped well before float precision matters; a wrap reshuffles the drops for one frame.
    this.time = (this.time + dt) % 600;
    this.uniforms.uTime.value = this.time;
    camera.getWorldDirection(this.ahead);
    this.ahead.y = 0;
    const l = this.ahead.length();
    this.uniforms.uCenter.value.copy(camera.position).addScaledVector(this.ahead, l > 1e-4 ? AHEAD / l : 0);
  }
}
