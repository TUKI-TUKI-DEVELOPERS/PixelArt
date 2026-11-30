import AdminSidebar from "./AdminSidebar";
import AdminSearchBar from "./AdminSearchBar";
import { AdminNavProvider } from "./AdminNavContext";
import styles from "./AdminShell.module.css";

/** Responsive admin chrome: sidebar/rail/drawer + top bar around the page content. */
export default function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <AdminNavProvider>
      <div className={styles.shell}>
        <AdminSidebar />
        <main className={styles.main}>
          <AdminSearchBar />
          <div className={styles.content}>{children}</div>
        </main>
      </div>
    </AdminNavProvider>
  );
}
