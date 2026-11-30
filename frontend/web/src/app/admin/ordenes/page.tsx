"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { orderDiscountLabel, type OrderPromotionFields } from "@/lib/promotions/order-discount";
import AdminPage from "@/components/admin/AdminPage";
import PageHeader from "@/components/admin/PageHeader";
import FilterChips from "@/components/admin/FilterChips";
import DataTable, { ShowBelow, type DataTableColumn } from "@/components/admin/DataTable";
import styles from "./page.module.css";

const API = "";

type Order = { id: number; channel: string; status: string; customerFullName: string; customerEmail: string; totalAmountCents: number; createdAt: string } & OrderPromotionFields;

const STATUS_MAP: Record<string, { bg: string; text: string; label: string }> = {
  CONFIGURING_PHOTOBOOK:    { bg: "#f3f4f6", text: "#4b5563", label: "Configurando photobook" },
  AWAITING_PAYMENT_PROOF: { bg: "#fef3c7", text: "#92400e", label: "Esperando Pago" },
  UNDER_PAYMENT_REVIEW:   { bg: "#dbeafe", text: "#1e40af", label: "Revisando Pago" },
  PAYMENT_VERIFIED:       { bg: "#d1fae5", text: "#065f46", label: "Pago Verificado" },
  IN_PRODUCTION:          { bg: "#ede9fe", text: "#5b21b6", label: "En Producción"   },
  SHIPPED:                { bg: "#e0e7ff", text: "#3730a3", label: "Enviado"          },
  DELIVERED:              { bg: "#d1fae5", text: "#065f46", label: "Entregado"        },
  CANCELLED:              { bg: "#fee2e2", text: "#991b1b", label: "Cancelada"        },
  REJECTED:               { bg: "#fee2e2", text: "#991b1b", label: "Rechazada"        },
};

const NEXT_STATUS: Record<string, string> = {
  PAYMENT_VERIFIED: "IN_PRODUCTION",
  IN_PRODUCTION:    "SHIPPED",
  SHIPPED:          "DELIVERED",
};

const KANBAN_COLUMNS = [
  { status: "CONFIGURING_PHOTOBOOK", label: "Configurando", accent: "#6b7280", dim: "#f9fafb" },
  { status: "AWAITING_PAYMENT_PROOF", label: "Esperando Pago", accent: "#f59e0b", dim: "#fef9ee" },
  { status: "UNDER_PAYMENT_REVIEW",   label: "Revisando Pago", accent: "#3b82f6", dim: "#eff6ff" },
  { status: "PAYMENT_VERIFIED",       label: "Pago Verificado", accent: "#22c55e", dim: "#f0fdf4" },
  { status: "IN_PRODUCTION",          label: "En Producción",  accent: "#8b5cf6", dim: "#f5f3ff" },
  { status: "SHIPPED",                label: "Enviado",         accent: "#6366f1", dim: "#eef2ff" },
  { status: "DELIVERED",              label: "Entregado",       accent: "#10b981", dim: "#f0fdf4" },
];

const ACTION_STATUSES = ["AWAITING_PAYMENT_PROOF", "UNDER_PAYMENT_REVIEW"];
const ACTIVE_STATUSES = ["PAYMENT_VERIFIED", "IN_PRODUCTION", "SHIPPED"];
const DONE_STATUSES   = ["DELIVERED", "CANCELLED", "REJECTED"];

type FilterKey = "all" | "action" | "active" | "done";
type ViewKey   = "table" | "kanban";

const FILTERS: { key: FilterKey; label: string; statuses?: string[] }[] = [
  { key: "all",    label: "Todas"             },
  { key: "action", label: "Acción requerida", statuses: ACTION_STATUSES },
  { key: "active", label: "En curso",         statuses: ACTIVE_STATUSES },
  { key: "done",   label: "Finalizadas",      statuses: DONE_STATUSES   },
];

function timeAgo(iso: string): { text: string; color: string } {
  const ms   = Date.now() - new Date(iso).getTime();
  const days = Math.floor(ms / (1000 * 60 * 60 * 24));
  if (days === 0) return { text: "Hoy",         color: "#22c55e" };
  if (days === 1) return { text: "Ayer",         color: "#6b7280" };
  if (days <= 3)  return { text: `${days} días`, color: "#f59e0b" };
  return             { text: `${days} días`, color: "#ef4444" };
}

function ChannelBadge({ order }: { order: Order }) {
  const isCustom = order.channel === "CUSTOM_BOOK";
  return (
    <span style={{ fontSize: "11px", fontWeight: 600, padding: "3px 8px", borderRadius: "4px", background: isCustom ? "#fef3c7" : "#ede9fe", color: isCustom ? "#92400e" : "#5b21b6", whiteSpace: "nowrap" }}>
      {isCustom ? "Custom" : "Photo"}
    </span>
  );
}

function StatusBadge({ order }: { order: Order }) {
  const st = STATUS_MAP[order.status] ?? { bg: "#f3f4f6", text: "#374151", label: order.status };
  return <span style={{ padding: "4px 10px", borderRadius: "6px", background: st.bg, color: st.text, fontSize: "11px", fontWeight: 600, whiteSpace: "nowrap" }}>{st.label}</span>;
}

// ─── Kanban Card ────────────────────────────────────────────────────────────
function KanbanCard({ o, acting, onApprove, onReject, onAdvance }: {
  o: Order;
  acting: number | null;
  onApprove: (id: number) => void;
  onReject:  (id: number) => void;
  onAdvance: (id: number, next: string) => void;
}) {
  const isActing  = acting === o.id;
  const nextSt    = NEXT_STATUS[o.status];
  const nextLabel = nextSt ? (STATUS_MAP[nextSt]?.label ?? nextSt) : null;
  const age       = timeAgo(o.createdAt);

  return (
    <div className={styles.kanbanCard}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: "11px", fontWeight: 600, color: "#9ca3af" }}>#{o.id}</span>
        <span style={{ fontSize: "10px", fontWeight: 700, padding: "2px 6px", borderRadius: "4px", background: o.channel === "CUSTOM_BOOK" ? "#fef3c7" : "#ede9fe", color: o.channel === "CUSTOM_BOOK" ? "#92400e" : "#5b21b6" }}>
          {o.channel === "CUSTOM_BOOK" ? "Custom" : "Photo"}
        </span>
      </div>

      {/* Cliente */}
      <div>
        <div style={{ fontSize: "13px", fontWeight: 700, color: "#111", lineHeight: 1.3 }}>{o.customerFullName}</div>
        <div style={{ fontSize: "11px", color: "#9ca3af", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o.customerEmail}</div>
      </div>

      {/* Monto + tiempo */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: "13px", fontWeight: 700, color: "#111" }}>
          S/ {(o.totalAmountCents / 100).toFixed(2)}
          {orderDiscountLabel(o) && <span style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#5b21b6" }}>{orderDiscountLabel(o)}</span>}
        </span>
        <span style={{ fontSize: "11px", fontWeight: 600, color: age.color }}>{age.text}</span>
      </div>

      {/* Acciones */}
      <div className={styles.kanbanActions}>
        {o.status === "UNDER_PAYMENT_REVIEW" && (
          <>
            <button disabled={isActing} onClick={() => onApprove(o.id)}
              style={{ flex: 1, padding: "5px 0", borderRadius: "6px", border: "none", background: isActing ? "#d1fae5" : "#22c55e", color: "#fff", fontSize: "11px", fontWeight: 700, cursor: isActing ? "not-allowed" : "pointer", fontFamily: "inherit", opacity: isActing ? 0.6 : 1 }}>
              {isActing ? "…" : "✓ Aprobar"}
            </button>
            <button disabled={isActing} onClick={() => onReject(o.id)} aria-label="Rechazar pago" title="Rechazar pago"
              style={{ padding: "5px 8px", borderRadius: "6px", border: "1px solid #fca5a5", background: "#fff", color: "#ef4444", fontSize: "11px", fontWeight: 700, cursor: isActing ? "not-allowed" : "pointer", fontFamily: "inherit", opacity: isActing ? 0.6 : 1 }}>
              ✕
            </button>
          </>
        )}
        {nextLabel && o.status !== "UNDER_PAYMENT_REVIEW" && (
          <button disabled={isActing} onClick={() => onAdvance(o.id, nextSt!)}
            style={{ flex: 1, padding: "5px 0", borderRadius: "6px", border: "none", background: isActing ? "#dbeafe" : "#3b82f6", color: "#fff", fontSize: "11px", fontWeight: 700, cursor: isActing ? "not-allowed" : "pointer", fontFamily: "inherit", opacity: isActing ? 0.6 : 1, whiteSpace: "nowrap" }}>
            {isActing ? "…" : `→ ${nextLabel}`}
          </button>
        )}
        <Link href={`/admin/ordenes/${o.id}`}
          style={{ padding: "5px 8px", borderRadius: "6px", border: "1px solid #e5e7eb", background: "#fff", color: "#6b7280", fontSize: "11px", fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>
          Ver
        </Link>
      </div>
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────
export default function OrdenesPage() {
  const [orders,  setOrders]  = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter,  setFilter]  = useState<FilterKey>("all");
  const [view,    setView]    = useState<ViewKey>("table");
  const [acting,  setActing]  = useState<number | null>(null);

  function loadOrders(): Promise<void> {
    return fetch(`/admin-api/orders`)
      .then((r) => r.json())
      .then((data) => setOrders(Array.isArray(data) ? data : data.data ?? []))
      .catch(() => {});
  }

  useEffect(() => { loadOrders(); setLoading(false); }, []);

  async function reviewPayment(orderId: number, action: "APPROVE" | "REJECT") {
    setActing(orderId);
    try {
      const res = await fetch(`/admin-api/orders/${orderId}/review-payment`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, rejectionReason: action === "REJECT" ? "Voucher no válido" : undefined }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { message?: string } | null;
        throw new Error(body?.message ?? "Error al procesar el pago. Revisa el detalle de la orden.");
      }
      // Keep the buttons disabled until the reviewed order is on screen, so a
      // slow reload cannot invite a second click.
      await loadOrders();
    } catch (error) { alert(error instanceof Error ? error.message : "Error al procesar el pago. Revisa el detalle de la orden."); }
    finally { setActing(null); }
  }

  async function advanceStatus(orderId: number, nextStatus: string) {
    setActing(orderId);
    try {
      const res = await fetch(`/admin-api/orders/${orderId}/advance-status`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newStatus: nextStatus }),
      });
      if (!res.ok) throw new Error();
      loadOrders();
    } catch { alert("Error al avanzar el estado."); }
    finally { setActing(null); }
  }

  const filtered = filter === "all"
    ? orders
    : orders.filter((o) => FILTERS.find((f) => f.key === filter)?.statuses?.includes(o.status));

  const counts: Record<FilterKey, number> = {
    all:    orders.length,
    action: orders.filter((o) => ACTION_STATUSES.includes(o.status)).length,
    active: orders.filter((o) => ACTIVE_STATUSES.includes(o.status)).length,
    done:   orders.filter((o) => DONE_STATUSES.includes(o.status)).length,
  };

  function renderActions(o: Order) {
    const isActing  = acting === o.id;
    const nextSt    = NEXT_STATUS[o.status];
    const nextLabel = nextSt ? (STATUS_MAP[nextSt]?.label ?? nextSt) : null;
    return (
      <>
        {o.status === "UNDER_PAYMENT_REVIEW" && (
          <>
            <button disabled={isActing} onClick={() => reviewPayment(o.id, "APPROVE")}
              style={{ padding: "5px 10px", borderRadius: "6px", border: "none", background: isActing ? "#d1fae5" : "#22c55e", color: "#fff", fontSize: "12px", fontWeight: 700, cursor: isActing ? "not-allowed" : "pointer", fontFamily: "inherit", opacity: isActing ? 0.6 : 1 }}>
              {isActing ? "…" : "✓ Aprobar"}
            </button>
            <button disabled={isActing} onClick={() => reviewPayment(o.id, "REJECT")} aria-label="Rechazar pago" title="Rechazar pago"
              style={{ padding: "5px 10px", borderRadius: "6px", border: "1px solid #fca5a5", background: "#fff", color: "#ef4444", fontSize: "12px", fontWeight: 700, cursor: isActing ? "not-allowed" : "pointer", fontFamily: "inherit", opacity: isActing ? 0.6 : 1 }}>
              ✕
            </button>
          </>
        )}
        {nextLabel && o.status !== "UNDER_PAYMENT_REVIEW" && (
          <button disabled={isActing} onClick={() => advanceStatus(o.id, nextSt!)}
            style={{ padding: "5px 10px", borderRadius: "6px", border: "none", background: isActing ? "#dbeafe" : "#3b82f6", color: "#fff", fontSize: "12px", fontWeight: 700, cursor: isActing ? "not-allowed" : "pointer", fontFamily: "inherit", opacity: isActing ? 0.6 : 1, whiteSpace: "nowrap" }}>
            {isActing ? "…" : `→ ${nextLabel}`}
          </button>
        )}
        <Link href={`/admin/ordenes/${o.id}`}
          style={{ fontSize: "12px", fontWeight: 600, color: "#6b7280", textDecoration: "none", padding: "5px 8px", borderRadius: "6px", border: "1px solid #e5e7eb", background: "#fff", whiteSpace: "nowrap" }}>
          Ver
        </Link>
      </>
    );
  }

  const columns: DataTableColumn<Order>[] = [
    { key: "id", header: "#", cell: (o) => o.id, style: { fontSize: "13px", fontWeight: 600 }, skeletonWidth: 40 },
    {
      key: "customer",
      header: "Cliente",
      cell: (o) => (
        <>
          <div style={{ fontSize: "13px", fontWeight: 600, color: "#111" }}>{o.customerFullName}</div>
          <div style={{ fontSize: "12px", color: "#9ca3af" }}>{o.customerEmail}</div>
          {/* Tablet: the type column folds in here to leave room for the actions. */}
          <ShowBelow breakpoint="desktop"><span className={styles.foldedBadge}><ChannelBadge order={o} /></span></ShowBelow>
        </>
      ),
      skeletonWidth: 140,
    },
    { key: "type", header: "Tipo", cell: (o) => <ChannelBadge order={o} />, hideBelow: "desktop", skeletonWidth: 55 },
    {
      key: "total",
      header: "Total",
      cell: (o) => (
        <>
          S/ {(o.totalAmountCents / 100).toFixed(2)}
          {orderDiscountLabel(o) && <div style={{ fontSize: "11px", fontWeight: 600, color: "#5b21b6" }}>{orderDiscountLabel(o)}</div>}
        </>
      ),
      style: { fontSize: "13px", fontWeight: 600, whiteSpace: "nowrap" },
      skeletonWidth: 65,
    },
    { key: "status", header: "Estado", cell: (o) => <StatusBadge order={o} />, skeletonWidth: 90 },
    {
      key: "age",
      header: "Espera",
      cell: (o) => timeAgo(o.createdAt).text,
      hideBelow: "desktop",
      style: (o) => ({ fontSize: "12px", fontWeight: 600, color: timeAgo(o.createdAt).color }),
      skeletonWidth: 60,
    },
    {
      key: "actions",
      header: "Acción",
      cell: (o) => <div className={styles.tableActions}>{renderActions(o)}</div>,
      style: { paddingTop: "10px", paddingBottom: "10px" },
      skeletonWidth: 120,
    },
  ];

  return (
    <AdminPage>
      <style>{`@keyframes sk-pulse{0%,100%{opacity:1}50%{opacity:.35}}`}</style>

      <PageHeader
        title="Órdenes"
        subtitle="Todas las órdenes del sistema"
        actionsLayout="inline"
        actions={!loading && (
          <div className={styles.viewToggle} role="group" aria-label="Vista">
            {(["table", "kanban"] as ViewKey[]).map((v) => (
              <button key={v} type="button" className={styles.viewButton} aria-pressed={view === v} onClick={() => setView(v)}>
                {v === "table" ? (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/></svg>
                    <span className={styles.viewLabel}>Tabla</span>
                  </>
                ) : (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><rect x="3" y="3" width="5" height="18" rx="1"/><rect x="10" y="3" width="5" height="18" rx="1"/><rect x="17" y="3" width="4" height="18" rx="1"/></svg>
                    <span className={styles.viewLabel}>Kanban</span>
                  </>
                )}
              </button>
            ))}
          </div>
        )}
      />

      {/* Filtros — solo en vista tabla */}
      {!loading && view === "table" && (
        <FilterChips
          label="Filtrar órdenes"
          items={FILTERS.map((f) => ({ key: f.key, label: f.label, count: counts[f.key], urgent: f.key === "action" }))}
          value={filter}
          onChange={setFilter}
        />
      )}

      {/* ─── Vista Tabla ─────────────────────────────────────────────────── */}
      {view === "table" && (
        loading ? (
          <DataTable label="Órdenes" columns={columns} rows={[]} rowKey={(o) => o.id} card={() => ({})} loading />
        ) : filtered.length === 0 ? (
          <div style={{ padding: "48px", textAlign: "center", color: "#999", background: "#fff", borderRadius: "12px", border: "1px solid #e5e7eb" }}>
            No hay órdenes en esta categoría.
          </div>
        ) : (
          <DataTable
            label="Órdenes"
            columns={columns}
            rows={filtered}
            rowKey={(o) => o.id}
            rowStyle={(o) => (o.status === "UNDER_PAYMENT_REVIEW" ? { background: "#fefce8" } : undefined)}
            card={(o) => {
              const age = timeAgo(o.createdAt);
              const discount = orderDiscountLabel(o);
              return {
                label: <>#{o.id} <ChannelBadge order={o} /></>,
                badge: <StatusBadge order={o} />,
                title: o.customerFullName,
                subtitle: o.customerEmail,
                amount: `S/ ${(o.totalAmountCents / 100).toFixed(2)}`,
                meta: (
                  <>
                    {discount && <span style={{ fontWeight: 600, color: "#5b21b6" }}>{discount}</span>}
                    <span>Espera: <span style={{ fontWeight: 600, color: age.color }}>{age.text}</span></span>
                  </>
                ),
                actions: renderActions(o),
              };
            }}
          />
        )
      )}

      {/* ─── Vista Kanban ─────────────────────────────────────────────────── */}
      {view === "kanban" && (
        loading ? (
          <div className={styles.kanbanScroller}>
            <div className={styles.kanbanTrack}>
              {KANBAN_COLUMNS.map((col) => (
                <div key={col.status} className={styles.kanbanColumn} style={{ background: "#f9fafb" }}>
                  <div style={{ height: "20px", width: "120px", borderRadius: "4px", background: "#e5e7eb", animation: "sk-pulse 1.4s ease-in-out infinite" }} />
                  {[1, 2].map((i) => <div key={i} style={{ height: "110px", borderRadius: "10px", background: "#e5e7eb", animation: "sk-pulse 1.4s ease-in-out infinite" }} />)}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className={styles.kanbanScroller}>
            <div className={styles.kanbanTrack}>
              {KANBAN_COLUMNS.map((col) => {
                const colOrders = orders.filter((o) => o.status === col.status);
                return (
                  <section key={col.status} className={styles.kanbanColumn} style={{ background: col.dim }} aria-label={col.label}>
                    {/* Column header */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "4px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <div style={{ width: "8px", height: "8px", borderRadius: "50%", background: col.accent, flexShrink: 0 }} />
                        <span style={{ fontSize: "12px", fontWeight: 700, color: "#374151" }}>{col.label}</span>
                      </div>
                      <span style={{ background: colOrders.length > 0 ? col.accent : "#e5e7eb", color: colOrders.length > 0 ? "#fff" : "#9ca3af", fontSize: "11px", fontWeight: 700, borderRadius: "999px", padding: "1px 7px", minWidth: "20px", textAlign: "center" }}>
                        {colOrders.length}
                      </span>
                    </div>

                    {/* Cards */}
                    {colOrders.length === 0 ? (
                      <div style={{ padding: "24px 0", textAlign: "center", fontSize: "12px", color: "#d1d5db" }}>Sin órdenes</div>
                    ) : (
                      colOrders.map((o) => (
                        <KanbanCard
                          key={o.id}
                          o={o}
                          acting={acting}
                          onApprove={(id) => reviewPayment(id, "APPROVE")}
                          onReject={(id)  => reviewPayment(id, "REJECT")}
                          onAdvance={(id, next) => advanceStatus(id, next)}
                        />
                      ))
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        )
      )}
    </AdminPage>
  );
}
