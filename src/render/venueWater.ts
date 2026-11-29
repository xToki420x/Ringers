import * as THREE from 'three';
import type { Lighting } from './environment';
import type { Quality } from './textures';
import { waterNormal } from './venueTextures';

/**
 * Open water for the venues (lake, sea): a flat surface with drifting,
 * multi-scale ripples. Instead of reflecting the shared sky probe (built
 * for polished steel, with bright cloud banks), the water reflects its own
 * surroundings by Fresnel: the far shore (or the sea horizon) and the sky
 * above it in the current light, with the sun's glints on the ripples. It
 * turns clear toward the shore so the bed shows through. Every term is
 * bounded (no division by a vanishing length, no pow of a negative), so it
 * can never produce a NaN pixel.
 */

export interface WaterOptions {
  /** Deep-water colour (sRGB hex). */
  color: number;
  /**
   * GLSL expression in `vec2 p` (world x, z) for how close a point is to
   * the waterline: 0 in open water, 1 at the shore.
   */
  shore: string;
  /** Colour of the far shore seen in the water (sRGB hex); omit for an open sea horizon. */
  farShore?: number;
  /** Strength of the ripples' normals. */
  ripple?: number;
  /** Metres per ripple tile. */
  tile?: number;
}

export interface Water {
  mesh: THREE.Mesh;
  update(time: number): void;
  setLighting(L: Lighting): void;
}

/** Ripple water on `geo` (a horizontal surface in world coordinates). */
export function rippleWater(geo: THREE.BufferGeometry, q: Quality, opts: WaterOptions): Water {
  const tile = opts.tile ?? 16;
  const p = geo.getAttribute('position'), uv = geo.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
  const ripples = waterNormal(q).clone();
  ripples.needsUpdate = true;
  const ripple = opts.ripple ?? 0.16;
  const uniforms = {
    uSky: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uHills: { value: new THREE.Color() },
    uDrift: { value: new THREE.Vector2() },
  };
  const mat = new THREE.MeshStandardMaterial({
    color: opts.color,
    roughness: 0.12,
    metalness: 0,
    normalMap: ripples,
    normalScale: new THREE.Vector2(ripple, ripple),
    transparent: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWaterXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWaterXZ;\nuniform vec3 uSky, uHorizon, uHills;\nuniform vec2 uDrift;')
      // Three drifting, rotated scales of the same ripples, so the pattern never visibly repeats.
      .replace(
        '#include <normal_fragment_maps>',
        THREE.ShaderChunk.normal_fragment_maps.replace(
          'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
          'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;\nvec3 mapN2 = texture2D( normalMap, vNormalMapUv * 0.43 + uDrift ).xyz * 2.0 - 1.0;\nvec3 mapN3 = texture2D( normalMap, mat2( 0.8, 0.6, -0.6, 0.8 ) * vNormalMapUv * 0.19 - uDrift * 0.7 ).xyz * 2.0 - 1.0;\nmapN = vec3( ( mapN.xy * 0.55 + mapN2.xy * 0.35 + mapN3.xy * 0.3 ) / ( 1.0 + length( vViewPosition ) * 0.03 ), max( mapN.z, 0.2 ) );',
        ),
      )
      // The shared sky probe is replaced by the reflection below (scene.environment ignores envMapIntensity).
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nradiance = vec3(0.0);')
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 toEye = normalize(vViewPosition);
          vec3 r = inverseTransformDirection(reflect(-toEye, normal), viewMatrix);
          vec3 refl = mix(uHills, mix(uHorizon, uSky, smoothstep(0.15, 0.7, r.y)), smoothstep(0.05, 0.2, r.y));
          float fres = 0.03 + 0.97 * pow(1.0 - clamp(dot(normal, toEye), 0.0, 1.0), 5.0);
          outgoingLight = mix(outgoingLight, refl, fres);
          vec2 p = vWaterXZ;
          diffuseColor.a = mix(0.97, 0.35, clamp(${opts.shore}, 0.0, 1.0));
        }
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `water:${opts.shore}`;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  const far = opts.farShore === undefined ? null : new THREE.Color(opts.farShore);
  return {
    mesh,
    update(time) {
      ripples.offset.set(time * 0.01, time * 0.006);
      uniforms.uDrift.value.set(-time * 0.004, time * 0.0025);
    },
    setLighting(L) {
      uniforms.uHorizon.value.copy(L.fog);
      uniforms.uSky.value.copy(L.hemiSky).multiplyScalar(L.night ? 0.25 : 0.85);
      if (far) uniforms.uHills.value.copy(far).lerp(L.fog, 0.2).multiplyScalar(L.night ? 0.25 : 1);
      else uniforms.uHills.value.copy(L.fog).multiplyScalar(L.night ? 0.6 : 0.9);
    },
  };
}
