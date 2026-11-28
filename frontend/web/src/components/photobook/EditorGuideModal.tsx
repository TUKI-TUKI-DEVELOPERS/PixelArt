"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftRight, CloudCheck, Copy, Hand, LayoutGrid, LayoutTemplate, MousePointerClick, Move, Upload, WandSparkles, X, ZoomIn,
} from "lucide-react";

export const EDITOR_GUIDE_STORAGE_KEY = "pixelart_editor_guide_dismissed_v1";

/** True when the visitor asked not to see the guide again. Storage failures count as "not dismissed". */
export function isEditorGuideDismissed(): boolean {
  try {
    return localStorage.getItem(EDITOR_GUIDE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberDismissal() {
  try {
    localStorage.setItem(EDITOR_GUIDE_STORAGE_KEY, "1");
  } catch {
    /* Private mode or blocked storage: the guide simply shows again next time. */
  }
}

type Props = {
  isMobile: boolean;
  /** Custom and revision editors keep a fixed page count: no add, duplicate or delete. */
  fixedPageCount: boolean;
  revisionMode?: boolean;
  accent?: string;
  onClose: () => void;
};

type Feature = { key: string; icon: LucideIcon; title: string; description: string; isNew?: boolean };

/* Every row maps to a tool that exists in the current editor mode and device. */
function editorFeatures({ isMobile, fixedPageCount, revisionMode }: Pick<Props, "isMobile" | "fixedPageCount" | "revisionMode">): Feature[] {
  const features: Array<Feature | false> = [
    {
      key: "upload", icon: Upload, title: "Sube tus fotos",
      description: isMobile
        ? "Toca «Agregar» en la tira de fotos para sumar más."
        : "Usa «Subir fotos» en el panel Mis Fotos o arrástralas desde tu computadora.",
    },
    { key: "auto", icon: WandSparkles, title: "Auto-distribuir", description: "Reparte todas tus fotos en las páginas eligiendo 1, 2, 3 o 4 por página." },
    { key: "layout", icon: LayoutTemplate, title: "Diseño de cada página", description: "Elige 1, 2, 3 o 4 fotos por página con los botones de diseño." },
    isMobile
      ? { key: "place", icon: Hand, title: "Coloca fotos con un toque", description: "Toca un espacio de la página y luego la foto que quieres poner." }
      : { key: "place", icon: MousePointerClick, title: "Arrastra fotos a las páginas", description: "Lleva una foto de Mis Fotos a cualquier espacio de una página." },
    !isMobile && { key: "swap", icon: ArrowLeftRight, title: "Intercambia fotos", description: "Arrastra una foto ya colocada sobre otra para cambiarlas de lugar, incluso entre páginas." },
    {
      key: "framing", icon: Move, title: "Ajusta el encuadre",
      description: isMobile
        ? "Toca dos veces una foto para moverla y usa −/+ para acercarla."
        : "Pulsa el ícono de movimiento sobre la foto y arrástrala; acerca con −/+ o la rueda del mouse.",
    },
    !isMobile && { key: "zoom", icon: ZoomIn, title: "Vista ampliada", description: "Usa la lupa al pie de cada página para verla en grande." },
    { key: "order", icon: LayoutGrid, title: "Ordenar páginas", description: "Cambia el orden de tus páginas arrastrándolas o con las flechas Antes y Después.", isNew: true },
    !fixedPageCount && {
      key: "pages", icon: Copy, title: "Agrega, duplica o elimina páginas",
      description: isMobile
        ? "Usa «+ Página» y los botones junto al diseño para duplicar o eliminar la página."
        : "Usa «+ Agregar página» y los botones de cada página para duplicarla o eliminarla.",
    },
    {
      key: "autosave", icon: CloudCheck, title: "Guardado automático",
      description: revisionMode
        ? "Tu avance se guarda solo como borrador; el libro cambia únicamente cuando guardas la revisión."
        : "Tu avance se guarda solo mientras editas, así puedes continuar después.",
    },
  ];
  return features.filter((feature): feature is Feature => Boolean(feature));
}

/** Welcome guide shown when the page editor opens; it lists what the editor can do. */
export default function EditorGuideModal({ isMobile, fixedPageCount, revisionMode = false, accent = "#804187", onClose }: Props) {
  const titleId = useId();
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const dontShowAgainRef = useRef(dontShowAgain);
  dontShowAgainRef.current = dontShowAgain;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  function close() {
    if (dontShowAgainRef.current) rememberDismissal();
    onCloseRef.current();
  }

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    primaryRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const features = editorFeatures({ isMobile, fixedPageCount, revisionMode });

  return (
    <div
      onClick={close}
      style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(23, 17, 12, 0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: isMobile ? 12 : 24 }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        style={{ width: "min(540px, 100%)", maxHeight: "100%", display: "flex", flexDirection: "column", background: "#FFFEF9", borderRadius: 16, overflow: "hidden", boxShadow: "0 24px 64px rgba(0,0,0,0.3)" }}
      >
        {/* Header */}
        <div style={{ position: "relative", padding: isMobile ? "20px 52px 14px 18px" : "26px 60px 16px 26px", background: "linear-gradient(180deg, #f7f4ef 0%, #FFFEF9 100%)", borderBottom: "1px solid #ece5da" }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: accent, textTransform: "uppercase", letterSpacing: 1.4, marginBottom: 6 }}>Editor de photobook</div>
          <h2 id={titleId} style={{ margin: 0, fontFamily: "'Playfair Display', serif", fontSize: isMobile ? 23 : 27, fontWeight: 700, color: "#2b2118", lineHeight: 1.2 }}>Así funciona el editor</h2>
          <p style={{ margin: "8px 0 0", fontSize: 14, color: "#7a6b5d", lineHeight: 1.5 }}>Todo lo que puedes hacer para dejar tu photobook a tu gusto.</p>
          <button
            type="button"
            aria-label="Cerrar guía"
            onClick={close}
            style={{ position: "absolute", top: isMobile ? 10 : 14, right: isMobile ? 8 : 14, width: 44, height: 44, borderRadius: 12, border: "none", background: "transparent", color: "#6b5e52", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
          >
            <X size={22} aria-hidden="true" />
          </button>
        </div>

        {/* Features */}
        <ul style={{ listStyle: "none", margin: 0, padding: isMobile ? "6px 18px" : "8px 26px", overflowY: "auto", overscrollBehavior: "contain", flex: 1, minHeight: 0 }}>
          {features.map(({ key, icon: Icon, title, description, isNew }) => (
            <li key={key} style={{ display: "flex", alignItems: "flex-start", gap: 14, padding: "12px 0", borderBottom: "1px solid #f1ebe2" }}>
              <span aria-hidden="true" style={{ flexShrink: 0, width: 38, height: 38, borderRadius: 11, background: isNew ? accent : `${accent}14`, color: isNew ? "#fff" : accent, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Icon size={19} strokeWidth={2} />
              </span>
              <div style={{ minWidth: 0, paddingTop: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span data-feature-title="" style={{ fontSize: 14, fontWeight: 700, color: "#2b2118" }}>{title}</span>
                  {isNew && <span style={{ padding: "2px 8px", borderRadius: 999, background: `${accent}18`, color: accent, fontSize: 10, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.6 }}>Nuevo</span>}
                </div>
                <p style={{ margin: "3px 0 0", fontSize: 13, color: "#6b5e52", lineHeight: 1.45 }}>{description}</p>
              </div>
            </li>
          ))}
        </ul>

        {/* Footer */}
        <div style={{ padding: isMobile ? "12px 18px 16px" : "16px 26px 20px", borderTop: "1px solid #ece5da", background: "#f7f4ef", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "#6b5e52", cursor: "pointer", minHeight: 44 }}>
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(event) => setDontShowAgain(event.target.checked)}
              style={{ width: 18, height: 18, accentColor: accent, cursor: "pointer", margin: 0 }}
            />
            No volver a mostrar
          </label>
          <button
            ref={primaryRef}
            type="button"
            onClick={close}
            style={{ flex: isMobile ? "1 1 100%" : "0 0 auto", minHeight: 46, padding: "0 24px", borderRadius: 12, border: "none", background: accent, color: "#fff", fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", boxShadow: `0 6px 16px ${accent}40` }}
          >
            Empezar a editar
          </button>
        </div>
      </div>
    </div>
  );
}
