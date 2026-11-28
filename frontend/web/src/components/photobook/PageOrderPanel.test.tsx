import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import PageOrderPanel from "./PageOrderPanel";

// jsdom has no PointerEvent constructor: a MouseEvent with pointer fields is enough for React.
class TestPointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, { bubbles: true, cancelable: true, ...init });
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? "mouse";
  }
}

function pointer(target: EventTarget, type: string, init: PointerEventInit = {}) {
  act(() => { target.dispatchEvent(new TestPointerEvent(type, init)); });
}

const photo = (name: string) => ({ thumbnailUrl: `${name}-thumb.jpg`, url: `${name}.jpg`, preview: `${name}-preview.jpg` });

function makePages() {
  return [
    { pageNumber: 1, layoutKey: "FULL_1", slots: [photo("a")] },
    { pageNumber: 2, layoutKey: "GRID_2", slots: [{ thumbnailUrl: null, url: "b.jpg", preview: "b-preview.jpg" }, null] },
    { pageNumber: 3, layoutKey: "GRID_3", slots: [{ preview: "c-preview.jpg" }, null, null] },
    { pageNumber: 4, layoutKey: "GRID_4", slots: [photo("d"), null, null, null] },
    { pageNumber: 5, layoutKey: "FULL_1", slots: [null] },
  ];
}

function renderPanel({ isMobile = false, pages = makePages() } = {}) {
  const onApply = vi.fn();
  const onCancel = vi.fn();
  render(<PageOrderPanel pages={pages} isMobile={isMobile} accent="#804187" onApply={onApply} onCancel={onCancel} />);
  return { onApply, onCancel };
}

const page = (n: number) => screen.getByRole("button", { name: `Página ${n}` });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
});

describe("PageOrderPanel", () => {
  it("opens as a labelled dialog with the desktop copy and no changes yet", () => {
    renderPanel();

    expect(screen.getByRole("dialog", { name: "Ordenar páginas" })).toBeTruthy();
    expect(screen.getByText("Mantén presionada una página y arrástrala a su nuevo lugar. También puedes tocarla y usar las flechas.")).toBeTruthy();
    expect(screen.getByText("Sin cambios todavía")).toBeTruthy();
    expect(screen.getByText("Toca una página para moverla con flechas, o arrástrala.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cerrar" })).toBeTruthy();
  });

  it("groups the pages in facing pairs like the spread editor, five pairs per row on desktop", () => {
    renderPanel();

    expect(screen.getByText("Pág. 1 – 2")).toBeTruthy();
    expect(screen.getByText("Pág. 3 – 4")).toBeTruthy();
    expect(screen.getByText("Pág. 5")).toBeTruthy();
    const list = screen.getByRole("list", { name: "Páginas del photobook" });
    expect(list.style.gridTemplateColumns).toContain("repeat(5");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  });

  it("renders each page's real layout with its photo thumbnails, position badge and neutral empty slots", () => {
    renderPanel();

    const first = page(1);
    expect(first.querySelectorAll("[data-slot]")).toHaveLength(1);
    expect(first.querySelector("img")!.getAttribute("src")).toBe("a-thumb.jpg");
    expect(within(first).getByText("1")).toBeTruthy();

    // thumbnailUrl → url → preview fallback chain
    expect(page(2).querySelector("img")!.getAttribute("src")).toBe("b.jpg");
    expect(page(3).querySelector("img")!.getAttribute("src")).toBe("c-preview.jpg");

    expect(page(2).querySelectorAll("[data-slot]")).toHaveLength(2);
    expect(page(3).querySelectorAll("[data-slot]")).toHaveLength(3);
    expect(page(4).querySelectorAll("[data-slot]")).toHaveLength(4);
    expect(page(4).querySelectorAll("img")).toHaveLength(1);
    expect(page(5).querySelectorAll("img")).toHaveLength(0);
  });

  it("selects a page on tap and moves it one position per arrow press, disabling the arrows at the ends", () => {
    const { onApply } = renderPanel();

    fireEvent.click(page(1));
    expect(page(1).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Página 1")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Antes/ }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /Después/ }));
    expect(screen.getByText("Página 2")).toBeTruthy();
    expect(page(2).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("1 página movida")).toBeTruthy();
    // The moved page shows where it came from; the page that merely shifted does not.
    expect(within(page(2)).getByText("era 1")).toBeTruthy();
    expect(within(page(1)).queryByText(/era/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Después/ }));
    fireEvent.click(screen.getByRole("button", { name: /Después/ }));
    fireEvent.click(screen.getByRole("button", { name: /Después/ }));
    expect(screen.getByText("Página 5")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Después/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Antes/ }) as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Aplicar orden" }));
    expect(onApply).toHaveBeenCalledWith([1, 2, 3, 4, 0]);
  });

  it("counts every explicitly moved page in the header chip", () => {
    renderPanel();

    fireEvent.click(page(5));
    fireEvent.click(screen.getByRole("button", { name: /Antes/ }));
    fireEvent.click(page(1));
    fireEvent.click(screen.getByRole("button", { name: /Después/ }));

    expect(screen.getByText("2 páginas movidas")).toBeTruthy();
  });

  it("drops the badge when a page returns to its original place", () => {
    renderPanel();

    fireEvent.click(page(3));
    fireEvent.click(screen.getByRole("button", { name: /Después/ }));
    fireEvent.click(screen.getByRole("button", { name: /Antes/ }));

    expect(screen.getByText("Sin cambios todavía")).toBeTruthy();
    expect(screen.queryByText(/^era /)).toBeNull();
  });

  it("toggles the selection off when the selected page is tapped again", () => {
    renderPanel();

    fireEvent.click(page(2));
    fireEvent.click(page(2));

    expect(page(2).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("Toca una página para moverla con flechas, o arrástrala.")).toBeTruthy();
  });

  it("discards the draft on Cancelar and on the close button", () => {
    const { onApply, onCancel } = renderPanel();

    fireEvent.click(page(1));
    fireEvent.click(screen.getByRole("button", { name: /Después/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));

    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onApply).not.toHaveBeenCalled();
  });

  it("resets the draft with Deshacer cambios on desktop", () => {
    const { onApply } = renderPanel();
    const undo = screen.getByRole("button", { name: "Deshacer cambios" }) as HTMLButtonElement;
    expect(undo.disabled).toBe(true);

    fireEvent.click(page(1));
    fireEvent.click(screen.getByRole("button", { name: /Después/ }));
    expect(undo.disabled).toBe(false);
    fireEvent.click(undo);

    expect(screen.getByText("Sin cambios todavía")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Aplicar orden" }));
    expect(onApply).toHaveBeenCalledWith([0, 1, 2, 3, 4]);
  });

  it("uses a full-screen sheet with two pairs per row and the mobile hint on phones", () => {
    renderPanel({ isMobile: true });

    expect(screen.getByText("Mantén presionada una página y muévela. Para llevarla lejos, acércala al borde de arriba o de abajo y la lista se desplaza sola.")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Páginas del photobook" }).style.gridTemplateColumns).toContain("repeat(2");
    expect(screen.queryByRole("button", { name: "Deshacer cambios" })).toBeNull();

    fireEvent.click(page(1));
    const after = screen.getByRole("button", { name: /Después/ });
    expect(after.style.minHeight).toBe("44px");
  });

  it("drags a page with the mouse after a small movement and drops it after a later target", () => {
    const { onApply } = renderPanel();
    const target = page(4);
    document.elementFromPoint = vi.fn(() => target);

    pointer(page(1), "pointerdown", { clientX: 10, clientY: 10, button: 0 });
    pointer(window, "pointermove", { clientX: 12, clientY: 11 });
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();

    pointer(window, "pointermove", { clientX: 200, clientY: 40 });
    expect(document.querySelector("[data-drag-ghost]")).toBeTruthy();
    expect(page(1).getAttribute("data-drag-origin")).toBe("true");
    expect(target.querySelector('[data-drop-side="after"]')).toBeTruthy();

    pointer(window, "pointerup", { clientX: 200, clientY: 40 });
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    // The click that follows a drag must not select the page.
    fireEvent.click(page(4));
    expect(screen.queryByRole("button", { name: /Después/ })).toBeNull();

    expect(within(page(4)).getByText("era 1")).toBeTruthy();
    expect(screen.getByText("1 página movida")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Aplicar orden" }));
    expect(onApply).toHaveBeenCalledWith([1, 2, 3, 0, 4]);
  });

  it("marks the drop before the target when dragging backwards", () => {
    renderPanel();
    const target = page(2);
    document.elementFromPoint = vi.fn(() => target);

    pointer(page(5), "pointerdown", { clientX: 300, clientY: 10, button: 0 });
    pointer(window, "pointermove", { clientX: 100, clientY: 10 });
    expect(target.querySelector('[data-drop-side="before"]')).toBeTruthy();

    pointer(window, "pointerup", { clientX: 100, clientY: 10 });
    expect(within(page(2)).getByText("era 5")).toBeTruthy();
  });

  it("starts a touch drag only after a press-and-hold, so a quick swipe keeps scrolling", () => {
    vi.useFakeTimers();
    const { onApply } = renderPanel({ isMobile: true });
    const target = page(3);
    document.elementFromPoint = vi.fn(() => target);

    // A swipe before the hold elapses is a scroll: no drag.
    pointer(page(1), "pointerdown", { clientX: 10, clientY: 10, pointerType: "touch", pointerId: 7 });
    pointer(window, "pointermove", { clientX: 10, clientY: 60, pointerType: "touch", pointerId: 7 });
    act(() => { vi.advanceTimersByTime(400); });
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    pointer(window, "pointerup", { clientX: 10, clientY: 60, pointerType: "touch", pointerId: 7 });

    // Holding still starts the drag.
    pointer(page(1), "pointerdown", { clientX: 10, clientY: 10, pointerType: "touch", pointerId: 8 });
    act(() => { vi.advanceTimersByTime(300); });
    expect(document.querySelector("[data-drag-ghost]")).toBeTruthy();
    pointer(window, "pointermove", { clientX: 120, clientY: 90, pointerType: "touch", pointerId: 8 });
    pointer(window, "pointerup", { clientX: 120, clientY: 90, pointerType: "touch", pointerId: 8 });

    fireEvent.click(screen.getByRole("button", { name: "Aplicar orden" }));
    expect(onApply).toHaveBeenCalledWith([1, 2, 0, 3, 4]);
  });

  it("blocks page scrolling only while a touch drag is active, with the blocking listener ready before the first touch", () => {
    vi.useFakeTimers();
    const addListener = vi.spyOn(HTMLElement.prototype, "addEventListener");
    renderPanel({ isMobile: true });

    // Browsers decide whether a touch may scroll when it starts, so the
    // non-passive listener must already exist when the panel opens.
    const list = screen.getByRole("list", { name: "Páginas del photobook" });
    expect(addListener.mock.contexts.some((context, i) => context === list
      && addListener.mock.calls[i][0] === "touchmove"
      && (addListener.mock.calls[i][2] as AddEventListenerOptions | undefined)?.passive === false)).toBe(true);

    const touchMove = () => {
      const event = new Event("touchmove", { bubbles: true, cancelable: true });
      page(1).dispatchEvent(event);
      return event.defaultPrevented;
    };

    pointer(page(1), "pointerdown", { clientX: 10, clientY: 10, pointerType: "touch", pointerId: 9 });
    expect(touchMove()).toBe(false);
    act(() => { vi.advanceTimersByTime(300); });
    expect(touchMove()).toBe(true);
    pointer(window, "pointerup", { clientX: 10, clientY: 10, pointerType: "touch", pointerId: 9 });
    expect(touchMove()).toBe(false);
  });

  it("keeps the touched element in the document when the drag starts, so touch events keep reaching the panel", () => {
    vi.useFakeTimers();
    renderPanel({ isMobile: true });
    const touched = page(1).querySelector("[data-slot]")!;

    pointer(touched, "pointerdown", { clientX: 10, clientY: 10, pointerType: "touch", pointerId: 4 });
    act(() => { vi.advanceTimersByTime(300); });

    expect(page(1).getAttribute("data-drag-origin")).toBe("true");
    expect(touched.isConnected).toBe(true);
    pointer(window, "pointerup", { clientX: 10, clientY: 10, pointerType: "touch", pointerId: 4 });
  });

  it("aborts the drag without moving anything when the pointer is cancelled", () => {
    const { onApply } = renderPanel();
    document.elementFromPoint = vi.fn(() => page(4));

    pointer(page(1), "pointerdown", { clientX: 10, clientY: 10, button: 0 });
    pointer(window, "pointermove", { clientX: 200, clientY: 40 });
    pointer(window, "pointercancel", { clientX: 200, clientY: 40 });

    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    expect(screen.getByText("Sin cambios todavía")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Aplicar orden" }));
    expect(onApply).toHaveBeenCalledWith([0, 1, 2, 3, 4]);
  });
});
