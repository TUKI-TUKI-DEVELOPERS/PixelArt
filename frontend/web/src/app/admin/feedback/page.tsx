"use client";

import { useState, useEffect } from "react";
import AdminPage from "@/components/admin/AdminPage";
import PageHeader from "@/components/admin/PageHeader";
import DataTable, { type DataTableColumn } from "@/components/admin/DataTable";
import styles from "./page.module.css";

type FeedbackItem = { id: number; orderId: number; stars: number; ratingX2: number; comment: string | null; redirectedToGoogle: boolean; createdAt: string };

function GoogleBadge({ item }: { item: FeedbackItem }) {
  return (
    <span style={{ fontSize: "11px", fontWeight: 600, padding: "3px 8px", borderRadius: "4px", background: item.redirectedToGoogle ? "#d1fae5" : "#f3f4f6", color: item.redirectedToGoogle ? "#065f46" : "#9ca3af" }}>
      {item.redirectedToGoogle ? "Sí" : "No"}
    </span>
  );
}

const formatDate = (item: FeedbackItem) => new Date(item.createdAt).toLocaleDateString("es-PE");
const ratingColor = (item: FeedbackItem) => (item.stars >= 4.5 ? "#22c55e" : "#f59e0b");

const COLUMNS: DataTableColumn<FeedbackItem>[] = [
  { key: "order", header: "Orden", cell: (f) => `#${f.orderId}`, style: { fontSize: "13px", fontWeight: 600 }, skeletonWidth: 50 },
  { key: "rating", header: "Rating", cell: (f) => f.stars, style: (f) => ({ fontSize: "15px", fontWeight: 700, color: ratingColor(f) }), skeletonWidth: 40 },
  { key: "comment", header: "Comentario", cell: (f) => f.comment ?? "—", style: { fontSize: "13px", color: "#6b7280", maxWidth: "300px" }, skeletonWidth: 200 },
  { key: "google", header: "Google", cell: (f) => <GoogleBadge item={f} />, skeletonWidth: 40 },
  { key: "date", header: "Fecha", cell: formatDate, style: { fontSize: "12px", color: "#9ca3af", whiteSpace: "nowrap" }, skeletonWidth: 70 },
];

export default function FeedbackAdminPage() {
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/admin-api/feedback`).then((r) => r.json()).then(setItems).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const avgRating = items.length > 0 ? items.reduce((s, f) => s + f.stars, 0) / items.length : 0;
  const highRatings = items.filter((f) => f.stars >= 4.5);
  const lowRatings = items.filter((f) => f.stars < 4.5);

  return (
    <AdminPage>
      <PageHeader title="Feedback" subtitle={<>Rating ≥4.5 redirige a Google, &lt;4.5 queda aquí para mejorar</>} />

      {loading ? (
        <>
          <style>{`@keyframes sk-pulse{0%,100%{opacity:1}50%{opacity:.35}}`}</style>
          {/* KPI skeletons */}
          <div className={styles.kpis}>
            {[0, 1, 2].map((i) => (
              <div key={i} className={styles.kpi} style={{ background: "#fff", border: "1px solid #e5e7eb", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                <div style={{ width: 56, height: 36, borderRadius: 6, background: "#f0f0f0", animation: "sk-pulse 1.4s ease-in-out infinite" }} />
                <div style={{ width: 100, maxWidth: "100%", height: 13, borderRadius: 4, background: "#f0f0f0", animation: "sk-pulse 1.4s ease-in-out infinite" }} />
              </div>
            ))}
          </div>
          <DataTable label="Feedback" columns={COLUMNS} rows={[]} rowKey={(f) => f.id} card={() => ({})} loading skeletonRows={5} />
        </>
      ) : items.length === 0 ? (
        <div style={{ padding: "48px", textAlign: "center", color: "#999" }}>No hay feedbacks aún.</div>
      ) : (
        <>
          {/* KPIs */}
          <div className={styles.kpis}>
            <div className={styles.kpi} style={{ background: "#fff", border: "1px solid #e5e7eb" }}>
              <div className={styles.kpiValue} style={{ color: "#111" }}>{avgRating.toFixed(1)}</div>
              <div className={styles.kpiLabel} style={{ color: "#6b7280" }}>Promedio General</div>
            </div>
            <div className={styles.kpi} style={{ background: "#d1fae5" }}>
              <div className={styles.kpiValue} style={{ color: "#065f46" }}>{highRatings.length}</div>
              <div className={styles.kpiLabel} style={{ color: "#065f46" }}>Redirigidos a Google (≥4.5)</div>
            </div>
            <div className={styles.kpi} style={{ background: "#fef3c7" }}>
              <div className={styles.kpiValue} style={{ color: "#92400e" }}>{lowRatings.length}</div>
              <div className={styles.kpiLabel} style={{ color: "#92400e" }}>Para mejorar (&lt;4.5)</div>
            </div>
          </div>

          {/* Low ratings alert */}
          {lowRatings.length > 0 && (
            <div className={styles.attention}>
              <h2 style={{ margin: "0 0 16px 0", fontSize: "18px", fontWeight: 700, color: "#92400e" }}>Requieren Atención</h2>
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {lowRatings.map((f) => (
                  <div key={f.id} style={{ padding: "14px", borderRadius: "10px", background: "#fffbeb", border: "1px solid #fde68a" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
                      <span style={{ fontSize: "14px", fontWeight: 600 }}>Orden #{f.orderId}</span>
                      <span style={{ fontSize: "16px", fontWeight: 700, color: "#92400e", whiteSpace: "nowrap" }}>{f.stars} / 5</span>
                    </div>
                    {f.comment && <p style={{ margin: 0, fontSize: "13px", color: "#6b7280", overflowWrap: "anywhere" }}>{f.comment}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* All feedback table */}
          <DataTable
            label="Feedback"
            columns={COLUMNS}
            rows={items}
            rowKey={(f) => f.id}
            card={(f) => ({
              label: `Orden #${f.orderId}`,
              badge: <span style={{ fontSize: "15px", fontWeight: 700, color: ratingColor(f) }}>{f.stars} / 5</span>,
              subtitle: f.comment ?? "—",
              meta: <><span>Google: <GoogleBadge item={f} /></span><span>{formatDate(f)}</span></>,
            })}
          />
        </>
      )}
    </AdminPage>
  );
}
