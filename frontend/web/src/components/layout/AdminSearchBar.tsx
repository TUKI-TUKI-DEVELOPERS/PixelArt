"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter, usePathname } from "next/navigation";
import { ADMIN_NAV_DRAWER_ID, useAdminNav } from "./AdminNavContext";
import styles from "./AdminShell.module.css";

type OrderResult = { id: number; customerFullName: string; customerEmail: string; status: string; channel: string };
type DemoResult  = { id: number; customerFullName: string; customerEmail: string; status: string };
type SearchData  = { orders: OrderResult[]; demos: DemoResult[] };

const SEARCH_PLACEHOLDER = "Buscar cliente, email, #orden… (⌘K)";

const STATUS_LABELS: Record<string, string> = {
  AWAITING_PAYMENT_PROOF: "Esperando Pago",  UNDER_PAYMENT_REVIEW: "Revisando Pago",
  PAYMENT_VERIFIED: "Pago Verificado",        IN_PRODUCTION: "En Producción",
  SHIPPED: "Enviado",                         DELIVERED: "Entregado",
  CANCELLED: "Cancelada",                     REJECTED: "Rechazada",
  RECEIVED: "Recibida",                       PROPOSALS_SENT: "Propuestas Enviadas",
  CONFIGURING_PHOTOBOOK: "Configurando photobook",
};

// First matching prefix wins, so more specific paths go first.
const PAGE_LABELS: { prefix: string; label: string }[] = [
  { prefix: "/admin/libros-personalizados/solicitudes", label: "Solicitudes Demo"      },
  { prefix: "/admin/libros-personalizados",             label: "Libros Personalizados" },
  { prefix: "/admin/photobooks/proyectos",              label: "Photobooks"            },
  { prefix: "/admin/photobooks/a-medida",               label: "Photobooks a medida"   },
  { prefix: "/admin/photobooks",                        label: "Photobooks"            },
  { prefix: "/admin/ordenes",                           label: "Órdenes"               },
  { prefix: "/admin/feedback",                          label: "Feedback"              },
  { prefix: "/admin/promociones",                       label: "Promociones"           },
  { prefix: "/admin",                                   label: "Dashboard"             },
];

function match(q: string, ...fields: string[]): boolean {
  const lower = q.toLowerCase();
  return fields.some((f) => f?.toLowerCase().includes(lower));
}

function SearchIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
    </svg>
  );
}

export default function AdminSearchBar() {
  const router   = useRouter();
  const pathname = usePathname();
  const { navOpen, openNav, hasPending } = useAdminNav();

  const [query,      setQuery]      = useState("");
  const [data,       setData]       = useState<SearchData | null>(null);
  const [loading,    setLoading]    = useState(false);
  const [open,       setOpen]       = useState(false);
  // Mobile only: the top bar swaps to a full-width search field.
  const [searchOpen, setSearchOpen] = useState(false);

  const containerRef      = useRef<HTMLDivElement>(null);
  const inputRef          = useRef<HTMLInputElement>(null);
  const searchToggleRef   = useRef<HTMLButtonElement>(null);
  const returnFocusRef    = useRef(false);

  const pageLabel = PAGE_LABELS.find((p) => pathname.startsWith(p.prefix))?.label ?? "Admin";

  const loadData = useCallback(async () => {
    if (data || loading) return;
    setLoading(true);
    try {
      const [ordersRes, demosRes] = await Promise.all([
        fetch(`/admin-api/orders`).then((r) => r.json()).catch(() => []),
        fetch(`/admin-api/demo/requests`).then((r) => r.json()).catch(() => []),
      ]);
      setData({
        orders: Array.isArray(ordersRes) ? ordersRes : ordersRes.data ?? [],
        demos:  Array.isArray(demosRes)  ? demosRes  : demosRes.data  ?? [],
      });
    } finally { setLoading(false); }
  }, [data, loading]);

  // Focus moves into the field when search mode opens and back to the toggle when it
  // closes (after the commit, since the toggle is hidden while search mode is on).
  useEffect(() => {
    if (searchOpen) {
      inputRef.current?.focus();
    } else if (returnFocusRef.current) {
      returnFocusRef.current = false;
      searchToggleRef.current?.focus();
    }
  }, [searchOpen]);

  const closeSearch = useCallback((returnFocus: boolean) => {
    returnFocusRef.current = returnFocus;
    setSearchOpen(false);
    setOpen(false);
    setQuery("");
  }, []);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") { inputRef.current?.blur(); closeSearch(searchOpen); }
      if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); setSearchOpen(true); inputRef.current?.focus(); setOpen(true); loadData(); }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [loadData, closeSearch, searchOpen]);

  const q = query.trim();
  const matchedOrders = q && data ? data.orders.filter((o) => match(q, o.customerFullName, o.customerEmail, String(o.id))).slice(0, 6) : [];
  const matchedDemos  = q && data ? data.demos.filter((d)  => match(q, d.customerFullName, d.customerEmail, String(d.id))).slice(0, 6) : [];
  const hasResults    = matchedOrders.length > 0 || matchedDemos.length > 0;
  const showDropdown  = open && q.length > 0;

  function navigate(href: string) { closeSearch(false); router.push(href); }

  async function handleLogout() {
    await fetch("/api/admin/logout", { method: "POST" });
    window.location.href = "/admin/login";
  }

  return (
    <header className={styles.topbar} data-search-open={searchOpen || undefined}>
      <button
        type="button"
        className={`${styles.iconButton} ${styles.menuButton}`}
        aria-label="Abrir menú"
        aria-expanded={navOpen}
        aria-controls={ADMIN_NAV_DRAWER_ID}
        onClick={(e) => openNav(e.currentTarget)}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>
        </svg>
        {hasPending && <span className={styles.menuDot} data-testid="nav-pending-dot" aria-hidden="true" />}
      </button>

      {/* Current section */}
      <span className={styles.pageTitle}>{pageLabel}</span>

      {searchOpen && (
        <button type="button" className={`${styles.iconButton} ${styles.searchBack}`} aria-label="Cerrar búsqueda" onClick={() => closeSearch(true)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6"/>
          </svg>
        </button>
      )}

      {/* Search */}
      <div ref={containerRef} className={styles.search}>
        <span className={styles.searchIcon}><SearchIcon size={15} /></span>
        <input
          ref={inputRef}
          type="text"
          className={styles.searchInput}
          value={query}
          placeholder={SEARCH_PLACEHOLDER}
          aria-label="Buscar cliente, email u orden"
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => { setOpen(true); loadData(); }}
        />
        {loading && (
          <svg className={styles.spinner} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
          </svg>
        )}
        {query && (
          <button type="button" className={styles.clearButton} aria-label="Limpiar búsqueda"
            onClick={() => { setQuery(""); setOpen(false); inputRef.current?.focus(); }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        )}

        {/* Dropdown */}
        {showDropdown && (
          <div className={styles.dropdown}>
            {!hasResults ? (
              <div className={styles.noResults}>Sin resultados para &ldquo;{q}&rdquo;</div>
            ) : (
              <>
                {matchedOrders.length > 0 && (
                  <div>
                    <div className={styles.resultGroupTitle}>Órdenes</div>
                    {matchedOrders.map((o) => (
                      <button key={o.id} type="button" className={styles.resultItem} onClick={() => navigate(`/admin/ordenes/${o.id}`)}>
                        <div className={`${styles.resultIcon} ${o.channel === "CUSTOM_BOOK" ? styles.resultIconCustom : styles.resultIconPhoto}`}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                            {o.channel === "CUSTOM_BOOK" ? <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></> : <><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></>}
                          </svg>
                        </div>
                        <div className={styles.resultBody}>
                          <div className={styles.resultName}>{o.customerFullName}</div>
                          <div className={styles.resultEmail}>{o.customerEmail}</div>
                        </div>
                        <div className={styles.resultMeta}>
                          <div className={styles.resultId}>#{o.id}</div>
                          <div className={styles.resultStatus}>{STATUS_LABELS[o.status] ?? o.status}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                {matchedDemos.length > 0 && (
                  <div className={matchedOrders.length > 0 ? styles.resultGroupDivided : undefined}>
                    <div className={styles.resultGroupTitle}>Solicitudes</div>
                    {matchedDemos.map((d) => (
                      <button key={d.id} type="button" className={styles.resultItem} onClick={() => navigate(`/admin/libros-personalizados/solicitudes/${d.id}`)}>
                        <div className={`${styles.resultIcon} ${styles.resultIconDemo}`}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                            <polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>
                          </svg>
                        </div>
                        <div className={styles.resultBody}>
                          <div className={styles.resultName}>{d.customerFullName}</div>
                          <div className={styles.resultEmail}>{d.customerEmail}</div>
                        </div>
                        <div className={styles.resultMeta}>
                          <div className={styles.resultId}>#{d.id}</div>
                          <div className={styles.resultStatus}>{STATUS_LABELS[d.status] ?? d.status}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <button
        ref={searchToggleRef}
        type="button"
        className={`${styles.iconButton} ${styles.searchToggle}`}
        aria-label="Buscar"
        onClick={() => setSearchOpen(true)}
      >
        <SearchIcon />
      </button>

      {/* User + logout (tablet and desktop; on mobile they live in the drawer footer) */}
      <div className={styles.userArea}>
        <div className={styles.adminChip}>
          <div className={styles.adminAvatar}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
            </svg>
          </div>
          <span className={styles.adminName}>Admin</span>
        </div>
        <button type="button" className={styles.topbarLogout} onClick={handleLogout} title="Cerrar sesión" aria-label="Cerrar sesión">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
          </svg>
        </button>
      </div>
    </header>
  );
}
