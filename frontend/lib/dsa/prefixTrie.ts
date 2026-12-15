/**
 * In-memory Trie (Prefix Tree) for sub-10ms prefix autocomplete
 * across member names, family codes, and sermons.
 */
class TrieNode<T> {
  children = new Map<string, TrieNode<T>>();
  items: T[] = [];
}

export class PrefixTrie<T> {
  private readonly root = new TrieNode<T>();

  insert(key: string, item: T): void {
    const normalized = key.trim().toLowerCase();
    if (!normalized) return;

    let node = this.root;
    for (const ch of normalized) {
      let next = node.children.get(ch);
      if (!next) {
        next = new TrieNode<T>();
        node.children.set(ch, next);
      }
      node = next;
    }
    node.items.push(item);
  }

  searchPrefix(prefix: string, limit = 15): T[] {
    const normalized = prefix.trim().toLowerCase();
    if (!normalized) return [];

    let node = this.root;
    for (const ch of normalized) {
      const next = node.children.get(ch);
      if (!next) return [];
      node = next;
    }

    const results: T[] = [];
    const dfs = (curr: TrieNode<T>) => {
      if (results.length >= limit) return;
      for (const item of curr.items) {
        results.push(item);
        if (results.length >= limit) return;
      }
      for (const child of curr.children.values()) {
        dfs(child);
        if (results.length >= limit) return;
      }
    };

    dfs(node);
    return results;
  }
}
