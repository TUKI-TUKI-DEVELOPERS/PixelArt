import type { CSSProperties, ReactNode } from "react";
import styles from "./StatGrid.module.css";

export type StatItem = {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  /** Accent color (default tiles) or text color (compact tiles). */
  color: string;
  /** Tile background, used by compact tiles. */
  background?: string;
  icon?: ReactNode;
};

type StatGridProps = {
  label: string;
  items: StatItem[];
  /** "default": 4 tiles on desktop, 2×2 below. "compact": a row of small colored tiles at every width. */
  variant?: "default" | "compact";
};

/** KPI tiles. Labels wrap instead of being clipped. */
export default function StatGrid({ label, items, variant = "default" }: StatGridProps) {
  return (
    <ul className={styles.grid} data-variant={variant} aria-label={label}>
      {items.map((item) => (
        <li
          key={item.label}
          className={styles.tile}
          style={{ "--stat-color": item.color, "--stat-bg": item.background ?? "#fff" } as CSSProperties}
        >
          {variant === "default" && <span className={styles.accent} aria-hidden="true" />}
          <div className={styles.body}>
            <div className={styles.label}>{item.label}</div>
            <div className={styles.value}>{item.value}</div>
            {item.hint !== undefined && <div className={styles.hint}>{item.hint}</div>}
          </div>
          {item.icon && (
            <span className={styles.icon} aria-hidden="true">
              {item.icon}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
