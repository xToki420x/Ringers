/**
 * Keeps a Map as a small most-recently-used cache: the entries whose values
 * are in `keep` move to the back, then the oldest entries beyond `max` are
 * removed and handed to `evict`.
 */
export function trimRecent<K, V>(cache: Map<K, V>, keep: readonly V[], max: number, evict: (v: V) => void) {
  // Snapshot first: re-inserting while iterating a Map would visit the same entries forever.
  for (const [k, v] of [...cache].filter(([, v]) => keep.includes(v))) {
    cache.delete(k);
    cache.set(k, v);
  }
  while (cache.size > max) {
    const [k, v] = cache.entries().next().value!;
    cache.delete(k);
    evict(v);
  }
}
