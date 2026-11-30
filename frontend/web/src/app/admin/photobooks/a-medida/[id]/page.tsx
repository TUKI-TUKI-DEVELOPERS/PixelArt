"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import Collapsible from "@/components/admin/Collapsible";
import { downloadPdf } from "@/lib/download";
import { CustomPhotobookAiProposalPanel } from "./CustomPhotobookAiProposalPanel";
import styles from "./CustomPhotobookRequestDetailPage.module.css";

type CustomRequest = {
  id: number;
  status: string;
  occasion: string;
  requestedTheme: string;
  coverTitle: string | null;
  coverMode: string;
  brief: string;
  customerFullName: string;
  customerEmail: string;
  customerPhone: string;
  linkedPhotobookProjectId: number | null;
  openCoverAdjustment?: {
    surface: "FRONT_COVER" | "BACK_COVER" | "BOTH";
    message: string;
    createdAt: string;
  } | null;
  createdAt: string;
};

/** GET /admin-api/photobook/projects/:id/render (photobook-admin.controller.ts getRender). */
type ProjectRender = {
  pdfUrl: string;
  coversUrl: string | null;
  interiorUrl: string | null;
  isLegacyCombined: boolean;
  legacyCombinedUrl: string | null;
  generatedAt: string;
};

type RevisionAccess = {
  code: string;
  expiresAt: string;
};

// Once the customer finalized, the admin can still replace pages through an internal code the customer never sees.
const REVISION_STATUSES = ["AWAITING_PAYMENT", "READY_FOR_PRODUCTION"];

const COVER_MODE: Record<string, string> = {
  PIXELART_DESIGNED: "PixelArt diseña tapa y contratapa",
  CUSTOMER_ARTWORK: "El cliente tiene un diseño propio",
  PHOTO_BASED: "La cubierta se construirá a partir de fotos",
};

const ADJUSTMENT_SURFACE_LABEL: Record<"FRONT_COVER" | "BACK_COVER" | "BOTH", string> = {
  FRONT_COVER: "tapa frontal",
  BACK_COVER: "contratapa",
  BOTH: "tapa y contratapa",
};

export default function CustomPhotobookRequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [request, setRequest] = useState<CustomRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sendingEditorCode, setSendingEditorCode] = useState(false);
  const [editorCodeMessage, setEditorCodeMessage] = useState<string | null>(null);
  const [render, setRender] = useState<ProjectRender | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [generatingRevisionAccess, setGeneratingRevisionAccess] = useState(false);
  const [revisionAccess, setRevisionAccess] = useState<RevisionAccess | null>(null);
  const [revisionAccessError, setRevisionAccessError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const { id } = await params;
      const response = await fetch(`/admin-api/photobook/custom-requests/${id}`);
      if (!response.ok) throw new Error("No pudimos cargar esta solicitud.");
      const data: CustomRequest = await response.json();
      setRequest(data);
    }

    load().catch((loadError) => setError(loadError instanceof Error ? loadError.message : "No pudimos cargar esta solicitud."));
  }, [params]);

  useEffect(() => {
    if (request?.status !== "READY_FOR_PRODUCTION" || !request.linkedPhotobookProjectId) {
      setRender(null);
      setRenderError(null);
      return;
    }

    fetch(`/admin-api/photobook/projects/${request.linkedPhotobookProjectId}/render`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Los archivos finales todavía no están disponibles.");
        return response.json() as Promise<ProjectRender>;
      })
      .then(setRender)
      .catch((loadError) => setRenderError(loadError instanceof Error ? loadError.message : "No pudimos cargar los archivos finales."));
  }, [request?.linkedPhotobookProjectId, request?.status]);

  // Every file here is a print PDF: never save an error response in its place.
  async function downloadProductionFile(url: string, filename: string) {
    try {
      await downloadPdf(url, filename);
    } catch (downloadError) {
      alert(downloadError instanceof Error ? downloadError.message : "No se pudo descargar el archivo");
    }
  }

  async function sendEditorCode() {
    if (!request?.linkedPhotobookProjectId) return;
    setSendingEditorCode(true);
    setEditorCodeMessage(null);
    try {
      const response = await fetch(`/admin-api/photobook/custom-requests/${request.id}/editor-code/send`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "No pudimos enviar el código de editor.");
      setEditorCodeMessage("El código de acceso fue enviado al cliente.");
    } catch (sendError) {
      setEditorCodeMessage(sendError instanceof Error ? sendError.message : "No pudimos enviar el código de editor.");
    } finally {
      setSendingEditorCode(false);
    }
  }

  async function generateRevisionAccess() {
    if (!request) return;
    setGeneratingRevisionAccess(true);
    setRevisionAccess(null);
    setRevisionAccessError(null);
    try {
      const response = await fetch(`/admin-api/photobook/custom-requests/${request.id}/revision-code`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "No pudimos generar el acceso al editor.");
      setRevisionAccess({ code: data.code, expiresAt: data.expiresAt });
    } catch (generateError) {
      setRevisionAccessError(generateError instanceof Error ? generateError.message : "No pudimos generar el acceso al editor.");
    } finally {
      setGeneratingRevisionAccess(false);
    }
  }

  if (error) return <div style={{ padding: "32px", color: "#b42318" }}>{error}</div>;
  if (!request) return <div style={{ padding: "32px", color: "#777" }}>Cargando solicitud…</div>;

  const isReady = request.status === "READY_FOR_PRODUCTION";
  const projectId = request.linkedPhotobookProjectId;
  const showEditorCode = Boolean(projectId) && ["EDITOR_READY", "EDITOR_IN_PROGRESS"].includes(request.status);
  const showRevision = REVISION_STATUSES.includes(request.status);
  const hasActions = showEditorCode || isReady || showRevision;

  // On desktop these sit under the client card in the sidebar. Below 1024px
  // they are cards of their own and, once the photobook is ready for
  // production, they come first: that is what the admin opens the page for.
  const actions = hasActions && (
    <div className={styles.actions}>
      {showEditorCode && (
        <section className={styles.actionSection} aria-label="Código del editor">
          <p className={styles.sidebarLabel}>Editor del cliente</p>
          <p className={styles.actionDescription}>El código vence en siete días. Al reenviarlo se revocan códigos y sesiones anteriores.</p>
          <button className={styles.primaryAction} type="button" onClick={sendEditorCode} disabled={sendingEditorCode}>
            {sendingEditorCode ? "Enviando código…" : request.status === "EDITOR_IN_PROGRESS" ? "Reenviar código" : "Enviar código"}
          </button>
          {editorCodeMessage && <p className={styles.actionMessage} role="status">{editorCodeMessage}</p>}
        </section>
      )}

      {isReady && (
        <section className={`${styles.actionSection} ${styles.productionSection}`} aria-label="Archivos de producción">
          <p className={styles.sidebarLabel}>Archivos de producción</p>
          {render && (
            <div className={styles.downloadActions}>
              {render.isLegacyCombined ? (
                <>
                  <button
                    className={styles.secondaryAction}
                    type="button"
                    disabled={!render.legacyCombinedUrl}
                    onClick={() => render.legacyCombinedUrl && downloadProductionFile(render.legacyCombinedUrl, `photobook_${projectId}_legacy-combinado.pdf`)}
                  >
                    <Download aria-hidden="true" size={15} />
                    Archivo anterior: tapa e interior juntos
                  </button>
                  <p className={styles.actionDescription}>Este archivo anterior contiene la tapa y el interior juntos. Para imprenta, usa las exportaciones CMYK desde la orden.</p>
                </>
              ) : (
                <>
                  <button
                    className={styles.secondaryAction}
                    type="button"
                    disabled={!render.coversUrl}
                    onClick={() => render.coversUrl && downloadProductionFile(render.coversUrl, `photobook_${projectId}_cubiertas-rgb.pdf`)}
                  >
                    <Download aria-hidden="true" size={15} />
                    Descargar tapa / cubiertas RGB
                  </button>
                  <button
                    className={styles.secondaryAction}
                    type="button"
                    disabled={!render.interiorUrl}
                    onClick={() => render.interiorUrl && downloadProductionFile(render.interiorUrl, `photobook_${projectId}_interior-rgb.pdf`)}
                  >
                    <Download aria-hidden="true" size={15} />
                    Descargar interior RGB
                  </button>
                  <p className={styles.actionDescription}>Para imprenta, usa las exportaciones CMYK desde la orden.</p>
                </>
              )}
            </div>
          )}
          {renderError && <p className={styles.actionMessage} role="status">{renderError}</p>}
          {!render && !renderError && <p className={styles.actionDescription}>Preparando los archivos finales…</p>}
        </section>
      )}

      {showRevision && (
        <section className={styles.actionSection} aria-label="Revisión interna del photobook">
          <p className={styles.sidebarLabel}>Editar photobook (revisión interna)</p>
          <p className={styles.actionDescription}>Genera un acceso interno válido por 4 días. El cliente no recibe ningún aviso. Úsalo para reemplazar páginas antes de enviar el photobook a imprenta.</p>
          <button className={styles.primaryAction} type="button" onClick={generateRevisionAccess} disabled={generatingRevisionAccess}>
            {generatingRevisionAccess ? "Generando acceso…" : "Generar acceso al editor"}
          </button>
          {revisionAccess && (
            <div className={styles.revisionAccess} role="status">
              <p className={styles.actionDescription}>Código: <strong className={styles.revisionCode}>{revisionAccess.code}</strong></p>
              <p className={styles.actionDescription}>Vence: {new Date(revisionAccess.expiresAt).toLocaleString("es-PE")}</p>
              {/* A real link instead of window.open so popup blockers never swallow it. */}
              <a className={styles.secondaryAction} href={`/photobooks/acceso?code=${encodeURIComponent(revisionAccess.code)}`} target="_blank" rel="noopener noreferrer">Abrir editor</a>
            </div>
          )}
          {revisionAccessError && <p className={styles.actionMessage} role="status">{revisionAccessError}</p>}
        </section>
      )}
    </div>
  );

  return (
    <div className={styles.page}>
      <Link href="/admin/photobooks/a-medida" style={{ color: "#176fae", fontSize: "13px", fontWeight: 800, textDecoration: "none" }}>← Solicitudes a medida</Link>

      <header className={styles.header}>
        <div className={styles.heading}>
          <p style={{ margin: "0 0 8px", color: request.status === "CHANGES_REQUESTED" ? "#9f1239" : "#2d8fd5", fontSize: "11px", fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase" }}>Solicitud #{request.id} · {request.status === "CHANGES_REQUESTED" ? "Ajustes solicitados" : "Por revisar"}</p>
          <h1 className={styles.title}>{request.coverMode === "CUSTOMER_ARTWORK" ? "Tapa personalizada" : request.requestedTheme}</h1>
          <p style={{ margin: "8px 0 0", color: "#666", fontSize: "14px" }}>{request.coverMode === "CUSTOMER_ARTWORK" ? `Título solicitado: “${request.coverTitle?.trim() || "Sin título"}”` : `${request.occasion}${request.coverTitle ? ` · “${request.coverTitle}”` : ""}`}</p>
        </div>
        <a href={`https://wa.me/${request.customerPhone.replace(/\D/g, "")}`} rel="noreferrer" style={{ display: "inline-flex", minHeight: "42px", alignItems: "center", padding: "0 16px", borderRadius: "999px", background: "#111", color: "#fff", fontSize: "13px", fontWeight: 800, textDecoration: "none" }} target="_blank">Contactar por WhatsApp</a>
      </header>

      <div className={styles.content}>
        {isReady && actions}

        <div className={styles.main}>
          {request.coverMode !== "CUSTOMER_ARTWORK" && (
            <section style={{ paddingBottom: "30px", borderBottom: "1px solid #e5e7eb" }}>
              <p style={{ margin: "0 0 10px", color: "#2d8fd5", fontSize: "11px", fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase" }}>Dirección de cubierta</p>
              <h2 style={{ margin: 0, color: "#111", fontSize: "22px", lineHeight: 1.2 }}>{COVER_MODE[request.coverMode] ?? request.coverMode}</h2>
              <p style={{ margin: "18px 0 0", color: "#444", fontSize: "15px", lineHeight: 1.65, whiteSpace: "pre-wrap" }}>{request.brief}</p>
            </section>
          )}

          {request.openCoverAdjustment && (
            <section aria-label="Ajuste solicitado por el cliente" style={{ marginTop: "24px", padding: "20px", border: "1px solid #b9d8e9", borderRadius: "10px", background: "#f3faff" }}>
              <p style={{ margin: 0, color: "#176fae", fontSize: "11px", fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase" }}>Ajuste solicitado por el cliente</p>
              <h2 style={{ margin: "8px 0 0", color: "#17242d", fontSize: "20px", lineHeight: 1.25 }}>Revisar {ADJUSTMENT_SURFACE_LABEL[request.openCoverAdjustment.surface]}</h2>
              <p style={{ margin: "14px 0 0", color: "#263946", fontSize: "15px", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{request.openCoverAdjustment.message}</p>
              <p style={{ margin: "14px 0 0", color: "#526b7a", fontSize: "13px", lineHeight: 1.5 }}>Genera la nueva propuesta cuando tengas una dirección clara. Al enviar la siguiente aprobación, esta solicitud de ajuste se cerrará automáticamente.</p>
            </section>
          )}

          {/* Finished work folds on mobile once the photobook is ready for production. */}
          <Collapsible active={isReady} frame="card" title="Preparación de cubierta" hint="Completada" className={styles.coverFold}>
            <CustomPhotobookAiProposalPanel coverMode={request.coverMode} requestId={request.id} />
          </Collapsible>
        </div>

        <aside className={styles.sidebar} data-joined={hasActions || undefined}>
          <p className={styles.sidebarLabel}>Cliente</p>
          <dl className={styles.clientDetails}>
            <div><dt>Nombre</dt><dd>{request.customerFullName}</dd></div>
            <div><dt>Correo</dt><dd>{request.customerEmail}</dd></div>
            <div><dt>WhatsApp</dt><dd>{request.customerPhone}</dd></div>
            <div><dt>Recibida</dt><dd>{new Date(request.createdAt).toLocaleString("es-PE")}</dd></div>
          </dl>
        </aside>

        {!isReady && actions}
      </div>
    </div>
  );
}
