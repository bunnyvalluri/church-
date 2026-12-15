/**
 * Adjacency List graph for O(V + E) traversal of church leadership
 * hierarchies, small group/cell relationships, and NGO projects.
 */
export class AdjacencyGraph<T = string> {
  private readonly adj = new Map<string, Set<string>>();
  private readonly nodes = new Map<string, T>();

  addNode(id: string, data: T): void {
    this.nodes.set(id, data);
    if (!this.adj.has(id)) {
      this.adj.set(id, new Set());
    }
  }

  addEdge(parentId: string, childId: string): void {
    if (!this.adj.has(parentId)) this.adj.set(parentId, new Set());
    if (!this.adj.has(childId)) this.adj.set(childId, new Set());
    this.adj.get(parentId)!.add(childId);
  }

  /**
   * O(V + E) Breadth-First Search traversal from a root node.
   */
  traverseBFS(rootId: string): T[] {
    const visited = new Set<string>();
    const queue: string[] = [rootId];
    const result: T[] = [];
    visited.add(rootId);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const data = this.nodes.get(curr);
      if (data !== undefined) result.push(data);

      for (const neighbor of this.adj.get(curr) || []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }

    return result;
  }
}
