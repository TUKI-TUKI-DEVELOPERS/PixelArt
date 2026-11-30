import Link from "next/link";
import type { CSSProperties, Key, ReactNode } from "react";
import styles from "./DataTable.module.css";

export type Breakpoint = "tablet" | "desktop";

export type DataTableColumn<Row> = {
  key: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  /** Drop this column below the breakpoint (tablet = hidden on mobile, desktop = hidden on tablet and mobile). */
  hideBelow?: Breakpoint;
  /** Cell typography or dynamic colors. Layout (padding) belongs to the table. */
  style?: CSSProperties | ((row: Row) => CSSProperties | undefined);
  /** Width of the loading placeholder bar, in px. */
  skeletonWidth?: number;
};

/** Content slots of a mobile card. */
export type DataCard = {
  /** Small muted line at the top-left (e.g. "#10" + type badge). Without it, the title takes that place. */
  label?: ReactNode;
  /** Top-right badge (usually the status). */
  badge?: ReactNode;
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Right-aligned amount. */
  amount?: ReactNode;
  /** Extra details under the title (badges, dates). */
  meta?: ReactNode;
  /** Non-interactive call to action shown inside a linked card (e.g. "Revisar →"). */
  cta?: ReactNode;
  /** Buttons and links, always visible on the card. */
  actions?: ReactNode;
};

/** Desktop look of the table; every value defaults to the standard admin table. */
export type DataTableLook = {
  headBackground?: string;
  headPadding?: string;
  cellPadding?: string;
  rowBorder?: string;
  /** Desktop-only minimum table width; the table scrolls inside its own frame. */
  minWidth?: string;
};

type DataTableProps<Row> = {
  /** Accessible name of the table and of the card list. */
  label: string;
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => Key;
  card: (row: Row) => DataCard;
  /** Makes the whole mobile card a link. */
  rowHref?: (row: Row) => string;
  /** Accessible name of the card link (defaults to the card text). */
  rowLabel?: (row: Row) => string;
  /** Dynamic row styles (e.g. a highlight background), applied to the table row and its card. */
  rowStyle?: (row: Row) => CSSProperties | undefined;
  /** Mobile presentation: bordered cards, or compact rows for lists inside a panel. */
  mobileLayout?: "cards" | "rows";
  /** "card" draws the white bordered frame; "none" for tables already inside a panel. */
  frame?: "card" | "none";
  look?: DataTableLook;
  /** Header typography overrides. */
  headCellStyle?: CSSProperties;
  loading?: boolean;
  skeletonRows?: number;
  /** Message shown inside the table (and as the only card) when there are no rows. */
  empty?: ReactNode;
};

/**
 * A table on tablet/desktop and a list of cards on mobile. Both are rendered;
 * CSS hides the one that does not apply (display: none keeps it out of the
 * accessibility tree). On tablet the table scrolls inside its own frame.
 */
export default function DataTable<Row>({
  label,
  columns,
  rows,
  rowKey,
  card,
  rowHref,
  rowLabel,
  rowStyle,
  mobileLayout = "cards",
  frame = "card",
  look,
  headCellStyle,
  loading = false,
  skeletonRows = 6,
  empty,
}: DataTableProps<Row>) {
  const showEmpty = !loading && rows.length === 0 && empty !== undefined;
  const lookVars = {
    "--dt-head-bg": look?.headBackground,
    "--dt-head-pad": look?.headPadding,
    "--dt-cell-pad": look?.cellPadding,
    "--dt-row-border": look?.rowBorder,
    "--dt-min-width": look?.minWidth,
  } as CSSProperties;

  return (
    <div className={styles.root} style={lookVars}>
      <div className={styles.tableFrame} data-frame={frame}>
        <table className={styles.table} aria-label={label} aria-busy={loading || undefined}>
          <thead>
            <tr className={styles.headRow}>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={styles.th}
                  data-hide-below={column.hideBelow}
                  style={headCellStyle}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: skeletonRows }, (_, index) => (
                  <tr key={index} className={styles.row}>
                    {columns.map((column) => (
                      <td key={column.key} className={styles.td} data-hide-below={column.hideBelow}>
                        <div
                          className={styles.skeletonBar}
                          style={{ width: column.skeletonWidth ?? 60, animationDelay: `${index * 0.05}s` }}
                        />
                      </td>
                    ))}
                  </tr>
                ))
              : showEmpty
              ? (
                  <tr>
                    <td colSpan={columns.length} className={styles.emptyCell}>{empty}</td>
                  </tr>
                )
              : rows.map((row) => (
                  <tr key={rowKey(row)} className={styles.row} style={rowStyle?.(row)}>
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={styles.td}
                        data-hide-below={column.hideBelow}
                        style={typeof column.style === "function" ? column.style(row) : column.style}
                      >
                        {column.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      {loading ? (
        <ul className={styles.list} data-layout={mobileLayout} aria-hidden="true">
          {Array.from({ length: Math.min(skeletonRows, 4) }, (_, index) => (
            <li key={index} className={styles.card}>
              <div className={styles.skeletonBar} style={{ width: "40%" }} />
              <div className={styles.skeletonBar} style={{ width: "75%" }} />
              <div className={styles.skeletonBar} style={{ width: "55%" }} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className={styles.list} data-layout={mobileLayout} aria-label={label}>
          {showEmpty && <li className={styles.emptyCard}>{empty}</li>}
          {rows.map((row) => (
            <DataTableCard
              key={rowKey(row)}
              content={card(row)}
              href={rowHref?.(row)}
              linkLabel={rowLabel?.(row)}
              style={rowStyle?.(row)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function DataTableCard({
  content,
  href,
  linkLabel,
  style,
}: {
  content: DataCard;
  href?: string;
  linkLabel?: string;
  style?: CSSProperties;
}) {
  const { label, badge, title, subtitle, amount, meta, cta, actions } = content;
  const headTitle = label === undefined ? title : undefined;
  const bodyTitle = label === undefined ? undefined : title;
  const hasHead = label !== undefined || headTitle !== undefined || badge !== undefined;
  const hasBody = bodyTitle !== undefined || subtitle !== undefined || meta !== undefined || amount !== undefined;

  const body = (
    <>
      {hasHead && (
        <div className={styles.cardRow}>
          {label !== undefined ? (
            <span className={styles.cardLabel}>{label}</span>
          ) : (
            <span className={styles.cardTitle}>{headTitle}</span>
          )}
          {badge !== undefined && <span className={styles.cardBadge}>{badge}</span>}
        </div>
      )}
      {hasBody && (
        <div className={styles.cardRow}>
          <div className={styles.cardText}>
            {bodyTitle !== undefined && <div className={styles.cardTitle}>{bodyTitle}</div>}
            {subtitle !== undefined && <div className={styles.cardSubtitle}>{subtitle}</div>}
            {meta !== undefined && <div className={styles.cardMeta}>{meta}</div>}
          </div>
          {(amount !== undefined || href) && (
            <span className={styles.cardEnd}>
              {amount !== undefined && <span className={styles.cardAmount}>{amount}</span>}
              {href && <ChevronIcon />}
            </span>
          )}
        </div>
      )}
      {cta !== undefined && <div className={styles.cardCta}>{cta}</div>}
    </>
  );

  return (
    <li className={styles.card} style={style}>
      {href ? (
        <Link href={href} className={styles.cardMain} aria-label={linkLabel} data-linked="">
          {body}
        </Link>
      ) : (
        <div className={styles.cardMain}>{body}</div>
      )}
      {actions !== undefined && <div className={styles.cardActions}>{actions}</div>}
    </li>
  );
}

function ChevronIcon() {
  return (
    <svg
      className={styles.cardChevron}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

/** Content that only shows below a breakpoint, e.g. a column folded into another cell on tablet. */
export function ShowBelow({ breakpoint, children }: { breakpoint: Breakpoint; children: ReactNode }) {
  return (
    <div className={breakpoint === "desktop" ? styles.showBelowDesktop : styles.showBelowTablet} data-show-below={breakpoint}>
      {children}
    </div>
  );
}
