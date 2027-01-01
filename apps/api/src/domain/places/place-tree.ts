/** The rules of a property's tree of places, as pure functions over its rows. */
export const MAX_PLACE_DEPTH = 8;

export interface TreeNode {
  id: string;
  parentId: string | null;
}

export function byId<T extends TreeNode>(nodes: readonly T[]): Map<string, T> {
  return new Map(nodes.map((node) => [node.id, node]));
}

/** The node and everything above it, top first. */
export function lineage<T extends TreeNode>(nodes: Map<string, T>, id: string): T[] {
  const chain: T[] = [];
  const seen = new Set<string>();
  for (let node = nodes.get(id); node && !seen.has(node.id); node = node.parentId ? nodes.get(node.parentId) : undefined) {
    seen.add(node.id);
    chain.unshift(node);
  }
  return chain;
}

/** The node's own id and every id below it. */
export function branchIds(nodes: readonly TreeNode[], id: string): string[] {
  const children = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    children.set(node.parentId, [...(children.get(node.parentId) ?? []), node.id]);
  }
  const branch = new Set([id]);
  for (const current of branch) for (const child of children.get(current) ?? []) branch.add(child);
  return [...branch];
}

/** How many levels the branch under `id` has, the node itself included. */
export function branchHeight(nodes: readonly TreeNode[], id: string): number {
  const map = byId(nodes);
  const top = lineage(map, id).length;
  return Math.max(...branchIds(nodes, id).map((each) => lineage(map, each).length - top + 1));
}

/** Would putting `id` under `parentId` make it its own ancestor? */
export function makesCycle<T extends TreeNode>(nodes: Map<string, T>, id: string, parentId: string): boolean {
  return lineage(nodes, parentId).some((node) => node.id === id);
}

/** Parents before children, siblings by `sortOrder` then name. */
export function treeOrder<T extends TreeNode & { sortOrder: number; name: string }>(nodes: readonly T[]): T[] {
  const children = new Map<string | null, T[]>();
  for (const node of nodes) children.set(node.parentId, [...(children.get(node.parentId) ?? []), node]);
  const out: T[] = [];
  const visit = (parentId: string | null) => {
    const level = (children.get(parentId) ?? []).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    for (const node of level) {
      out.push(node);
      visit(node.id);
    }
  };
  visit(null);
  return out;
}
