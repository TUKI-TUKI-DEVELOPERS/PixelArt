import type { ReactNode } from "react";
import styles from "./AdminPage.module.css";

/** Admin page wrapper: responsive padding (16 / 24 / 32px) and an optional max width. */
export default function AdminPage({ children, maxWidth }: { children: ReactNode; maxWidth?: number }) {
  return (
    <div className={styles.page} style={maxWidth ? { maxWidth, margin: "0 auto" } : undefined}>
      {children}
    </div>
  );
}
