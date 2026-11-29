import { describe, expect, it } from 'vitest';
import { trimRecent } from '../src/core/lru';

describe('trimRecent', () => {
  it('keeps the values in use and evicts the oldest others', () => {
    const cache = new Map<string, number>([['a', 1], ['b', 2], ['c', 3], ['d', 4]]);
    const gone: number[] = [];
    trimRecent(cache, [1, 2], 3, (v) => gone.push(v));
    expect(gone).toEqual([3]);
    expect([...cache.keys()]).toEqual(['d', 'a', 'b']);
  });

  it('terminates when everything is in use', () => {
    const cache = new Map([['a', 1], ['b', 2]]);
    trimRecent(cache, [1, 2], 8, () => {});
    expect(cache.size).toBe(2);
  });
});
