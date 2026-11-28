"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { ChevronLeft, ChevronRight, RotateCcw, X } from "lucide-react";
import { dropSide, facingPairs, identityOrder, moveInOrder, movedPageIndices } from "./pageOrder";

type ThumbPhoto = { thumbnailUrl?: string | null; url?: string | null; preview?: string | null } | null;

export type OrderablePage = {
  pageNumber: number;
  layoutKey: string;
  slots: ThumbPhoto[];
  slotPositions?: Record<number, { x: number; y: number; zoom?: number }>;
};

type Props = {
  pages: OrderablePage[];
  isMobile: boolean;
  accent?: string;
  /** Receives the new order as original page indices listed by their new position. */
  onApply: (order: number[]) => void;
  onCancel: () => void;
};

/* Touch must hold still this long before a drag starts, so swipes keep scrolling the list. */
const HOLD_MS = 280;
const TOUCH_SLOP_PX = 10;
/* Mouse drags start after a small movement, no hold needed. */
const MOUSE_THRESHOLD_PX = 5;
/* Auto-scroll zone near the top/bottom edge of the list while dragging. */
const EDGE_PX = 72;
const MAX_SCROLL_STEP_PX = 18;
/* Swallows the click a browser may fire right after a drag ends. */
const CLICK_SUPPRESS_MS = 250;

const FRAME = "#8B4513";
const PAGE_BG = "#FFFEF9";
const SURFACE = "#f7f4ef";
const INK = "#2b2118";
const MUTED = "#7a6b5d";
const LINE = "#ece5da";

const DESKTOP_SUBTITLE = "Mantén presionada una página y arrástrala a su nuevo lugar. También puedes tocarla y usar las flechas.";
const MOBILE_HINT = "Mantén presionada una página y muévela. Para llevarla lejos, acércala al borde de arriba o de abajo y la lista se desplaza sola.";
const IDLE_HINT = "Toca una página para moverla con flechas, o arrástrala.";

/* Same grid areas as the spread editor and the printed PDF. */
const THUMB_GRIDS: Record<string, { columns: string; rows: string; template: string; areas: string[] }> = {
  FULL_1: { columns: "1fr", rows: "1fr", template: `"a"`, areas: ["a"] },
  GRID_2: { columns: "1fr", rows: "1fr 1fr", template: `"a" "b"`, areas: ["a", "b"] },
  GRID_3: { columns: "1fr 1fr", rows: "1fr 1fr", template: `"a a" "b c"`, areas: ["a", "b", "c"] },
  GRID_4: { columns: "1fr 1fr", rows: "1fr 1fr", template: `"a b" "c d"`, areas: ["a", "b", "c", "d"] },
};

type DragSession = {
  pointerId: number;
  pointerType: string;
  originPos: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  overPos: number | null;
  active: boolean;
  holdTimer: ReturnType<typeof setTimeout> | null;
  frame: number | null;
  ghostSize: number;
};

type DragView = { originPos: number; overPos: number | null; x: number; y: number; size: number };

function PageThumb({ page }: { page: OrderablePage }) {
  const grid = THUMB_GRIDS[page.layoutKey] ?? THUMB_GRIDS.GRID_4;
  return (
    <span style={{ position: "absolute", inset: 0, display: "grid", gridTemplateColumns: grid.columns, gridTemplateRows: grid.rows, gridTemplateAreas: grid.template, gap: 1, background: PAGE_BG }}>
      {grid.areas.map((area, slotIdx) => {
        const photo = page.slots[slotIdx] ?? null;
        const src = photo ? photo.thumbnailUrl || photo.url || photo.preview || null : null;
        const pos = page.slotPositions?.[slotIdx];
        return (
          <span key={area} data-slot="" style={{ display: "block", gridArea: area, minWidth: 0, minHeight: 0, overflow: "hidden", background: "#ebe5dc" }}>
            {src && (
              <img
                src={src} alt="" draggable={false} loading="lazy" decoding="async"
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", pointerEvents: "none", objectPosition: pos ? `${pos.x}% ${pos.y}%` : undefined, transform: pos?.zoom && pos.zoom !== 1 ? `scale(${pos.zoom})` : undefined, transformOrigin: pos ? `${pos.x}% ${pos.y}%` : undefined }}
              />
            )}
          </span>
        );
      })}
    </span>
  );
}

/**
 * "Ordenar páginas": reorders pages on a local draft. Pages are shown in the
 * same facing pairs as the spread editor; a page moves by press-and-hold drag
 * (Pointer Events, touch-safe) or by selecting it and using the arrows.
 */
export default function PageOrderPanel({ pages, isMobile, accent = "#804187", onApply, onCancel }: Props) {
  const titleId = useId();
  const [order, setOrder] = useState<number[]>(() => identityOrder(pages.length));
  const [explicitlyMoved, setExplicitlyMoved] = useState<Set<number>>(() => new Set());
  const [selected, setSelected] = useState<number | null>(null);
  const [drag, setDrag] = useState<DragView | null>(null);

  const orderRef = useRef(order);
  orderRef.current = order;
  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<DragSession | null>(null);
  const suppressClickUntilRef = useRef(0);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  const movedSet = useMemo(() => movedPageIndices(order, explicitlyMoved), [order, explicitlyMoved]);
  const movedCount = movedSet.size;
  const hasChanges = order.some((originalIndex, position) => originalIndex !== position);
  const selectedPos = selected === null ? -1 : order.indexOf(selected);

  /* ── Draft order ── */
  function movePage(from: number, to: number) {
    const current = orderRef.current;
    const next = moveInOrder(current, from, to);
    if (next === current) return;
    const movedIndex = current[from];
    orderRef.current = next;
    setOrder(next);
    setExplicitlyMoved((prev) => (prev.has(movedIndex) ? prev : new Set(prev).add(movedIndex)));
  }

  function resetDraft() {
    const fresh = identityOrder(pages.length);
    orderRef.current = fresh;
    setOrder(fresh);
    setExplicitlyMoved(new Set());
  }

  // Never index past the page list if it changes while the panel is open.
  useEffect(() => {
    if (orderRef.current.length !== pages.length) {
      resetDraft();
      setSelected(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages.length]);

  function handleTap(originalIndex: number) {
    if (Date.now() < suppressClickUntilRef.current) return;
    setSelected((prev) => (prev === originalIndex ? null : originalIndex));
  }

  function nudgeSelected(delta: -1 | 1) {
    if (selected === null) return;
    const from = orderRef.current.indexOf(selected);
    if (from < 0) return;
    movePage(from, from + delta);
  }

  // Keep the selected page visible while it travels with the arrows.
  useEffect(() => {
    if (selected === null) return;
    const el = listRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    el?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [selected, order]);

  /* ── Pointer drag ── */
  function hitTest(x: number, y: number): number | null | undefined {
    if (typeof document.elementFromPoint !== "function") return undefined;
    const el = document.elementFromPoint(x, y);
    const list = listRef.current;
    const cell = el?.closest?.("[data-order-pos]");
    if (cell && list?.contains(cell)) return Number(cell.getAttribute("data-order-pos"));
    // Over a frame, gutter, label or the list padding: keep the last target so
    // the bar does not flicker (also while auto-scrolling near an edge).
    if (el && scrollRef.current?.contains(el)) return undefined;
    return null;
  }

  function publish(session: DragSession) {
    setDrag({ originPos: session.originPos, overPos: session.overPos, x: session.x, y: session.y, size: session.ghostSize });
  }

  function trackPointer(session: DragSession, x: number, y: number) {
    session.x = x;
    session.y = y;
    const hit = hitTest(x, y);
    if (hit !== undefined) session.overPos = hit;
    publish(session);
  }

  function autoScrollStep() {
    const session = sessionRef.current;
    const container = scrollRef.current;
    if (!session?.active || !container) return;
    const rect = container.getBoundingClientRect();
    if (rect.height > 0) {
      let delta = 0;
      if (session.y < rect.top + EDGE_PX) delta = -((rect.top + EDGE_PX - session.y) / EDGE_PX) * MAX_SCROLL_STEP_PX;
      else if (session.y > rect.bottom - EDGE_PX) delta = ((session.y - (rect.bottom - EDGE_PX)) / EDGE_PX) * MAX_SCROLL_STEP_PX;
      delta = Math.max(-MAX_SCROLL_STEP_PX, Math.min(MAX_SCROLL_STEP_PX, Math.round(delta)));
      if (delta !== 0) {
        const before = container.scrollTop;
        container.scrollTop = before + delta;
        // The list moved under a still pointer: refresh the drop target.
        if (container.scrollTop !== before) trackPointer(session, session.x, session.y);
      }
    }
    session.frame = requestAnimationFrame(autoScrollStep);
  }

  function activate() {
    const session = sessionRef.current;
    if (!session || session.active) return;
    session.active = true;
    if (session.holdTimer) clearTimeout(session.holdTimer);
    session.holdTimer = null;
    const origin = listRef.current?.querySelector<HTMLElement>(`[data-order-pos="${session.originPos}"]`);
    const width = origin?.getBoundingClientRect().width ?? 0;
    session.ghostSize = width > 0 ? Math.round(width) : 88;
    if (session.pointerType !== "mouse") {
      try { navigator.vibrate?.(12); } catch { /* haptics are optional */ }
    }
    trackPointer(session, session.x, session.y);
    if (typeof requestAnimationFrame === "function") session.frame = requestAnimationFrame(autoScrollStep);
  }

  function endSession(commit: boolean) {
    const session = sessionRef.current;
    if (!session) return;
    sessionRef.current = null;
    if (session.holdTimer) clearTimeout(session.holdTimer);
    if (session.frame !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(session.frame);
    detachListeners();
    if (!session.active) return;
    suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS;
    setDrag(null);
    if (commit && session.overPos !== null && session.overPos !== session.originPos) {
      movePage(session.originPos, session.overPos);
    }
  }

  function handleWindowPointerMove(event: PointerEvent) {
    const session = sessionRef.current;
    if (!session || event.pointerId !== session.pointerId) return;
    if (!session.active) {
      const distance = Math.hypot(event.clientX - session.startX, event.clientY - session.startY);
      session.x = event.clientX;
      session.y = event.clientY;
      if (session.pointerType === "mouse") {
        if (distance >= MOUSE_THRESHOLD_PX) activate();
      } else if (distance > TOUCH_SLOP_PX) {
        endSession(false); // A swipe before the hold elapsed: let the list scroll.
      }
      return;
    }
    if (event.cancelable) event.preventDefault();
    trackPointer(session, event.clientX, event.clientY);
  }

  function handleWindowPointerUp(event: PointerEvent) {
    const session = sessionRef.current;
    if (!session || event.pointerId !== session.pointerId) return;
    if (session.active) trackPointer(session, event.clientX, event.clientY);
    endSession(true);
  }

  function handleWindowPointerCancel(event: PointerEvent) {
    const session = sessionRef.current;
    if (!session || event.pointerId !== session.pointerId) return;
    endSession(false);
  }

  // Once a touch drag is active, stop the browser from scrolling the list instead.
  function handleTouchMove(event: TouchEvent) {
    if (sessionRef.current?.active && event.cancelable) event.preventDefault();
  }

  // Stable listener identities that always call the latest handlers.
  const latestRef = useRef({ handleWindowPointerMove, handleWindowPointerUp, handleWindowPointerCancel, handleTouchMove, endSession });
  latestRef.current = { handleWindowPointerMove, handleWindowPointerUp, handleWindowPointerCancel, handleTouchMove, endSession };
  const listenersRef = useRef<{
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
    touchmove: (event: TouchEvent) => void;
  } | null>(null);
  if (!listenersRef.current) {
    listenersRef.current = {
      move: (event) => latestRef.current.handleWindowPointerMove(event),
      up: (event) => latestRef.current.handleWindowPointerUp(event),
      cancel: (event) => latestRef.current.handleWindowPointerCancel(event),
      touchmove: (event) => latestRef.current.handleTouchMove(event),
    };
  }

  function attachListeners() {
    const listeners = listenersRef.current!;
    window.addEventListener("pointermove", listeners.move);
    window.addEventListener("pointerup", listeners.up);
    window.addEventListener("pointercancel", listeners.cancel);
  }

  function detachListeners() {
    const listeners = listenersRef.current!;
    window.removeEventListener("pointermove", listeners.move);
    window.removeEventListener("pointerup", listeners.up);
    window.removeEventListener("pointercancel", listeners.cancel);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLButtonElement>, position: number) {
    if (sessionRef.current) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const session: DragSession = {
      pointerId: event.pointerId,
      pointerType: event.pointerType || "mouse",
      originPos: position,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      overPos: null,
      active: false,
      holdTimer: null,
      frame: null,
      ghostSize: 88,
    };
    sessionRef.current = session;
    if (session.pointerType !== "mouse") session.holdTimer = setTimeout(activate, HOLD_MS);
    attachListeners();
  }

  /*
   * Browsers decide at touchstart whether a touch may scroll, from the
   * non-passive touch listeners registered at that moment. Adding one on
   * pointerdown is too late (Chrome pans and fires pointercancel), so the
   * list keeps one for the panel's lifetime; it only blocks scrolling while
   * a drag is active. Touch events always reach the element the touch
   * started on, so the list sees every move of a drag that began on a page.
   */
  useEffect(() => {
    const list = listRef.current;
    const listeners = listenersRef.current!;
    if (!list) return;
    list.addEventListener("touchmove", listeners.touchmove, { passive: false });
    return () => list.removeEventListener("touchmove", listeners.touchmove);
  }, []);

  /* ── Modal lifecycle: scroll lock, Escape, focus, cleanup ── */
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (sessionRef.current) latestRef.current.endSession(false);
      else onCancelRef.current();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      latestRef.current.endSession(false);
    };
  }, []);

  /* ── Render ── */
  const chipText = movedCount === 0 ? "Sin cambios todavía" : movedCount === 1 ? "1 página movida" : `${movedCount} páginas movidas`;

  function renderCell(position: number) {
    const originalIndex = order[position];
    const page = pages[originalIndex];
    if (!page) return null;
    const isOrigin = drag?.originPos === position;
    const isSelected = selected === originalIndex;
    const side = drag && drag.overPos === position ? dropSide(drag.originPos, position) : null;
    const showWas = movedSet.has(originalIndex);
    return (
      <button
        key={originalIndex}
        type="button"
        data-order-pos={position}
        data-drag-origin={isOrigin ? "true" : undefined}
        aria-label={`Página ${position + 1}`}
        aria-pressed={isSelected}
        onPointerDown={(event) => handlePointerDown(event, position)}
        onClick={() => handleTap(originalIndex)}
        onContextMenu={(event) => event.preventDefault()}
        style={{
          position: "relative", display: "block", width: "100%", aspectRatio: "1 / 1", padding: 0, margin: 0,
          border: "none", borderRadius: 0, background: PAGE_BG, fontFamily: "inherit",
          cursor: drag ? "grabbing" : "grab", touchAction: "manipulation",
          userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none",
          outline: isSelected ? `3px solid ${accent}` : undefined, outlineOffset: isSelected ? 0 : undefined,
          zIndex: isSelected || side ? 1 : undefined,
        }}
      >
        {/*
          The content stays mounted while this page is dragged: touch and
          pointer events stay bound to the element first touched, and
          unmounting it would detach them from the panel mid-drag.
        */}
        <span style={{ position: "absolute", inset: 0, display: "block", opacity: isOrigin ? 0 : 1 }}>
          <PageThumb page={page} />
          <span aria-hidden="true" style={{ position: "absolute", top: 4, left: 4, minWidth: 18, height: 18, padding: "0 5px", borderRadius: 9, background: "rgba(43,33,24,0.78)", color: "#fff", fontSize: 10, fontWeight: 700, lineHeight: "18px", textAlign: "center", boxSizing: "border-box" }}>{position + 1}</span>
          {showWas && (
            <span style={{ position: "absolute", bottom: 4, left: "50%", transform: "translateX(-50%)", padding: "2px 6px", borderRadius: 8, background: accent, color: "#fff", fontSize: 9, fontWeight: 700, lineHeight: 1.3, whiteSpace: "nowrap", boxShadow: "0 1px 4px rgba(0,0,0,0.2)" }}>{`era ${page.pageNumber}`}</span>
          )}
        </span>
        {isOrigin && (
          <span aria-hidden="true" style={{ position: "absolute", inset: 3, border: `2px dashed ${accent}`, background: `${accent}10`, borderRadius: 2 }} />
        )}
        {side && (
          <span aria-hidden="true" data-drop-side={side} style={{ position: "absolute", top: -4, bottom: -4, [side === "before" ? "left" : "right"]: -4, width: 5, borderRadius: 3, background: accent, boxShadow: "0 0 0 2px rgba(255,255,255,0.85)", zIndex: 2 }} />
        )}
      </button>
    );
  }

  const outlineButton: CSSProperties = { minHeight: 44, padding: "0 18px", borderRadius: 12, border: "1.5px solid #e0d8cc", background: "#fff", color: "#4b4037", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" };
  const primaryButton: CSSProperties = { minHeight: 44, padding: "0 22px", borderRadius: 12, border: "none", background: accent, color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", boxShadow: `0 6px 16px ${accent}40` };
  const arrowButton = (disabled: boolean): CSSProperties => ({
    minHeight: 44, minWidth: 44, padding: "0 14px", borderRadius: 12,
    border: `1.5px solid ${disabled ? "#e5ded3" : accent}`, background: "#fff", color: disabled ? "#c4b8a8" : accent,
    fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: disabled ? "not-allowed" : "pointer",
    display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4,
  });

  const selectionArea = selectedPos >= 0 ? (
    <div role="group" aria-label="Mover la página seleccionada" style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <strong style={{ fontSize: 14, fontWeight: 700, color: INK, marginRight: isMobile ? "auto" : 6, whiteSpace: "nowrap" }}>{`Página ${selectedPos + 1}`}</strong>
      <button type="button" onClick={() => nudgeSelected(-1)} disabled={selectedPos === 0} style={arrowButton(selectedPos === 0)}>
        <ChevronLeft size={18} aria-hidden="true" />Antes
      </button>
      <button type="button" onClick={() => nudgeSelected(1)} disabled={selectedPos === order.length - 1} style={arrowButton(selectedPos === order.length - 1)}>
        Después<ChevronRight size={18} aria-hidden="true" />
      </button>
    </div>
  ) : (
    <p style={{ margin: 0, fontSize: 13, color: MUTED, lineHeight: 1.4 }}>{IDLE_HINT}</p>
  );

  const pairs = facingPairs(order.length);
  const draggedPage = drag ? pages[order[drag.originPos]] : undefined;

  return (
    <div
      style={{
        position: "fixed", inset: 0, zIndex: 10000,
        background: isMobile ? PAGE_BG : "rgba(23, 17, 12, 0.55)",
        display: "flex", alignItems: isMobile ? "stretch" : "center", justifyContent: "center",
        padding: isMobile ? 0 : 24, cursor: drag ? "grabbing" : undefined,
        userSelect: drag ? "none" : undefined, WebkitUserSelect: drag ? "none" : undefined,
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={isMobile
          ? { width: "100%", height: "100%", display: "flex", flexDirection: "column", background: PAGE_BG, outline: "none" }
          : { width: "min(1120px, 100%)", maxHeight: "100%", display: "flex", flexDirection: "column", background: PAGE_BG, borderRadius: 16, overflow: "hidden", boxShadow: "0 24px 64px rgba(0,0,0,0.3)", outline: "none" }}
      >
        {/* Header */}
        <div style={{ padding: isMobile ? "14px 12px 12px 16px" : "20px 20px 16px 24px", borderBottom: `1px solid ${LINE}`, display: "flex", alignItems: "flex-start", gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h2 id={titleId} style={{ margin: 0, fontFamily: "'Playfair Display', serif", fontSize: isMobile ? 21 : 24, fontWeight: 700, color: INK, lineHeight: 1.2 }}>Ordenar páginas</h2>
              <span aria-live="polite" style={{ padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", background: movedCount > 0 ? `${accent}14` : "#efe9df", color: movedCount > 0 ? accent : MUTED, border: `1px solid ${movedCount > 0 ? `${accent}33` : "transparent"}` }}>{chipText}</span>
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 13, color: MUTED, lineHeight: 1.45, maxWidth: 640 }}>{isMobile ? MOBILE_HINT : DESKTOP_SUBTITLE}</p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onCancel} style={{ flexShrink: 0, width: 44, height: 44, borderRadius: 12, border: "none", background: "transparent", color: "#6b5e52", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <X size={22} aria-hidden="true" />
          </button>
        </div>

        {/* Page pairs */}
        <div ref={scrollRef} style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", background: SURFACE, padding: isMobile ? "16px 14px 24px" : "22px 24px 26px" }}>
          <div
            ref={listRef}
            role="list"
            aria-label="Páginas del photobook"
            style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2, minmax(0, 1fr))" : "repeat(5, minmax(0, 1fr))", gap: isMobile ? "16px 12px" : "22px 18px", userSelect: "none", WebkitUserSelect: "none" }}
          >
            {pairs.map(([left, right]) => (
              <div role="listitem" key={left} style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: "#998b7c", marginBottom: 6, textAlign: "center" }}>
                  {right !== null ? `Pág. ${left + 1} – ${right + 1}` : `Pág. ${left + 1}`}
                </div>
                <div style={{ background: FRAME, padding: 3, borderRadius: 4, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2, boxShadow: "0 4px 12px rgba(70,35,10,0.2)" }}>
                  {renderCell(left)}
                  {right !== null ? renderCell(right) : <div aria-hidden="true" style={{ aspectRatio: "1 / 1", background: PAGE_BG, opacity: 0.5 }} />}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        {isMobile ? (
          <div style={{ borderTop: `1px solid ${LINE}`, background: "#fff", padding: "10px 14px calc(12px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ minHeight: 44, display: "flex", alignItems: "center" }}><div style={{ flex: 1, minWidth: 0 }}>{selectionArea}</div></div>
            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" onClick={onCancel} style={{ ...outlineButton, flex: 1, minHeight: 48 }}>Cancelar</button>
              <button type="button" onClick={() => onApply(orderRef.current)} style={{ ...primaryButton, flex: 1.4, minHeight: 48 }}>Aplicar orden</button>
            </div>
          </div>
        ) : (
          <div style={{ borderTop: `1px solid ${LINE}`, background: PAGE_BG, padding: "14px 24px", display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ flex: 1, minWidth: 0 }}>{selectionArea}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
              <button type="button" onClick={resetDraft} disabled={!hasChanges} style={{ minHeight: 44, padding: "0 12px", borderRadius: 12, border: "none", background: "transparent", color: hasChanges ? "#6b5e52" : "#c4b8a8", fontSize: 13, fontWeight: 600, fontFamily: "inherit", cursor: hasChanges ? "pointer" : "not-allowed", display: "inline-flex", alignItems: "center", gap: 6 }}>
                <RotateCcw size={15} aria-hidden="true" />Deshacer cambios
              </button>
              <button type="button" onClick={onCancel} style={outlineButton}>Cancelar</button>
              <button type="button" onClick={() => onApply(orderRef.current)} style={primaryButton}>Aplicar orden</button>
            </div>
          </div>
        )}
      </div>

      {/* Ghost that follows the pointer, lifted above it so the finger never hides the drop bar */}
      {drag && draggedPage && (
        <div
          data-drag-ghost=""
          aria-hidden="true"
          style={{ position: "fixed", left: drag.x, top: drag.y, width: Math.round(drag.size * 0.8), height: Math.round(drag.size * 0.8), transform: "translate(-50%, calc(-100% - 14px)) rotate(-3deg)", pointerEvents: "none", zIndex: 10, border: `2px solid ${accent}`, borderRadius: 4, overflow: "hidden", background: PAGE_BG, boxShadow: "0 18px 40px rgba(43,33,24,0.35)" }}
        >
          <PageThumb page={draggedPage} />
        </div>
      )}
    </div>
  );
}
