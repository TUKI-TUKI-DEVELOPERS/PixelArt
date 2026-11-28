/**
 * Pure helpers for reordering photobook pages.
 *
 * An "order" is an array of ORIGINAL page indices listed in their new
 * positions: `[2, 0, 1]` means the old third page now comes first.
 */

export type DropSide = "before" | "after";

export function identityOrder(length: number): number[] {
  return Array.from({ length }, (_, index) => index);
}

/** Moves the item at position `from` to position `to` (splice semantics). */
export function moveInOrder(order: number[], from: number, to: number): number[] {
  const inRange = (position: number) => Number.isInteger(position) && position >= 0 && position < order.length;
  if (from === to || !inRange(from) || !inRange(to)) return order;
  const next = [...order];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * With splice semantics the moved item lands BEFORE the target when it travels
 * backwards and AFTER it when it travels forwards.
 */
export function dropSide(from: number, to: number): DropSide | null {
  if (from === to) return null;
  return from > to ? "before" : "after";
}

/** Facing pairs of positions, paired exactly like the spread editor builds its spreads. */
export function facingPairs(length: number): Array<[number, number | null]> {
  const pairs: Array<[number, number | null]> = [];
  for (let position = 0; position < length; position += 2) {
    pairs.push([position, position + 1 < length ? position + 1 : null]);
  }
  return pairs;
}

/** Original indices the user explicitly moved and that no longer sit where they started. */
export function movedPageIndices(order: number[], explicitlyMoved: ReadonlySet<number>): Set<number> {
  const moved = new Set<number>();
  order.forEach((originalIndex, position) => {
    if (explicitlyMoved.has(originalIndex) && originalIndex !== position) moved.add(originalIndex);
  });
  return moved;
}

function isPermutation(order: number[], length: number): boolean {
  if (order.length !== length) return false;
  const seen = new Set<number>();
  for (const index of order) {
    if (!Number.isInteger(index) || index < 0 || index >= length || seen.has(index)) return false;
    seen.add(index);
  }
  return true;
}

/**
 * Returns the pages in the given order, renumbered 1..n. Slots and framing
 * travel with their page. Invalid or unchanged orders return the input as is.
 */
export function reorderPages<T extends { pageNumber: number }>(pages: T[], order: number[]): T[] {
  if (!isPermutation(order, pages.length)) return pages;
  if (order.every((originalIndex, position) => originalIndex === position)) return pages;
  return order.map((originalIndex, position) => ({ ...pages[originalIndex], pageNumber: position + 1 }));
}
