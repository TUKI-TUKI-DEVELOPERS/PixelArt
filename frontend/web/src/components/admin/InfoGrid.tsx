import type { CSSProperties, ReactNode } from "react";
import styles from "./InfoGrid.module.css";

export type InfoItem = {
  label: ReactNode;
  value: ReactNode;
  /** Span the whole row (long values such as addresses or notes); "mobile" only on phones (e.g. an email). */
  full?: boolean | "mobile";
};

type InfoGridProps = {
  items: InfoItem[];
  /** Minimum column width for the auto-fit grid on tablet/desktop, in px (default 180). */
  minColumnWidth?: number;
};

/** Label/value pairs in a description list. Values wrap; nothing is clipped. */
export default function InfoGrid({ items, minColumnWidth }: InfoGridProps) {
  const style = minColumnWidth ? ({ "--info-min": `${minColumnWidth}px` } as CSSProperties) : undefined;
  return (
    <dl className={styles.grid} style={style}>
      {items.map((item, index) => (
        <div key={index} className={styles.item} data-full={item.full || undefined}>
          <dt className={styles.label}>{item.label}</dt>
          <dd className={styles.value}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
