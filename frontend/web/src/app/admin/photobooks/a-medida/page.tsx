"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import AdminPage from "@/components/admin/AdminPage";
import PageHeader from "@/components/admin/PageHeader";
import DataTable, { ShowBelow, type DataTableColumn } from "@/components/admin/DataTable";
import styles from "./page.module.css";

type CustomRequest = {
  id: number;
  status: string;
  occasion: string;
  requestedTheme: string;
  coverTitle: string | null;
  coverMode: string;
  customerFullName: string;
  customerEmail: string;
  customerPhone: string;
  referenceAssetIds: number[];
  createdAt: string;
};

const STATUS: Record<string, { label: string; background: string; color: string }> = {
  PENDING_REVIEW: { label: "Por revisar", background: "#fff7ed", color: "#9a3412" },
  DESIGN_IN_PROGRESS: { label: "Diseño en curso", background: "#eff6ff", color: "#1d4ed8" },
  AWAITING_CUSTOMER: { label: "Esperando cliente", background: "#fefce8", color: "#854d0e" },
  CHANGES_REQUESTED: { label: "Ajustes solicitados", background: "#fff1f2", color: "#9f1239" },
  EDITOR_READY: { label: "Editor listo", background: "#ecfdf5", color: "#047857" },
  EDITOR_IN_PROGRESS: { label: "Editando interior", background: "#eef2ff", color: "#4338ca" },
  AWAITING_PAYMENT: { label: "Pendiente de pago", background: "#fef3c7", color: "#92400e" },
  READY_FOR_PRODUCTION: { label: "Listo para producción", background: "#f0fdf4", color: "#166534" },
  CLOSED: { label: "Cerrada", background: "#f3f4f6", color: "#4b5563" },
};

const COVER_MODE: Record<string, string> = {
  PIXELART_DESIGNED: "Diseño por PixelArt",
  CUSTOMER_ARTWORK: "Arte propio",
  PHOTO_BASED: "Tapa con fotos",
};

function statusOf(request: CustomRequest) {
  return STATUS[request.status] ?? { label: request.status, background: "#f3f4f6", color: "#4b5563" };
}

function StatusBadge({ request }: { request: CustomRequest }) {
  const status = statusOf(request);
  return <span style={{ display: "inline-flex", padding: "5px 9px", borderRadius: "999px", background: status.background, color: status.color, fontSize: "11px", fontWeight: 800, whiteSpace: "nowrap" }}>{status.label}</span>;
}

const coverModeOf = (request: CustomRequest) => COVER_MODE[request.coverMode] ?? request.coverMode;
const formatDate = (request: CustomRequest) => new Date(request.createdAt).toLocaleDateString("es-PE");

const COLUMNS: DataTableColumn<CustomRequest>[] = [
  { key: "id", header: "Solicitud", cell: (request) => `#${request.id}`, style: { color: "#111", fontSize: "13px", fontWeight: 800 }, skeletonWidth: 80 },
  {
    key: "customer",
    header: "Cliente",
    cell: (request) => <><div style={{ color: "#111", fontSize: "13px", fontWeight: 700 }}>{request.customerFullName}</div><div style={{ marginTop: "3px", color: "#777", fontSize: "12px" }}>{request.customerEmail}</div></>,
    skeletonWidth: 80,
  },
  {
    key: "idea",
    header: "Idea",
    cell: (request) => (
      <>
        <div style={{ color: "#111", fontSize: "13px", fontWeight: 700 }}>{request.requestedTheme}</div>
        <div style={{ marginTop: "3px", color: "#777", fontSize: "12px" }}>{request.occasion}</div>
        {/* Tablet: cover and date fold in here. */}
        <ShowBelow breakpoint="desktop">
          <div style={{ marginTop: "3px", color: "#777", fontSize: "12px" }}>{coverModeOf(request)} · {formatDate(request)}</div>
        </ShowBelow>
      </>
    ),
    skeletonWidth: 170,
  },
  { key: "cover", header: "Cubierta", cell: coverModeOf, hideBelow: "desktop", style: { color: "#555", fontSize: "13px" }, skeletonWidth: 80 },
  { key: "status", header: "Estado", cell: (request) => <StatusBadge request={request} />, skeletonWidth: 80 },
  { key: "date", header: "Fecha", cell: formatDate, hideBelow: "desktop", style: { color: "#777", fontSize: "12px" }, skeletonWidth: 80 },
  {
    key: "review",
    header: "",
    cell: (request) => <Link href={`/admin/photobooks/a-medida/${request.id}`} style={{ color: "#176fae", fontSize: "13px", fontWeight: 800, textDecoration: "none", whiteSpace: "nowrap" }}>Revisar →</Link>,
    skeletonWidth: 80,
  },
];

export default function CustomPhotobookRequestsPage() {
  const [requests, setRequests] = useState<CustomRequest[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/admin-api/photobook/custom-requests")
      .then((response) => response.ok ? response.json() : [])
      .then((data) => setRequests(Array.isArray(data) ? data : []))
      .catch(() => setRequests([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AdminPage maxWidth={1280}>
      <PageHeader
        className={styles.header}
        eyebrow="Photobooks"
        title="Solicitudes a medida"
        subtitle="Ideas que requieren tapa y contratapa fuera del catálogo."
        align="end"
        actionsLayout="inline"
        spacing={28}
        actions={!loading && <span style={{ color: "#666", fontSize: "13px", fontWeight: 700 }}>{requests.length} solicitud{requests.length === 1 ? "" : "es"}</span>}
      />

      <DataTable
        label="Solicitudes de photobook a medida"
        columns={COLUMNS}
        rows={requests}
        rowKey={(request) => request.id}
        empty="Aún no hay solicitudes de photobook a medida."
        loading={loading}
        skeletonRows={5}
        look={{ headBackground: "#fafafa", headPadding: "13px 16px", cellPadding: "16px", rowBorder: "#f1f1f1", minWidth: "780px" }}
        headCellStyle={{ color: "#666", fontWeight: 800, letterSpacing: "0.06em" }}
        rowHref={(request) => `/admin/photobooks/a-medida/${request.id}`}
        rowLabel={(request) => `Revisar solicitud #${request.id}`}
        card={(request) => ({
          label: `#${request.id}`,
          badge: <StatusBadge request={request} />,
          title: request.customerFullName,
          subtitle: request.customerEmail,
          meta: (
            <>
              <span className={styles.cardIdea}>{request.requestedTheme} · {request.occasion}</span>
              <span>{coverModeOf(request)} · {formatDate(request)}</span>
            </>
          ),
          cta: "Revisar →",
        })}
      />
    </AdminPage>
  );
}
