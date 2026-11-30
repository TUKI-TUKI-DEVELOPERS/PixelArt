"use client";

import { Children, isValidElement, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import styles from "./ScrollRow.module.css";

type ScrollRowProps = {
  /** Accessible name of the row. */
  label: string;
  /** Item width in the scrolling row (CSS length). Below 100% the next item peeks. */
  itemWidth?: string;
  /** Gap between items, in px (default 12). */
  gap?: number;
  /** Tablet/desktop: lay the items out in a wrapping grid with this many columns instead of a row. */
  columns?: number;
  className?: string;
  children: ReactNode;
};

/** Wait this long after the last scroll event before reading the position (smooth scroll and snapping fire many). */
const SETTLE_MS = 120;
/** More dots than this would crowd a phone-width pager; the "N de M" text is enough. */
const MAX_DOTS = 8;

/** Item left edges relative to the first item, or null when there is no layout to read (jsdom, display: none). */
function readOffsets(track: HTMLElement): number[] | null {
  if (track.clientWidth === 0) return null;
  const items = Array.from(track.children) as HTMLElement[];
  if (items.length === 0) return null;
  const origin = items[0].offsetLeft;
  return items.map((item) => item.offsetLeft - origin);
}

/** The current item for a scroll position: the one nearest the left edge, or the last one at the end of the row. */
function indexAt(track: HTMLElement, offsets: number[], left: number): number {
  const maxScroll = track.scrollWidth - track.clientWidth;
  if (left >= maxScroll - 1) return offsets.length - 1;
  let nearest = 0;
  offsets.forEach((offset, index) => {
    if (Math.abs(offset - left) < Math.abs(offsets[nearest] - left)) nearest = index;
  });
  return nearest;
}

/**
 * A horizontal scroll-snap row with a "1 de N" pager and previous/next
 * buttons. The pager follows manual scrolling and disappears when every item
 * fits. With `columns`, tablet/desktop show a plain grid instead.
 */
export default function ScrollRow({ label, itemWidth = "85%", gap = 12, columns, className, children }: ScrollRowProps) {
  const items = Children.toArray(children);
  const count = items.length;
  const trackRef = useRef<HTMLDivElement>(null);
  const settleTimer = useRef<number | undefined>(undefined);
  const [index, setIndex] = useState(0);
  const [fits, setFits] = useState(false);

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const offsets = readOffsets(track);
    if (!offsets) return;
    setFits(track.scrollWidth <= track.clientWidth + 1);
    setIndex(indexAt(track, offsets, track.scrollLeft));
  }, []);

  useEffect(() => {
    measure();
    const track = trackRef.current;
    if (!track) return;
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => measure());
      observer.observe(track);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure, count]);

  useEffect(() => () => window.clearTimeout(settleTimer.current), []);

  function handleScroll() {
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(measure, SETTLE_MS);
  }

  function go(direction: 1 | -1) {
    const track = trackRef.current;
    if (!track) return;
    const offsets = readOffsets(track);
    let target: number;
    if (offsets) {
      const left = track.scrollLeft;
      if (direction === 1) {
        const next = offsets.findIndex((offset) => offset > left + 1);
        target = next === -1 ? count - 1 : next;
      } else {
        target = offsets.reduce((previous, offset, position) => (offset < left - 1 ? position : previous), 0);
      }
    } else {
      target = Math.min(Math.max(index + direction, 0), count - 1);
    }
    const destination = offsets?.[target] ?? 0;
    // Smoothness comes from the track's CSS scroll-behavior (off for reduced motion).
    if (typeof track.scrollTo === "function") track.scrollTo({ left: destination });
    setIndex(offsets ? indexAt(track, offsets, Math.min(destination, track.scrollWidth - track.clientWidth)) : target);
  }

  const style = {
    "--scroll-row-item": itemWidth,
    "--scroll-row-gap": `${gap}px`,
    ...(columns ? { "--scroll-row-columns": columns } : {}),
  } as CSSProperties;

  return (
    <div
      role="group"
      aria-label={label}
      className={className ? `${styles.root} ${className}` : styles.root}
      data-columns={columns || undefined}
      style={style}
    >
      <div ref={trackRef} className={styles.track} data-scroll-track onScroll={handleScroll}>
        {items.map((item, position) => (
          <div key={isValidElement(item) && item.key !== null ? item.key : position} className={styles.item}>
            {item}
          </div>
        ))}
      </div>
      {count > 1 && !fits && (
        <div className={styles.pager}>
          <span className={styles.position}>
            {count <= MAX_DOTS && (
              <span className={styles.dots} aria-hidden="true">
                {items.map((_, position) => (
                  <i key={position} data-current={position === index || undefined} />
                ))}
              </span>
            )}
            <span aria-live="polite">{`${index + 1} de ${count}`}</span>
          </span>
          <span className={styles.arrows}>
            <button type="button" className={styles.arrow} aria-label="Anterior" disabled={index === 0} onClick={() => go(-1)}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
            </button>
            <button type="button" className={styles.arrow} aria-label="Siguiente" disabled={index === count - 1} onClick={() => go(1)}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
