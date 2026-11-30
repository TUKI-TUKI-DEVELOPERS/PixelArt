import styles from "./FilterChips.module.css";

export type FilterChipItem<K extends string> = {
  key: K;
  label: string;
  count?: number;
  /** Highlight the count in red while the chip is not selected. */
  urgent?: boolean;
};

type FilterChipsProps<K extends string> = {
  label: string;
  items: FilterChipItem<K>[];
  value: K;
  onChange: (key: K) => void;
};

/** One row of filter pills; a single horizontally scrollable row on mobile. */
export default function FilterChips<K extends string>({ label, items, value, onChange }: FilterChipsProps<K>) {
  return (
    <div role="group" aria-label={label} className={styles.row}>
      {items.map((item) => {
        const active = item.key === value;
        return (
          <button
            key={item.key}
            type="button"
            className={styles.chip}
            aria-pressed={active}
            data-active={active || undefined}
            onClick={() => onChange(item.key)}
          >
            {item.label}
            {item.count !== undefined && (
              <span className={styles.count} data-urgent={(!active && item.urgent && (item.count ?? 0) > 0) || undefined}>
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
