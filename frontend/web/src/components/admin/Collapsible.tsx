"use client";

import { useId, useState, type ReactNode } from "react";
import styles from "./Collapsible.module.css";

type CollapsibleProps = {
  /** Toggle label on mobile (its accessible name, together with the hint). */
  title: ReactNode;
  /** Secondary line under the title on mobile (e.g. "Completada", "3 / 10 archivos"). */
  hint?: ReactNode;
  /** Tablet/desktop header. Hidden on mobile, where the toggle takes its place. */
  header?: ReactNode;
  /** "card": the mobile toggle draws its own card (standalone use); "none": it fills a parent card. */
  frame?: "card" | "none";
  /** When false the content is always shown and no toggle is rendered. */
  active?: boolean;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
};

/**
 * A section that folds on mobile (< 768px) and is always expanded on tablet
 * and desktop. The content stays in the DOM: while collapsed it carries the
 * `hidden` attribute, which the tablet/desktop CSS overrides, so wide screens
 * never depend on the toggle (hidden there).
 */
export default function Collapsible({
  title,
  hint,
  header,
  frame = "none",
  active = true,
  defaultOpen = false,
  className,
  children,
}: CollapsibleProps) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  const collapsed = active && !open;

  return (
    <div
      className={className ? `${styles.root} ${className}` : styles.root}
      data-active={active || undefined}
      data-frame={frame}
      data-open={open || undefined}
    >
      {header && <div className={styles.header}>{header}</div>}
      {active && (
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          aria-controls={contentId}
          onClick={() => setOpen((value) => !value)}
        >
          <span className={styles.text}>
            <span className={styles.title}>{title}</span>
            {/* The space keeps title and hint apart in the accessible name. */}
            {hint && <> <span className={styles.hint}>{hint}</span></>}
          </span>
          <svg className={styles.chevron} aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      )}
      <div id={contentId} className={styles.content} hidden={collapsed}>
        {children}
      </div>
    </div>
  );
}
