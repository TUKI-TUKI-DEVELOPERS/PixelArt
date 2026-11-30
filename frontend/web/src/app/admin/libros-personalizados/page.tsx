"use client";

import AdminPage from "@/components/admin/AdminPage";
import PageHeader from "@/components/admin/PageHeader";
import DataTable, { type DataTableColumn } from "@/components/admin/DataTable";
import styles from "./page.module.css";

const CATEGORIES = [
  { id: 1, name: "Infantil", models: 2, templates: 5, active: true },
  { id: 2, name: "Romántico", models: 3, templates: 8, active: true },
  { id: 3, name: "Familiar", models: 6, templates: 12, active: true },
];

const MODELS = [
  { id: 1, name: "Aventura Espacial", category: "Infantil", templates: 2, active: true },
  { id: 2, name: "Princesa del Bosque", category: "Infantil", templates: 3, active: true },
  { id: 3, name: "10 Razones por las que Te Amo", category: "Romántico", templates: 3, active: true },
  { id: 4, name: "Mi Amor", category: "Romántico", templates: 3, active: true },
  { id: 5, name: "1025 Días Enamorándome De Ti", category: "Romántico", templates: 2, active: true },
  { id: 6, name: "Papá, Mi Héroe", category: "Familiar", templates: 2, active: true },
  { id: 7, name: "Mamá, Mi Heroína", category: "Familiar", templates: 2, active: true },
  { id: 8, name: "Te Amo, Abuelo", category: "Familiar", templates: 2, active: true },
];

type Model = (typeof MODELS)[number];

const LINK_BUTTON: React.CSSProperties = { fontSize: "12px", background: "none", border: "none", cursor: "pointer", fontWeight: 600, fontFamily: "inherit" };
// Card buttons are bordered touch targets.
const CARD_BUTTON: React.CSSProperties = { padding: "0 12px", borderRadius: "8px", border: "1px solid #e5e7eb", background: "#fff", cursor: "pointer", fontSize: "13px", fontWeight: 700, fontFamily: "inherit" };

function ActiveBadge() {
  return <span style={{ padding: "4px 10px", borderRadius: "6px", background: "#d1fae5", color: "#065f46", fontSize: "11px", fontWeight: 600, whiteSpace: "nowrap" }}>Activo</span>;
}

function modelActions(variant: "table" | "card") {
  const base = variant === "card" ? CARD_BUTTON : LINK_BUTTON;
  return (
    <>
      <button type="button" style={{ ...base, color: "#3b82f6" }}>Editar</button>
      <button type="button" style={{ ...base, color: "#8b5cf6" }}>Plantillas</button>
    </>
  );
}

const MODEL_COLUMNS: DataTableColumn<Model>[] = [
  { key: "name", header: "Modelo", cell: (m) => m.name, style: { fontSize: "14px", fontWeight: 600, color: "#111" } },
  { key: "category", header: "Categoría", cell: (m) => m.category, style: { fontSize: "13px", color: "#374151" } },
  { key: "templates", header: "Plantillas", cell: (m) => m.templates, style: { fontSize: "13px", color: "#374151" } },
  { key: "status", header: "Estado", cell: () => <ActiveBadge /> },
  { key: "actions", header: "Acciones", cell: () => <div className={styles.rowActions}>{modelActions("table")}</div> },
];

export default function AdminPersonalizadosPage() {
  return (
    <AdminPage>
      <PageHeader title="Libros Personalizados" subtitle="Gestión de categorías, modelos y plantillas" spacing={32} />

      {/* Categorías */}
      <section className={styles.panel} style={{ marginBottom: "24px" }}>
        <div className={styles.panelHeader}>
          <h2 style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}>Categorías</h2>
          <button className={styles.addButton}>+ Agregar</button>
        </div>
        <div className={styles.categories}>
          {CATEGORIES.map((c) => (
            <div key={c.id} className={styles.category}>
              <div style={{ fontSize: "16px", fontWeight: 700, color: "#111", marginBottom: "8px" }}>{c.name}</div>
              <div style={{ fontSize: "13px", color: "#6b7280" }}>{c.models} modelos · {c.templates} plantillas</div>
              <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
                <button style={{ ...LINK_BUTTON, color: "#3b82f6" }}>Editar</button>
                <button style={{ ...LINK_BUTTON, color: "#ef4444" }}>Desactivar</button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Modelos */}
      <section className={styles.panel}>
        <div className={styles.panelHeader} data-stack="">
          <h2 style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}>Modelos y Plantillas</h2>
          <button className={styles.addButton}>+ Agregar Modelo</button>
        </div>
        <DataTable
          label="Modelos y plantillas"
          columns={MODEL_COLUMNS}
          rows={MODELS}
          rowKey={(m) => m.id}
          frame="none"
          look={{ headBackground: "transparent", headPadding: "10px 16px", cellPadding: "12px 16px" }}
          card={(m) => ({
            title: m.name,
            badge: <ActiveBadge />,
            subtitle: m.category,
            meta: <span>{m.templates} plantillas</span>,
            actions: modelActions("card"),
          })}
        />
      </section>
    </AdminPage>
  );
}
