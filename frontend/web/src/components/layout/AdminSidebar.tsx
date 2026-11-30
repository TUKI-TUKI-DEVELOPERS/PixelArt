"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ADMIN_NAV_DRAWER_ID, useAdminNav, type AdminBadges } from "./AdminNavContext";
import styles from "./AdminShell.module.css";

const ADMIN_EMAIL = "admin@pixelart.local";

type NavItem = { label: string; href: string; icon: string; badgeKey?: keyof AdminBadges };

const NAV_SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: "General",
    items: [
      { label: "Dashboard", href: "/admin", icon: "grid" },
    ],
  },
  {
    title: "Libros Personalizados",
    items: [
      { label: "Solicitudes Demo", href: "/admin/libros-personalizados/solicitudes", icon: "inbox", badgeKey: "demos" },
    ],
  },
  {
    title: "Photobooks",
    items: [
      { label: "Solicitudes Photobooks", href: "/admin/photobooks/proyectos", icon: "camera", badgeKey: "photobooks" },
      { label: "Photobooks a medida", href: "/admin/photobooks/a-medida", icon: "inbox", badgeKey: "customPhotobooks" },
    ],
  },
  {
    title: "Gestión",
    items: [
      { label: "Órdenes", href: "/admin/ordenes", icon: "package", badgeKey: "payments" },
      { label: "Feedback", href: "/admin/feedback", icon: "star" },
      { label: "Promociones", href: "/admin/promociones", icon: "tag" },
    ],
  },
];

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

function NavIcon({ name }: { name: string }) {
  const icons: Record<string, React.ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    inbox: <><polyline points="22 12 16 12 14 15 10 15 8 12 2 12" /><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /></>,
    camera: <><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></>,
    package: <><line x1="16.5" y1="9.4" x2="7.5" y2="4.21" /><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" /></>,
    star: <><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" /></>,
    tag: <><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" /><line x1="7" y1="7" x2="7.01" y2="7" /></>,
  };
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {icons[name] ?? null}
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

async function logout() {
  await fetch("/api/admin/logout", { method: "POST" });
  window.location.href = "/admin/login";
}

function Brand() {
  return (
    <div className={styles.brand}>
      <div className={styles.brandName}>PIXELART</div>
      <div className={styles.brandSub}>Panel Admin</div>
    </div>
  );
}

/**
 * Nav markup shared by the persistent sidebar/rail and the drawer. Labels are always
 * rendered (visually hidden in the rail) so every link keeps an accessible name.
 */
function NavSections({ pathname, badges, onNavigate }: { pathname: string; badges: AdminBadges; onNavigate?: () => void }) {
  return (
    <>
      {NAV_SECTIONS.map((section) => (
        <div key={section.title} className={styles.navSection}>
          <div className={styles.navSectionTitle}>{section.title}</div>
          {section.items.map((item) => {
            const isActive = pathname === item.href || (item.href !== "/admin" && pathname.startsWith(item.href));
            const badge = item.badgeKey ? badges[item.badgeKey] : 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                className={styles.navLink}
                data-active={isActive || undefined}
                aria-current={isActive ? "page" : undefined}
                onClick={onNavigate}
              >
                <span className={styles.navIcon}>
                  <NavIcon name={item.icon} />
                </span>
                <span className={styles.navLabel}>{item.label}</span>
                {badge > 0 && <span className={styles.navBadge}>{badge > 99 ? "99+" : badge}</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </>
  );
}

function AdminNavDrawer({ pathname, badges }: { pathname: string; badges: AdminBadges }) {
  const { closeNav, openerRef } = useAdminNav();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = openerRef.current;
    // The root element is the page scroller (globals.css sets overflow-x on html).
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeNav();
    }
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      root.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus();
    };
  }, [closeNav, openerRef]);

  function trapFocus(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || !dialogRef.current) return;
    const focusables = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <>
      <div className={styles.backdrop} data-testid="admin-nav-backdrop" aria-hidden="true" onClick={closeNav} />
      <div
        ref={dialogRef}
        id={ADMIN_NAV_DRAWER_ID}
        role="dialog"
        aria-modal="true"
        aria-label="Menú"
        className={styles.drawer}
        onKeyDown={trapFocus}
      >
        <div className={styles.drawerHeader}>
          <Brand />
          <button ref={closeButtonRef} type="button" className={styles.drawerClose} aria-label="Cerrar menú" onClick={closeNav}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        <nav className={styles.drawerNav} aria-label="Navegación principal">
          <NavSections pathname={pathname} badges={badges} onNavigate={closeNav} />
        </nav>
        <div className={styles.drawerFooter}>
          <span>{ADMIN_EMAIL}</span>
          <button type="button" className={styles.drawerLogout} onClick={logout}>
            <LogoutIcon />
            Cerrar sesión
          </button>
        </div>
      </div>
    </>
  );
}

/**
 * Persistent sidebar (desktop: 260px, collapsible to 64px; tablet: 72px icon rail,
 * hidden on mobile via CSS) plus the off-canvas drawer opened from the top bar's
 * hamburger (mobile) or the rail's expand button (tablet).
 */
export default function AdminSidebar() {
  const pathname = usePathname();
  const { navOpen, openNav, badges } = useAdminNav();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <>
      <aside className={styles.sidebar} data-collapsed={collapsed || undefined}>
        <div className={styles.sidebarHeader}>
          <Brand />
          <button
            type="button"
            className={styles.collapseToggle}
            aria-label={collapsed ? "Expandir navegación" : "Contraer navegación"}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? "›" : "‹"}
          </button>
          <button
            type="button"
            className={styles.railExpand}
            aria-label="Expandir menú"
            aria-expanded={navOpen}
            aria-controls={ADMIN_NAV_DRAWER_ID}
            onClick={(event) => openNav(event.currentTarget)}
          >
            ›
          </button>
        </div>

        <nav className={styles.sidebarNav} aria-label="Navegación principal">
          <NavSections pathname={pathname} badges={badges} />
        </nav>

        <div className={styles.sidebarFooter}>
          <div className={styles.sidebarEmail}>{ADMIN_EMAIL}</div>
          <button type="button" className={styles.logout} title="Cerrar sesión" onClick={logout}>
            <LogoutIcon />
            <span className={styles.logoutLabel}>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {navOpen && <AdminNavDrawer pathname={pathname} badges={badges} />}
    </>
  );
}
