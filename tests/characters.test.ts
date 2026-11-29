import { describe, expect, it } from 'vitest';
import { castLooks, CHARACTERS, opponentLook, playerLook, sanitizeCharacter } from '../src/render/characters';
import { buildOfName } from '../src/game/roster';

describe('characters', () => {
  it('casts people in their own looks and computer opponents in theirs', () => {
    const cody = CHARACTERS.cody.look;
    const [a, b] = castLooks([{ look: cody, name: 'You', build: 'male' }, { name: 'Darlene Pruitt', build: 'female' }]);
    expect(a.id).toBe('cody');
    expect(b.build).toBe('female');
    // The same opponent always looks the same; different opponents differ.
    expect(opponentLook('Darlene Pruitt', 'female')).toEqual(b);
    expect(opponentLook('Marge Delaney', 'female').id).not.toBe(b.id);
    // Two people in the same look are told apart.
    const [c, d] = castLooks([{ look: cody, name: 'A', build: 'male' }, { look: cody, name: 'B', build: 'male' }]);
    expect(c.id).toBe('cody');
    expect(d.id).not.toBe('cody');
    expect(d.build).toBe('male');
  });

  it('keeps saved looks safe and only in owned outfits', () => {
    const base = CHARACTERS.sarah.look;
    const look = playerLook('sarah', { ...base, hair: 'bob', shirt: '#123456', outfit: 'f-sport', skin: 'nope' }, () => true);
    expect(look.hair).toBe('bob');
    expect(look.shirt).toBe('#123456');
    expect(look.skin).toBe(base.skin);
    expect(look.outfit).toBe('f-sport');
    expect(playerLook('sarah', { ...base, outfit: 'f-sport' }, () => false).outfit).toBe(base.outfit);
    // An outfit of the other build is refused.
    expect(playerLook('sarah', { ...base, outfit: 'm-plaid' }, () => true).outfit).toBe(base.outfit);
    expect(playerLook('cody', 'garbage', () => true).hair).toBe(CHARACTERS.cody.look.hair);
  });

  it('reads builds from first names', () => {
    expect(buildOfName('Darlene Pruitt')).toBe('female');
    expect(buildOfName('Marge Delaney')).toBe('female');
    expect(buildOfName('Gus Barlow')).toBe('male');
    expect(buildOfName('“Dead Center” Voss')).toBe('male');
    expect(buildOfName('')).toBe('male');
  });

  it('falls back to Cody for unknown saved characters', () => {
    expect(sanitizeCharacter('sarah')).toBe('sarah');
    expect(sanitizeCharacter('bob')).toBe('cody');
    expect(sanitizeCharacter(undefined)).toBe('cody');
    expect(CHARACTERS.cody.look.build).toBe('male');
    expect(CHARACTERS.sarah.look.build).toBe('female');
  });
});
