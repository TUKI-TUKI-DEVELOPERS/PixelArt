"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { usePathname } from "next/navigation";

export const ADMIN_NAV_DRAWER_ID = "admin-nav-drawer";

export type AdminBadges = {
  demos: number;
  payments: number;
  photobooks: number;
  customPhotobooks: number;
};

type AdminNavContextValue = {
  /** Whether the off-canvas menu (mobile drawer / tablet overlay) is open. */
  navOpen: boolean;
  /** Opens the menu; focus returns to `opener` when it closes. */
  openNav: (opener?: HTMLElement | null) => void;
  closeNav: () => void;
  openerRef: RefObject<HTMLElement | null>;
  badges: AdminBadges;
  hasPending: boolean;
};

const EMPTY_BADGES: AdminBadges = { demos: 0, payments: 0, photobooks: 0, customPhotobooks: 0 };

const AdminNavContext = createContext<AdminNavContextValue | null>(null);

function listFrom<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  const data = (payload as { data?: unknown } | null)?.data;
  return Array.isArray(data) ? (data as T[]) : [];
}

export function AdminNavProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const [navPathname, setNavPathname] = useState(pathname);
  const [badges, setBadges] = useState<AdminBadges>(EMPTY_BADGES);
  const openerRef = useRef<HTMLElement | null>(null);

  // Close the menu on navigation (adjusting state during render instead of in an effect).
  if (navPathname !== pathname) {
    setNavPathname(pathname);
    setNavOpen(false);
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`/admin-api/demo/requests`).then((r) => r.json()).catch(() => []),
      fetch(`/admin-api/orders`).then((r) => r.json()).catch(() => []),
      fetch("/admin-api/photobook/custom-requests").then((r) => r.json()).catch(() => []),
    ]).then(([demosData, ordersData, customPhotobooksData]) => {
      if (cancelled) return;
      const demos = listFrom<{ status: string }>(demosData);
      const orders = listFrom<{ status: string; channel: string }>(ordersData);
      const customPhotobooks = listFrom<{ status: string }>(customPhotobooksData);
      setBadges({
        demos: demos.filter((d) => d.status === "RECEIVED").length,
        payments: orders.filter((o) => o.status === "UNDER_PAYMENT_REVIEW").length,
        // Photobooks with a payment proof awaiting review: the real inbox (it rises
        // when a payment needs review and drops once approved), unlike CONFIRMED,
        // which is transient and always yielded 0.
        photobooks: orders.filter((o) => o.channel === "PHOTOBOOK" && o.status === "UNDER_PAYMENT_REVIEW").length,
        customPhotobooks: customPhotobooks.filter((request) => request.status === "PENDING_REVIEW").length,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [pathname]); // re-fetch on navigation to keep counts fresh

  const openNav = useCallback((opener?: HTMLElement | null) => {
    openerRef.current = opener ?? null;
    setNavOpen(true);
  }, []);

  const closeNav = useCallback(() => setNavOpen(false), []);

  const value = useMemo<AdminNavContextValue>(
    () => ({
      navOpen,
      openNav,
      closeNav,
      openerRef,
      badges,
      hasPending: Object.values(badges).some((count) => count > 0),
    }),
    [navOpen, openNav, closeNav, badges],
  );

  return <AdminNavContext.Provider value={value}>{children}</AdminNavContext.Provider>;
}

export function useAdminNav(): AdminNavContextValue {
  const context = useContext(AdminNavContext);
  if (!context) throw new Error("useAdminNav must be used inside <AdminNavProvider>");
  return context;
}
