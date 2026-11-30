"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import AdminPage from "@/components/admin/AdminPage";
import PageHeader from "@/components/admin/PageHeader";
import FilterChips from "@/components/admin/FilterChips";
import DataTable, { type DataTableColumn } from "@/components/admin/DataTable";
import styles from "./page.module.css";

type Project = { id: number; customerEmail: string; customerFullName: string | null; photobookThemeId: number; pageCount: number; calculatedTotalCents: number; status: string; createdAt: string };

const STATUS_MAP: Record<string, { bg: string; text: string; label: string }> = {
  DRAFT: { bg: "#f3f4f6", text: "#6b7280", label: "Borrador" },
  CONFIRMED: { bg: "#dbeafe", text: "#1e40af", label: "Confirmado" },
  CONVERTED_TO_ORDER: { bg: "#d1fae5", text: "#065f46", label: "Orden Creada" },
  CANCELLED: { bg: "#fee2e2", text: "#991b1b", label: "Cancelado" },
};

type FilterKey = "CONVERTED_TO_ORDER" | "CONFIRMED" | "DRAFT" | "CANCELLED";

// Most projects are empty drafts, so the list opens on the ones that became orders.
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "CONVERTED_TO_ORDER", label: "Con orden" },
  { key: "CONFIRMED", label: "Confirmados" },
  { key: "DRAFT", label: "Borradores" },
  { key: "CANCELLED", label: "Cancelados" },
];

const PAGE_SIZE = 20;

function statusOf(project: Project) {
  return STATUS_MAP[project.status] ?? { bg: "#f3f4f6", text: "#374151", label: project.status };
}

function StatusBadge({ project }: { project: Project }) {
  const st = statusOf(project);
  return <span style={{ padding: "4px 10px", borderRadius: "6px", background: st.bg, color: st.text, fontSize: "11px", fontWeight: 600, whiteSpace: "nowrap" }}>{st.label}</span>;
}

function formatTotal(project: Project) {
  return `S/ ${(project.calculatedTotalCents / 100).toFixed(2)}`;
}

function formatDate(project: Project) {
  return new Date(project.createdAt).toLocaleDateString("es-PE");
}

const COLUMNS: DataTableColumn<Project>[] = [
  { key: "id", header: "#", cell: (p) => p.id, style: { fontSize: "13px", fontWeight: 600 }, skeletonWidth: 40 },
  {
    key: "customer",
    header: "Cliente",
    cell: (p) => (
      <>
        <div style={{ fontSize: "13px", fontWeight: 600, color: "#111" }}>{p.customerFullName ?? "—"}</div>
        <div style={{ fontSize: "12px", color: "#9ca3af" }}>{p.customerEmail}</div>
      </>
    ),
    skeletonWidth: 130,
  },
  { key: "pages", header: "Páginas", cell: (p) => p.pageCount, style: { fontSize: "13px" }, skeletonWidth: 50 },
  { key: "total", header: "Total", cell: formatTotal, style: { fontSize: "13px", fontWeight: 600, whiteSpace: "nowrap" }, skeletonWidth: 60 },
  { key: "status", header: "Estado", cell: (p) => <StatusBadge project={p} />, skeletonWidth: 80 },
  { key: "date", header: "Fecha", cell: formatDate, hideBelow: "desktop", style: { fontSize: "12px", color: "#9ca3af" }, skeletonWidth: 70 },
  {
    key: "open",
    header: "",
    cell: (p) => <Link href={`/admin/photobooks/proyectos/${p.id}`} style={{ fontSize: "13px", fontWeight: 600, color: "#3b82f6", textDecoration: "none" }}>Ver</Link>,
    skeletonWidth: 40,
  },
];

export default function ProyectosPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterKey>("CONVERTED_TO_ORDER");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    fetch(`/admin-api/photobook/projects`).then((r) => r.json()).then(setProjects).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const filtered = projects.filter((p) => p.status === filter);
  const visible = filtered.slice(0, visibleCount);

  function changeFilter(next: FilterKey) {
    setFilter(next);
    setVisibleCount(PAGE_SIZE);
  }

  return (
    <AdminPage>
      <PageHeader title="Proyectos Photobook" subtitle="Proyectos confirmados por clientes" />

      {!loading && projects.length > 0 && (
        <FilterChips
          label="Filtrar proyectos"
          items={FILTERS.map((f) => ({ key: f.key, label: f.label, count: projects.filter((p) => p.status === f.key).length }))}
          value={filter}
          onChange={changeFilter}
        />
      )}

      {loading ? (
        <DataTable label="Proyectos photobook" columns={COLUMNS} rows={[]} rowKey={(p) => p.id} card={() => ({})} loading />
      ) : projects.length === 0 ? (
        <div style={{ padding: "48px", textAlign: "center", color: "#999" }}>No hay proyectos aún.</div>
      ) : filtered.length === 0 ? (
        <div className={styles.empty}>No hay proyectos en esta categoría.</div>
      ) : (
        <>
          <DataTable
            label="Proyectos photobook"
            columns={COLUMNS}
            rows={visible}
            rowKey={(p) => p.id}
            rowHref={(p) => `/admin/photobooks/proyectos/${p.id}`}
            rowLabel={(p) => `Ver proyecto #${p.id}`}
            card={(p) => ({
              label: `Proyecto #${p.id}`,
              badge: <StatusBadge project={p} />,
              title: p.customerFullName ?? "—",
              subtitle: `${p.pageCount} páginas · ${formatDate(p)}`,
              amount: formatTotal(p),
            })}
          />
          <div className={styles.pager}>
            <p className={styles.pagerStatus}>Mostrando {visible.length} de {filtered.length}</p>
            {visible.length < filtered.length && (
              <button type="button" className={styles.loadMore} onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
                Cargar más
              </button>
            )}
          </div>
        </>
      )}

      {/* Leyenda de estados */}
      <div className={styles.legend}>
        <div style={{ fontSize: "11px", fontWeight: 700, color: "#9ca3af", textTransform: "uppercase", letterSpacing: "0.6px", marginBottom: "14px" }}>
          Guía de estados
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "20px" }}>
          {[
            {
              bg: "#f3f4f6", text: "#6b7280", label: "Borrador",
              desc: "El cliente comenzó a armar su photobook pero aún no confirmó el pedido ni realizó el pago.",
            },
            {
              bg: "#dbeafe", text: "#1e40af", label: "Confirmado",
              desc: "El diseño quedó confirmado pero no se pudo generar la orden automáticamente. Caso excepcional — revisar manualmente.",
            },
            {
              bg: "#d1fae5", text: "#065f46", label: "Orden Creada",
              desc: "Se generó la orden a partir del comprobante subido. El pago todavía no fue verificado — falta aprobarlo en Órdenes.",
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
    </AdminPage>
  );
}
