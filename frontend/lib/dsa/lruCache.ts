/**
 * O(1) Least Recently Used (LRU) Cache for hot lookup data
 * (active session tokens, frequently searched sermon topics).
 */
export class LRUCache<K, V> {
  private readonly capacity: number;
  private readonly cache = new Map<K, { value: V; expiresAt: number }>();

  constructor(capacity = 500) {
    this.capacity = Math.max(1, capacity);
  }

  get(key: K): V | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;

    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return undefined;
    }

    // Refresh recency in O(1)
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V, ttlMs = 60_000): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.capacity) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  delete(key: K): void {
    this.cache.delete(key);
  }

  clear(): void {
    this.cache.clear();
  }
}

export const hotSessionCache = new LRUCache<string, unknown>(1000);
export const hotSermonTopicCache = new LRUCache<string, unknown>(500);
