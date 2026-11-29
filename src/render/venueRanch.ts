import * as THREE from 'three';
import { buildGround, type VenueContext, type VenueScene } from './venueKit';

export function buildRanch(ctx: VenueContext): VenueScene {
  const group = new THREE.Group();
  const grass = buildGround(ctx, 'dry', group);
  return { group, scoreboards: [], crowd: null, setLighting() {}, update(_dt, time) { grass.update(time); } };
}
