import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import ScrollRow from "./ScrollRow";

function renderRow(count = 3) {
  return render(
    <ScrollRow label="Propuestas por plantilla">
      {Array.from({ length: count }, (_, index) => (
        <article key={index}>Plantilla {index + 1}</article>
      ))}
    </ScrollRow>,
  );
}

/** jsdom has no layout: give the track and its items the geometry of a phone-width row. */
function mockLayout(track: HTMLElement, itemWidth: number, gap: number, viewport: number) {
  const items = Array.from(track.children) as HTMLElement[];
  items.forEach((item, index) => {
    Object.defineProperty(item, "offsetLeft", { configurable: true, value: index * (itemWidth + gap) });
  });
  Object.defineProperty(track, "clientWidth", { configurable: true, value: viewport });
  Object.defineProperty(track, "scrollWidth", { configurable: true, value: items.length * itemWidth + (items.length - 1) * gap });
}

describe("ScrollRow", () => {
  const scrollTo = vi.fn();

  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, writable: true, value: scrollTo });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  });

  it("renders every item inside a named group with a '1 de N' pager", () => {
    renderRow(3);

    const group = screen.getByRole("group", { name: "Propuestas por plantilla" });
    expect(group.textContent).toContain("Plantilla 3");
    expect(screen.getByText("1 de 3")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Anterior" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Siguiente" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("moves one item per click and disables the arrows at the ends", () => {
    renderRow(3);
    const next = screen.getByRole("button", { name: "Siguiente" }) as HTMLButtonElement;
    const previous = screen.getByRole("button", { name: "Anterior" }) as HTMLButtonElement;

    fireEvent.click(next);
    expect(screen.getByText("2 de 3")).toBeTruthy();
    expect(previous.disabled).toBe(false);
    expect(scrollTo).toHaveBeenCalledTimes(1);

    fireEvent.click(next);
    expect(screen.getByText("3 de 3")).toBeTruthy();
    expect(next.disabled).toBe(true);

    fireEvent.click(previous);
    expect(screen.getByText("2 de 3")).toBeTruthy();
    expect(next.disabled).toBe(false);
  });

  it("scrolls the track to the next item's position", () => {
    renderRow(3);
    const track = screen.getByRole("group", { name: "Propuestas por plantilla" }).querySelector("[data-scroll-track]") as HTMLElement;
    mockLayout(track, 280, 12, 320);

    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));

    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ left: 292 }));
    expect(screen.getByText("2 de 3")).toBeTruthy();
  });

  it("follows manual scrolling once the scroll settles", () => {
    vi.useFakeTimers();
    renderRow(3);
    const track = screen.getByRole("group", { name: "Propuestas por plantilla" }).querySelector("[data-scroll-track]") as HTMLElement;
    mockLayout(track, 280, 12, 320);

    Object.defineProperty(track, "scrollLeft", { configurable: true, writable: true, value: 300 });
    fireEvent.scroll(track);
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.getByText("2 de 3")).toBeTruthy();

    // The last item can never reach the left edge: the end of the row counts as the last item.
    track.scrollLeft = 556;
    fireEvent.scroll(track);
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.getByText("3 de 3")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Siguiente" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("hides the pager when every item fits", () => {
    vi.useFakeTimers();
    renderRow(2);
    const track = screen.getByRole("group", { name: "Propuestas por plantilla" }).querySelector("[data-scroll-track]") as HTMLElement;
    mockLayout(track, 200, 12, 900);

    fireEvent.scroll(track);
    act(() => { vi.advanceTimersByTime(200); });

    expect(screen.queryByRole("button", { name: "Siguiente" })).toBeNull();
    expect(screen.queryByText("1 de 2")).toBeNull();
  });

  it("has no pager for a single item", () => {
    renderRow(1);
    expect(screen.queryByText("1 de 1")).toBeNull();
    expect(screen.queryByRole("button", { name: "Siguiente" })).toBeNull();
  });
});
