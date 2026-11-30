import type { CSSProperties, ReactNode } from "react";
import styles from "./PageHeader.module.css";

type PageHeaderProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Small uppercase line above the title. */
  eyebrow?: ReactNode;
  actions?: ReactNode;
  /** On mobile, "stack" drops the actions under the title at full width; "inline" keeps them beside it. */
  actionsLayout?: "stack" | "inline";
  /** Vertical alignment of title and actions on tablet/desktop. */
  align?: "start" | "end";
  /** Space under the header on tablet/desktop, in px (default 24). */
  spacing?: number;
  className?: string;
};

/** Page title block: h1, subtitle and an optional actions slot. */
export default function PageHeader({
  title,
  subtitle,
  eyebrow,
  actions,
  actionsLayout = "stack",
  align = "start",
  spacing,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={className ? `${styles.header} ${className}` : styles.header}
      data-actions={actionsLayout}
      data-align={align}
      style={spacing !== undefined ? ({ "--page-header-spacing": `${spacing}px` } as CSSProperties) : undefined}
    >
      <div className={styles.heading}>
        {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
        <h1 className={styles.title}>{title}</h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
