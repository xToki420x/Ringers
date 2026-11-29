import type { Build } from '../render/characterModels';

/**
 * Wardrobe and looks for the player's pitcher. Each item fits one build (the
 * male or female model). Items marked 'career' are earned on the career
 * ladder (see unlocks.ts); the rest are available from the start.
 */

export interface CosmeticItem {
  id: string;
  name: string;
  build: Build;
  unlock: 'free' | 'career';
}

export const OUTFITS: CosmeticItem[] = [
  { id: 'm-tee', name: 'Tee & work pants', build: 'male', unlock: 'free' },
  { id: 'm-whitetee', name: 'White tee & jeans', build: 'male', unlock: 'free' },
  { id: 'm-longsleeve', name: 'Long sleeve & jeans', build: 'male', unlock: 'career' },
  { id: 'm-plaid', name: 'Plaid shirt & jeans', build: 'male', unlock: 'career' },
  { id: 'm-jacket', name: 'Field jacket & jeans', build: 'male', unlock: 'career' },
  { id: 'm-overalls', name: 'Work overalls', build: 'male', unlock: 'career' },
  { id: 'f-tank', name: 'Tank & leggings', build: 'female', unlock: 'free' },
  { id: 'f-tee', name: 'Tee & jeans', build: 'female', unlock: 'free' },
  { id: 'f-shorts', name: 'Tee & denim shorts', build: 'female', unlock: 'career' },
  { id: 'f-sport', name: 'Sport top & leggings', build: 'female', unlock: 'career' },
  { id: 'f-sleeveless', name: 'Sleeveless blouse & jeans', build: 'female', unlock: 'career' },
];

export const outfitById = (id: string) => OUTFITS.find((o) => o.id === id);
