"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { ConfirmModal } from "@/components/ui/Modal";
import AdminPage from "@/components/admin/AdminPage";
import PageHeader from "@/components/admin/PageHeader";
import FilterChips from "@/components/admin/FilterChips";
import DataTable, { ShowBelow, type DataTableColumn } from "@/components/admin/DataTable";
import styles from "./page.module.css";

const API = "";

type DemoRequest = {
  id: number;
  customerFullName: string;
  customerEmail: string;
  personalizedModelId: number;
  catalogBookVariantId: number;
  wantsCustomDedication: boolean;
  status: string;
  createdAt: string;
};

const STATUS_MAP: Record<string, { bg: string; text: string; label: string }> = {
  RECEIVED:        { bg: "#dbeafe", text: "#1e40af", label: "Recibida"            },
  PROPOSALS_SENT:  { bg: "#d1fae5", text: "#065f46", label: "Propuestas Enviadas" },
  CANCELLED:       { bg: "#fee2e2", text: "#991b1b", label: "Cancelada"           },
};

type FilterKey = "all" | "pending" | "sent" | "cancelled";

const FILTERS: { key: FilterKey; label: string; statuses?: string[] }[] = [
  { key: "all",       label: "Todas"               },
  { key: "pending",   label: "Sin propuesta",  statuses: ["RECEIVED"]       },
  { key: "sent",      label: "Enviadas",        statuses: ["PROPOSALS_SENT"] },
  { key: "cancelled", label: "Canceladas",      statuses: ["CANCELLED"]      },
];

function timeAgo(iso: string): { text: string; color: string } {
  const ms   = Date.now() - new Date(iso).getTime();
  const days = Math.floor(ms / (1000 * 60 * 60 * 24));
  if (days === 0) return { text: "Hoy",         color: "#22c55e" };
  if (days === 1) return { text: "Ayer",         color: "#6b7280" };
  if (days <= 3)  return { text: `${days} días`, color: "#f59e0b" };
  return             { text: `${days} días`, color: "#ef4444" };
}

function StatusBadge({ req }: { req: DemoRequest }) {
  const st = STATUS_MAP[req.status] ?? { bg: "#f3f4f6", text: "#374151", label: req.status };
  return <span style={{ display: "inline-block", padding: "4px 10px", borderRadius: "6px", background: st.bg, color: st.text, fontSize: "11px", fontWeight: 600 }}>{st.label}</span>;
}

// Card buttons are bordered touch targets; table links stay plain text.
const CARD_BUTTON: React.CSSProperties = { padding: "0 12px", borderRadius: "8px", border: "1px solid #e5e7eb", background: "#fff", fontSize: "13px", fontWeight: 700, textDecoration: "none", fontFamily: "inherit" };

export default function SolicitudesPage() {
  const [requests,    setRequests]    = useState<DemoRequest[]>([]);
  const [modelNames,  setModelNames]  = useState<Record<number, string>>({});
  const [loading,     setLoading]     = useState(true);
  const [filter,      setFilter]      = useState<FilterKey>("all");
  const [deletingId,  setDeletingId]  = useState<number | null>(null);
  const [confirmingRequest, setConfirmingRequest] = useState<DemoRequest | null>(null);

  async function handleDeleteRequest(id: number) {
    setDeletingId(id);
    try {
      const res = await fetch(`/admin-api/demo/requests/${id}`, { method: "DELETE" });
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error((err as { message?: string }).message ?? "Error al borrar"); }
      setRequests((prev) => prev.filter((r) => r.id !== id));
      setConfirmingRequest(null);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Error al borrar");
    } finally {
      setDeletingId(null);
    }
  }

  useEffect(() => {
    Promise.all([
      fetch(`/admin-api/demo/requests`).then((r) => r.json()).catch(() => []),
      // Cargar nombres de modelos: primero categorías, luego modelos de cada una
      fetch(`${API}/api/personalized/categories`)
        .then((r) => r.json())
        .then(async (cats) => {
          const categories: { id: number | string }[] = Array.isArray(cats) ? cats : cats.data ?? [];
          const results = await Promise.all(
            categories.map((cat) =>
              fetch(`${API}/api/personalized/categories/${cat.id}/models`)
                .then((r) => r.json())
                .catch(() => [])
            )
          );
          const map: Record<number, string> = {};
          results.flat().forEach((m: { id: number | string; name: string }) => {
            map[Number(m.id)] = m.name;
          });
          return map;
        })
        .catch(() => ({})),
    ]).then(([reqs, names]) => {
      setRequests(Array.isArray(reqs) ? reqs : reqs.data ?? []);
      setModelNames(names as Record<number, string>);
    }).finally(() => setLoading(false));
  }, []);

  const filtered = filter === "all"
    ? requests
    : requests.filter((r) => FILTERS.find((f) => f.key === filter)?.statuses?.includes(r.status));

  const counts: Record<FilterKey, number> = {
    all:       requests.length,
    pending:   requests.filter((r) => r.status === "RECEIVED").length,
    sent:      requests.filter((r) => r.status === "PROPOSALS_SENT").length,
    cancelled: requests.filter((r) => r.status === "CANCELLED").length,
  };

  const bookNameOf = (req: DemoRequest) => modelNames[req.personalizedModelId] ?? `Modelo #${req.personalizedModelId}`;

  function renderActions(req: DemoRequest, variant: "table" | "card") {
    const card = variant === "card";
    return (
      <>
        <Link
          href={`/admin/libros-personalizados/solicitudes/${req.id}`}
          style={card ? { ...CARD_BUTTON, color: "#2563eb" } : { fontSize: "13px", fontWeight: 600, color: "#3b82f6", textDecoration: "none" }}>
          Ver detalle
        </Link>
        <button
          type="button"
          disabled={deletingId === req.id}
          onClick={() => setConfirmingRequest(req)}
          title="Borrar esta solicitud (BD) — no toca archivos en storage"
          style={card
            ? { ...CARD_BUTTON, borderColor: "#fecaca", color: "#dc2626", cursor: deletingId === req.id ? "wait" : "pointer" }
            : { border: "none", background: "none", padding: 0, fontSize: "12px", fontWeight: 600, color: "#ef4444", cursor: deletingId === req.id ? "wait" : "pointer", fontFamily: "inherit" }}>
          {deletingId === req.id ? "Borrando…" : "Borrar"}
        </button>
      </>
    );
  }

  const columns: DataTableColumn<DemoRequest>[] = [
    { key: "id", header: "#", cell: (req) => req.id, style: { fontSize: "13px", fontWeight: 600, color: "#111" }, skeletonWidth: 40 },
    {
      key: "customer",
      header: "Cliente",
      cell: (req) => (
        <>
          <div style={{ fontSize: "13px", fontWeight: 600, color: "#111" }}>{req.customerFullName}</div>
          <div style={{ fontSize: "12px", color: "#9ca3af" }}>{req.customerEmail}</div>
          {/* Tablet: the book column folds in here. */}
          <ShowBelow breakpoint="desktop"><div className={styles.foldedBook}>{bookNameOf(req)}</div></ShowBelow>
        </>
      ),
      skeletonWidth: 120,
    },
    {
      key: "book",
      header: "Libro",
      cell: (req) => <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{bookNameOf(req)}</div>,
      hideBelow: "desktop",
      style: { fontSize: "13px", color: "#374151", maxWidth: "200px" },
      skeletonWidth: 180,
    },
    {
      key: "dedication",
      header: "Dedicatoria",
      cell: (req) => (req.wantsCustomDedication ? "Sí" : "No"),
      hideBelow: "desktop",
      style: (req) => ({ fontSize: "13px", color: req.wantsCustomDedication ? "#22c55e" : "#9ca3af", fontWeight: req.wantsCustomDedication ? 600 : 400 }),
      skeletonWidth: 60,
    },
    { key: "status", header: "Estado", cell: (req) => <StatusBadge req={req} />, skeletonWidth: 80 },
    {
      key: "age",
      header: "Espera",
      cell: (req) => timeAgo(req.createdAt).text,
      hideBelow: "desktop",
      style: (req) => ({ fontSize: "12px", fontWeight: 600, color: timeAgo(req.createdAt).color }),
      skeletonWidth: 55,
    },
    { key: "actions", header: "", cell: (req) => <div className={styles.tableActions}>{renderActions(req, "table")}</div>, skeletonWidth: 50 },
  ];

  return (
    <AdminPage>
      <PageHeader title="Solicitudes Demo" subtitle="Solicitudes de libros personalizados" />

      {/* Filtros */}
      {!loading && (
        <FilterChips
          label="Filtrar solicitudes"
          items={FILTERS.map((f) => ({ key: f.key, label: f.label, count: counts[f.key], urgent: f.key === "pending" }))}
          value={filter}
          onChange={setFilter}
        />
      )}

      {loading ? (
        <DataTable
          label="Solicitudes demo"
          columns={columns}
          rows={[]}
          rowKey={(req) => req.id}
          card={() => ({})}
          headCellStyle={{ letterSpacing: "0.5px" }}
          loading
        />
      ) : filtered.length === 0 ? (
        <div style={{ padding: "48px", textAlign: "center", color: "#999", background: "#fff", borderRadius: "12px", border: "1px solid #e5e7eb" }}>
          No hay solicitudes en esta categoría.
        </div>
      ) : (
        <DataTable
          label="Solicitudes demo"
          columns={columns}
          rows={filtered}
          rowKey={(req) => req.id}
          headCellStyle={{ letterSpacing: "0.5px" }}
          card={(req) => {
            const age = timeAgo(req.createdAt);
            return {
              label: `#${req.id}`,
              badge: <StatusBadge req={req} />,
              title: req.customerFullName,
              subtitle: req.customerEmail,
              meta: (
                <>
                  <span className={styles.cardBook}>{bookNameOf(req)}</span>
                  <span>Dedicatoria: <span style={{ fontWeight: 600, color: req.wantsCustomDedication ? "#16a34a" : "#9ca3af" }}>{req.wantsCustomDedication ? "Sí" : "No"}</span></span>
                  <span>Espera: <span style={{ fontWeight: 600, color: age.color }}>{age.text}</span></span>
                </>
              ),
              actions: renderActions(req, "card"),
            };
          }}
        />
      )}

      {/* Leyenda de estados */}
      <div className={styles.legend}>
        <div style={{ fontSize: "11px", fontWeight: 700, color: "#9ca3af", textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: "14px" }}>
          Guía de estados
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "20px" }}>
          {[
            {
              bg: "#dbeafe", text: "#1e40af", label: "Recibida",
              desc: "El cliente completó el formulario. Todavía no se le envió ninguna propuesta de diseño.",
            },
            {
              bg: "#d1fae5", text: "#065f46", label: "Propuestas Enviadas",
              desc: "Se generó y envió al cliente el link con las propuestas de plantillas para que elija.",
            },
            {
              bg: "#fee2e2", text: "#991b1b", label: "Cancelada",
              desc: "La solicitud fue descartada y no continuará en el flujo de producción.",
            },
          ].map((s) => (
            <div key={s.label} style={{ display: "flex", alignItems: "flex-start", gap: "10px", flex: "1 1 220px", minWidth: 0 }}>
              <span style={{ display: "inline-block", padding: "3px 10px", borderRadius: "6px", background: s.bg, color: s.text, fontSize: "11px", fontWeight: 700, whiteSpace: "nowrap", flexShrink: 0, marginTop: "1px" }}>
                {s.label}
              </span>
              <span style={{ fontSize: "12px", color: "#6b7280", lineHeight: "1.5" }}>{s.desc}</span>
            </div>
          ))}
        </div>
      </div>

      <ConfirmModal
        open={confirmingRequest !== null}
        title="¿Borrar esta solicitud?"
        message={`Se borra la fila entera de "${confirmingRequest?.customerFullName ?? ""}" (fotos y propuestas incluidas de la base de datos) — no se puede deshacer. Las imágenes en storage no se tocan.`}
        confirmLabel="Borrar"
        danger
        busy={deletingId !== null}
        onConfirm={() => confirmingRequest && handleDeleteRequest(confirmingRequest.id)}
        onCancel={() => setConfirmingRequest(null)}
      />
    </AdminPage>
  );
}
