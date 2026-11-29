import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import femaleUrl from '../assets/characters/female.glb?url';
import femaleDark from '../assets/characters/female-skin-dark.jpg?url';
import femaleLight from '../assets/characters/female-skin-light.jpg?url';
import femaleOlive from '../assets/characters/female-skin-olive.jpg?url';
import maleUrl from '../assets/characters/male.glb?url';
import maleDark from '../assets/characters/male-skin-dark.jpg?url';
import maleLight from '../assets/characters/male-skin-light.jpg?url';
import maleOlive from '../assets/characters/male-skin-olive.jpg?url';
import { textureAnisotropy } from './textures';

/**
 * The pitchers' bodies: skinned models built from MakeHuman's CC0 assets by
 * tools/characters/build.py — one male, one female, each carrying its whole
 * wardrobe. Meshes are named `<part>_<variant>` (body_<outfit>,
 * shirt_<outfit>, pants_<outfit>, hair_<style>) plus shoes, eyes, eyebrows
 * and eyelashes; garments and hair are neutral grey, coloured per look. All
 * share the game's 17-bone rig with translation-only joints.
 */

export type Build = 'male' | 'female';

/** Skin textures shipped beside the models. */
export type SkinTexture = 'light' | 'olive' | 'dark';

const URLS: Record<Build, string> = { male: maleUrl, female: femaleUrl };
const SKINS: Record<Build, Record<SkinTexture, string>> = {
  male: { light: maleLight, olive: maleOlive, dark: maleDark },
  female: { light: femaleLight, olive: femaleOlive, dark: femaleDark },
};

export async function loadCharacterModels(): Promise<Record<Build, THREE.Group>> {
  const loader = new GLTFLoader();
  const [male, female] = await Promise.all([loader.loadAsync(URLS.male), loader.loadAsync(URLS.female)]);
  return { male: male.scene, female: female.scene };
}

const skinCache = new Map<string, THREE.Texture>();

/** A skin texture (loaded once, then shared). It fills in when the image arrives. */
export function skinTexture(build: Build, tone: SkinTexture): THREE.Texture {
  const url = SKINS[build][tone];
  let t = skinCache.get(url);
  if (!t) {
    t = new THREE.TextureLoader().load(url);
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = textureAnisotropy();
    skinCache.set(url, t);
  }
  return t;
}
