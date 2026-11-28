import { describe, expect, it } from "vitest";
import { dropSide, facingPairs, identityOrder, moveInOrder, movedPageIndices, reorderPages } from "./pageOrder";

describe("page order helpers", () => {
  it("builds the identity order for a page count", () => {
    expect(identityOrder(4)).toEqual([0, 1, 2, 3]);
    expect(identityOrder(0)).toEqual([]);
  });

  it("moves an item with splice semantics without mutating the input", () => {
    const order = [0, 1, 2, 3, 4];
    expect(moveInOrder(order, 0, 3)).toEqual([1, 2, 3, 0, 4]);
    expect(moveInOrder(order, 4, 1)).toEqual([0, 4, 1, 2, 3]);
    expect(moveInOrder(order, 2, 2)).toBe(order);
    expect(moveInOrder(order, -1, 2)).toBe(order);
    expect(moveInOrder(order, 1, 9)).toBe(order);
    expect(order).toEqual([0, 1, 2, 3, 4]);
  });

  it("marks the drop side: before the target when moving backwards, after it when moving forwards", () => {
    expect(dropSide(5, 2)).toBe("before");
    expect(dropSide(1, 4)).toBe("after");
    expect(dropSide(3, 3)).toBeNull();
  });

  it("groups positions into facing pairs exactly like the spread editor (1–2, 3–4, then a lone last page)", () => {
    expect(facingPairs(5)).toEqual([[0, 1], [2, 3], [4, null]]);
    expect(facingPairs(4)).toEqual([[0, 1], [2, 3]]);
    expect(facingPairs(0)).toEqual([]);
  });

  it("reports only explicitly moved pages whose position actually changed", () => {
    // Page 0 was dragged to the end; pages 1-3 merely shifted.
    const order = [1, 2, 3, 0];
    expect(movedPageIndices(order, new Set([0]))).toEqual(new Set([0]));
    // Page 2 was moved and then moved back to where it started.
    expect(movedPageIndices([0, 1, 2, 3], new Set([2]))).toEqual(new Set());
  });

  it("reorders pages, renumbers them 1..n and keeps slots and framing with their page", () => {
    const pages = [
      { pageNumber: 1, layoutKey: "FULL_1", slots: ["a"], slotPositions: { 0: { x: 10, y: 20, zoom: 2 } } },
      { pageNumber: 2, layoutKey: "GRID_2", slots: ["b", "c"] },
      { pageNumber: 3, layoutKey: "GRID_4", slots: ["d", null, null, "e"] },
    ];

    const result = reorderPages(pages, [2, 0, 1]);

    expect(result.map((page) => page.pageNumber)).toEqual([1, 2, 3]);
    expect(result.map((page) => page.layoutKey)).toEqual(["GRID_4", "FULL_1", "GRID_2"]);
    expect(result[0].slots).toEqual(["d", null, null, "e"]);
    expect(result[1].slotPositions).toEqual({ 0: { x: 10, y: 20, zoom: 2 } });
    expect(result[2].slots).toEqual(["b", "c"]);
    expect(pages[0].pageNumber).toBe(1);
  });

  it("ignores orders that are not a permutation of the current pages", () => {
    const pages = [{ pageNumber: 1 }, { pageNumber: 2 }];
    expect(reorderPages(pages, [0])).toBe(pages);
    expect(reorderPages(pages, [0, 0])).toBe(pages);
    expect(reorderPages(pages, [0, 2])).toBe(pages);
    expect(reorderPages(pages, [0, 1])).toBe(pages);
  });
});
