"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { usePhotoUpload, UploadedPhoto } from "@/hooks/usePhotoUpload";
import { useWindowSize } from "@/hooks/useWindowSize";
import { getAssetUrl } from "@/lib/assetUrl";
import interact from "interactjs";
import { CircleHelp } from "lucide-react";
import PhotobookEditorCore from "@/components/photobook/PhotobookEditorCore";
import PageOrderPanel from "@/components/photobook/PageOrderPanel";
import EditorGuideModal, { isEditorGuideDismissed } from "@/components/photobook/EditorGuideModal";
import { reorderPages } from "@/components/photobook/pageOrder";
import PromoCodeField, { type AppliedPromo } from "@/components/promotions/PromoCodeField";
import { previewCustomPhotobookPromo, previewPhotobookPromo } from "@/lib/api/photobook";
import { percentDiscountCents } from "@/lib/utils/price";
import { fillEmptyContactFields, isValidEditorPhone, type ContactPrefill } from "./editorContact";

const API = "";
const ACCENT = "#804187";
const LOW_RES_THRESHOLD = 2000;
const MIN_HOJAS = 15;
const MIN_CARAS = MIN_HOJAS * 2; // 30 caras mínimo
const MAX_HOJAS = 60;
const MAX_CARAS = MAX_HOJAS * 2; // 120 caras máximo
const MAX_PHOTOS = 120;
export const RUSH_FEE_CENTS = 2500; // S/ 25
const MIN_NORMAL_DAYS = 4;
const MIN_RUSH_DAYS = 2;


type CoverType = "TAPA_DELGADA" | "TAPA_GRUESA";

const BASE_CENTS: Record<CoverType, number> = {
  TAPA_DELGADA: 9000,   // S/ 90 por 15 hojas
  TAPA_GRUESA:  12000,  // S/ 120 por 15 hojas
};
const EXTRA_PER_HOJA_CENTS: Record<CoverType, number> = {
  TAPA_DELGADA: 300,    // S/ 3 por hoja adicional
  TAPA_GRUESA:  400,    // S/ 4 por hoja adicional
};

export function getPriceCents(coverType: CoverType, hojas: number): number | null {
  if (hojas < MIN_HOJAS) return null;
  return BASE_CENTS[coverType] + (hojas - MIN_HOJAS) * EXTRA_PER_HOJA_CENTS[coverType];
}

function fmtPrice(cents: number): string {
  return `S/ ${(cents / 100).toFixed(0)}`;
}

function fmtPriceWithCents(cents: number): string {
  return `S/ ${(cents / 100).toFixed(2)}`;
}

function parseSolesToCents(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [soles, cents = ""] = normalized.split(".");
  const amount = Number(soles) * 100 + Number(cents.padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : null;
}

const LAYOUTS: { key: string; label: string; slots: number }[] = [
  { key: "FULL_1", label: "1 foto", slots: 1 },
  { key: "GRID_2", label: "2 fotos", slots: 2 },
  { key: "GRID_3", label: "3 fotos", slots: 3 },
  { key: "GRID_4", label: "4 fotos", slots: 4 },
];

type PageData = {
  pageNumber: number;
  layoutKey: string;
  slots: (UploadedPhoto | null)[];
  slotPositions?: Record<number, { x: number; y: number; zoom?: number }>;
};

type Product = { id: number; name: string; pricePerPageCents: number; minPages: number; currency: string; allowsCustomDimensions: boolean };

type Props = {
  temaSlug: string;
  temaNombre: string;
  themeId: number | null;
  products: Product[];
  coverUrl: string | null;
  backCoverUrl: string | null;
  customEditor?: boolean;
  isFormatChangeOpen?: boolean;
  formatUpdate?: Record<string, unknown>;
  onChangeFormat?: (draft: Record<string, unknown>) => void;
  /** Custom editor only: contact data from the customer's request, used to fill blank order-form fields. */
  customerContact?: ContactPrefill;
  /** Custom editor only: an admin replaces pages of a finalized book; saving rebuilds the print PDF instead of opening payment. */
  revisionMode?: boolean;
};

const STEPS = [
  { number: 1, label: "Subir Fotos" },
  { number: 2, label: "Editor" },
  { number: 3, label: "Preview" },
  { number: 4, label: "Datos" },
  { number: 5, label: "Revisar" },
  { number: 6, label: "Pagar" },
];

const CUSTOM_STEPS = [...STEPS.slice(0, 5), { number: 6, label: "Finalizar" }];

/* ── localStorage helpers ── */
function saveDraft(key: string, data: object) {
  try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* quota */ }
}
function loadDraft(key: string) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function clearDraft(key: string) {
  try { localStorage.removeItem(key); } catch { /* */ }
}

export default function PhotobookEditorClient({ temaSlug, temaNombre, themeId, products, coverUrl, backCoverUrl, customEditor = false, isFormatChangeOpen = false, formatUpdate, onChangeFormat, customerContact, revisionMode = false }: Props) {
  const steps = customEditor ? CUSTOM_STEPS : STEPS;
  const isRevision = customEditor && revisionMode;
  const contactPrefill = customEditor ? customerContact : undefined;
  const draftKey = `photobook_draft_${temaSlug}`;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // #14 Server-side draft token — lets the customer recover their work from the
  // same URL even if localStorage gets cleared, not just within the same tab.
  const [draftToken, setDraftToken] = useState<string | null>(null);
  const { isMobile: isMobileHook } = useWindowSize();
  const [isNarrow, setIsNarrow] = useState(false);
  useEffect(() => {
    const check = () => setIsNarrow(window.innerWidth < 1024);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  const isMobile = isMobileHook || isNarrow;

  const [step, setStep] = useState(1);
  // La barra de navegación es fixed, así que el contenido de cada paso scrollea
  // con la página normal — sin esto, cambiar de paso deja el scroll donde
  // estaba en el paso anterior en vez de arrancar arriba.
  useEffect(() => { window.scrollTo(0, 0); }, [step]);
  const [mobilePageIdx, setMobilePageIdx] = useState(0);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const { photos, pendingDuplicates, uploading, progress, uploadFiles, removePhoto, resolveDuplicate, restorePhotos } = usePhotoUpload("uploads/photobooks");

  const [pages, setPages] = useState<PageData[]>([]);
  const [selectedProduct, setSelectedProduct] = useState(products[0]?.id ?? 0);

  const [coverType, setCoverType] = useState<CoverType>("TAPA_DELGADA");
  const [wantsRush, setWantsRush] = useState(false);
  const [customCoverSurchargeInput, setCustomCoverSurchargeInput] = useState("");
  const [promo, setPromo] = useState<AppliedPromo | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState(() => fillEmptyContactFields({ name: "", email: "", phone: "", deliveryAddress: "", deliveryDistrict: "", deliveryCity: "", deliveryRegion: "", deliveryDepartment: "" }, contactPrefill));
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [revisionSaved, setRevisionSaved] = useState(false);
  const [formatConfigured, setFormatConfigured] = useState(false);
  // #15 Pago embebido (paso 6) — la orden solo se crea recién al subir el
  // comprobante, no antes. paymentToken se guarda una vez creada para que un
  // reintento de subida no vuelva a confirmar (evita duplicar la orden).
  const [paymentToken, setPaymentToken] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreview, setPendingPreview] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // #2 Filter toggle
  const [showOnlyAvailable, setShowOnlyAvailable] = useState(false);

  // #6 Duplicate alert
  const [dupAlert, setDupAlert] = useState<string | null>(null);
  const dupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // #12 Zoom modal
  const [zoomPageIdx, setZoomPageIdx] = useState<number | null>(null);

  // "Ordenar páginas" panel
  const [pageOrderOpen, setPageOrderOpen] = useState(false);

  // Editor guide: opens by itself once per visit as soon as the editor is
  // entered — on whatever step a saved draft resumes — except the payment
  // step, unless the visitor asked not to see it again. It waits for the
  // draft so a draft resuming on the payment step never flashes it. In a
  // revision the last step saves the revision instead of paying, so the
  // guide stays available there too.
  const [guideOpen, setGuideOpen] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  const guideAutoShownRef = useRef(false);
  const guideAvailable = isRevision || step < steps.length;
  useEffect(() => {
    if (!editorReady || guideAutoShownRef.current) return;
    guideAutoShownRef.current = true;
    if (guideAvailable && !isEditorGuideDismissed()) setGuideOpen(true);
  }, [editorReady, guideAvailable]);

  // Auto-distribute modal
  const [autoDistributeOpen, setAutoDistributeOpen] = useState(false);

  // Incomplete pages warning (step 2 → 3)
  const [incompleteWarningOpen, setIncompleteWarningOpen] = useState(false);

  // Delete page confirmation modal
  const [deletePageIdx, setDeletePageIdx] = useState<number | null>(null);

  // #13 Draft restored flag
  const [hasDraft, setHasDraft] = useState(false);

  // #3 Drag-over sidebar
  const [sidebarDragOver, setSidebarDragOver] = useState(false);

  const product = products.find((p) => p.id === selectedProduct);
  const minPages = MIN_CARAS; // 30 caras = 15 hojas mínimo
  const requiredFilledPages = customEditor ? pages.length : minPages;
  const totalPages = pages.length;
  const hojas = Math.ceil(totalPages / 2);
  const customFormatValid = formatConfigured && (coverType === "TAPA_DELGADA" ? [15, 20, 25, 35] : [15, 20, 25, 35, 50]).includes(totalPages / 2);
  const customCoverSurchargeCents = customEditor ? parseSolesToCents(customCoverSurchargeInput) : null;
  const totalCents = (getPriceCents(coverType, hojas) ?? 0) + (wantsRush ? RUSH_FEE_CENTS : 0) + (customCoverSurchargeCents ?? 0);
  // The code discounts the product price only: never the rush fee or the
  // custom-cover surcharge. The server recomputes it before payment.
  const promoDiscountCents = promo ? percentDiscountCents(getPriceCents(coverType, hojas) ?? 0, promo.percent) : 0;
  const payableCents = totalCents - promoDiscountCents;

  async function previewPromo(code: string): Promise<AppliedPromo> {
    const result = customEditor
      ? await previewCustomPhotobookPromo({ code, coverType, pageCount: pages.length, wantsRush, customCoverSurchargeCents: customCoverSurchargeCents ?? 0 })
      : await previewPhotobookPromo({ code, photobookThemeId: themeId ?? 0, coverType, pageCount: pages.length, wantsRush });
    return { code: result.code, percent: result.percent };
  }

  // Derive placed photo IDs
  const placedPhotoIds = useMemo(() => {
    const ids = new Set<number>();
    for (const page of pages) {
      for (const slot of page.slots) {
        if (slot) ids.add(slot.id);
      }
    }
    return ids;
  }, [pages]);

  // #2 Filtered photos for sidebar
  const visiblePhotos = useMemo(() => {
    if (!showOnlyAvailable) return photos;
    return photos.filter((p) => !placedPhotoIds.has(p.id));
  }, [photos, placedPhotoIds, showOnlyAvailable]);

  // Refs for latest state
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const didInitRef = useRef(false);
  const appliedFormatUpdateRef = useRef<Record<string, unknown> | null>(null);

  // #14 Apply a draft blob (same shape whether it came from localStorage or the server)
  function applyDraftState(draft: Record<string, unknown>) {
    if (draft.pages) setPages(draft.pages as PageData[]);
    if (Array.isArray(draft.photos) && draft.photos.length > 0) restorePhotos(draft.photos as UploadedPhoto[]);
    if (draft.step) setStep(draft.step as number);
    if (draft.form) setForm(fillEmptyContactFields(draft.form as typeof form, contactPrefill));
    if (draft.coverType) setCoverType(draft.coverType as CoverType);
    if (draft.selectedProduct) setSelectedProduct(draft.selectedProduct as number);
    if (draft.wantsRush !== undefined) setWantsRush(draft.wantsRush as boolean);
    const surcharge = draft.customCoverSurchargeCents;
    setCustomCoverSurchargeInput(typeof surcharge === "number" && Number.isSafeInteger(surcharge) && surcharge >= 0 ? (surcharge / 100).toFixed(2) : "");
    if (draft.formatConfigured === true) setFormatConfigured(true);
  }

  useEffect(() => {
    if (!formatUpdate || appliedFormatUpdateRef.current === formatUpdate) return;
    appliedFormatUpdateRef.current = formatUpdate;
    applyDraftState(formatUpdate);
  }, [formatUpdate]);

  function buildDraftData() {
    return {
      pages: pages.map((p) => ({
        ...p,
        slots: p.slots.map((s) => s ? { id: s.id, contentHash: s.contentHash, preview: s.url || s.preview, url: s.url, thumbnailUrl: s.thumbnailUrl, width: s.width, height: s.height, originalFilename: s.originalFilename, storageKey: s.storageKey } : null),
      })),
      photos: photos.map((p) => ({
        id: p.id, storageKey: p.storageKey, contentHash: p.contentHash, url: p.url, thumbnailUrl: p.thumbnailUrl,
        width: p.width, height: p.height, originalFilename: p.originalFilename, preview: p.url,
      })),
      step, form, coverType, sheetCount: customEditor ? hojas : undefined, wantsRush, selectedProduct,
      customCoverSurchargeCents: customEditor ? customCoverSurchargeCents : undefined,
      editorMode: customEditor ? "CUSTOM_FULL_EDITOR" : "CATALOG_EDITOR",
      formatConfigured: customEditor && formatConfigured ? true : undefined,
    };
  }

  // #13/#14 Load draft on mount + apply initial cover/hojas from detail page
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;

    if (customEditor) {
      fetch(`${API}/api/photobook/custom-editor/draft`)
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          const state = res?.state as Record<string, unknown> | undefined;
          if (state?.editorMode === "CUSTOM_FULL_EDITOR") applyDraftState(state);
        })
        .catch(() => { /* The authenticated editor stays usable before its first save. */ })
        .finally(() => setEditorReady(true));
      return;
    }

    // An explicit ?draft=token in the URL means the customer is resuming a
    // specific project (e.g. reopened the tab from history) — takes priority
    // over anything else, including localStorage.
    const urlDraftToken = searchParams.get("draft");
    if (urlDraftToken) {
      setDraftToken(urlDraftToken);
      fetch(`${API}/api/photobook/drafts/${urlDraftToken}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          // Si este token ya fue confirmado (ej. volviste con el botón atrás
          // desde la pantalla de pago), no hay nada que restaurar acá — el
          // diseño ya quedó fijo. Lo mandamos de nuevo a pagar en vez de
          // mostrarle un editor vacío.
          if (res?.paymentUrl) { window.location.href = res.paymentUrl as string; return; }
          if (res?.state) applyDraftState(res.state as Record<string, unknown>);
        })
        .catch(() => { /* si falla, el cliente sigue con el editor vacío, sin romper nada */ })
        .finally(() => setEditorReady(true));
      return;
    }

    setEditorReady(true);

    // If the user just came from the detail page with an explicit selection,
    // that ALWAYS takes priority over any existing draft.
    try {
      const initialCover = localStorage.getItem(`photobook_initial_cover_${temaSlug}`);
      const initialHojasRaw = localStorage.getItem(`photobook_initial_hojas_${temaSlug}`);

      if (initialHojasRaw !== null) {
        const initialHojas = parseInt(initialHojasRaw, 10);
        if (initialCover === "TAPA_DELGADA" || initialCover === "TAPA_GRUESA") {
          setCoverType(initialCover);
        }
        if (initialHojas >= MIN_HOJAS) {
          const caras = initialHojas * 2;
          setPages(Array.from({ length: caras }, (_, i) => ({
            pageNumber: i + 1,
            layoutKey: "FULL_1",
            slots: [null],
          })));
        }
        localStorage.removeItem(`photobook_initial_cover_${temaSlug}`);
        localStorage.removeItem(`photobook_initial_hojas_${temaSlug}`);
        return;
      }
    } catch { /* */ }

    // No incoming selection — check for a saved draft
    // Only show restore banner if the draft has real content (photos or placed pages)
    const draft = loadDraft(draftKey);
    if (draft && (draft.photos?.length > 0 || draft.pages?.some((p: PageData) => p.slots.some(Boolean)))) {
      setHasDraft(true);
    }
  }, [customEditor, draftKey, temaSlug, searchParams]);

  function restoreDraft() {
    const draft = loadDraft(draftKey);
    if (!draft) return;
    applyDraftState(draft);
    setHasDraft(false);
  }

  function discardDraft() {
    clearDraft(draftKey);
    setHasDraft(false);
  }

  // #13/#14 Auto-save draft on changes — localStorage (instant, same-tab) + server (durable, URL-based)
  useEffect(() => {
    if (isFormatChangeOpen) return;
    if (pages.length === 0 && step <= 1) return;
    // Don't save a draft of all-empty pages at step 1 (pre-created but no work done yet)
    const hasAnyPlaced = pages.some((p) => p.slots.some(Boolean));
    if (!hasAnyPlaced && photos.length === 0 && step <= 1) return;
    const timer = setTimeout(() => {
          const draftData = buildDraftData();
          if (!customEditor) saveDraft(draftKey, draftData);

      // Server sync — best-effort, never blocks the UI. Skip once the order is
      // already confirmed (nothing left to protect).
      if (submitted) return;
      if (customEditor) {
        fetch(`${API}/api/photobook/custom-editor/draft`, {
          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ state: draftData }),
        }).catch(() => { /* Retry with the next edit. */ });
        return;
      }
      if (!themeId) return;
      if (draftToken) {
        fetch(`${API}/api/photobook/drafts/${draftToken}`, {
          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ state: draftData }),
        }).catch(() => { /* se reintenta solo en el próximo tick */ });
      } else {
        fetch(`${API}/api/photobook/drafts`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ photobookProductId: selectedProduct, photobookThemeId: themeId, state: draftData }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((res) => {
            if (!res?.draftToken) return;
            setDraftToken(res.draftToken);
            const params = new URLSearchParams(searchParams.toString());
            params.set("draft", res.draftToken);
            router.replace(`${pathname}?${params.toString()}`, { scroll: false });
          })
          .catch(() => { /* se reintenta solo en el próximo tick */ });
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [pages, photos, step, form, selectedProduct, draftKey, draftToken, themeId, submitted, pathname, router, searchParams, customEditor, customCoverSurchargeInput, formatConfigured, isFormatChangeOpen]);

  // Auto-distribute
  function buildPhotoPool(): UploadedPhoto[] {
    const map = new Map<number, UploadedPhoto>();
    for (const p of photos) map.set(p.id, p);
    for (const page of pages) {
      for (const slot of page.slots) {
        if (slot && !map.has(slot.id)) map.set(slot.id, slot as UploadedPhoto);
      }
    }
    return [...map.values()];
  }

  function openAutoDistribute() {
    if (buildPhotoPool().length === 0) return;
    setAutoDistributeOpen(true);
  }

  function runAutoDistribute(slotsPerPage: number) {
    const allPhotos = buildPhotoPool();
    if (allPhotos.length === 0) return;
    const layout = LAYOUTS.find((l) => l.slots === slotsPerPage)!;
    const newPages: PageData[] = [];
    let photoIdx = 0;
    let pageNum = 1;
    while (photoIdx < allPhotos.length) {
      const slots: (UploadedPhoto | null)[] = [];
      for (let i = 0; i < slotsPerPage; i++) {
        slots.push(allPhotos[photoIdx] ?? null);
        photoIdx++;
      }
      newPages.push({ pageNumber: pageNum, layoutKey: layout.key, slots });
      pageNum++;
    }
    const targetCount = customEditor ? pages.length : minPages;
    while (newPages.length < targetCount) {
      newPages.push({ pageNumber: newPages.length + 1, layoutKey: "FULL_1", slots: [null] });
    }
    if (newPages.length > targetCount || newPages.length > MAX_CARAS) newPages.splice(Math.min(targetCount, MAX_CARAS));
    setPages(newPages);
    setAutoDistributeOpen(false);
  }

  function addPage() {
    if (customEditor || pages.length >= MAX_CARAS) return;
    setPages((prev) => [...prev, { pageNumber: prev.length + 1, layoutKey: "FULL_1", slots: [null] }]);
  }

  function changeLayout(pageIdx: number, layoutKey: string) {
    const layout = LAYOUTS.find((l) => l.key === layoutKey)!;
    setPages((prev) => {
      const copy = [...prev];
      const oldSlots = copy[pageIdx].slots;
      const newSlots: (UploadedPhoto | null)[] = [];
      for (let i = 0; i < layout.slots; i++) {
        newSlots.push(oldSlots[i] ?? null);
      }
      copy[pageIdx] = { ...copy[pageIdx], layoutKey, slots: newSlots };
      return copy;
    });
  }

  // #6 Check duplicate and show alert
  function showDupAlertIfNeeded(photo: UploadedPhoto) {
    if (placedPhotoIds.has(photo.id)) {
      if (dupTimerRef.current) clearTimeout(dupTimerRef.current);
      setDupAlert(`"${photo.originalFilename}" ya está en otra página`);
      dupTimerRef.current = setTimeout(() => setDupAlert(null), 3000);
    }
  }

  function assignPhoto(pageIdx: number, slotIdx: number, photo: UploadedPhoto) {
    showDupAlertIfNeeded(photo);
    setPages((prev) => {
      const copy = [...prev];
      copy[pageIdx] = {
        ...copy[pageIdx],
        slots: copy[pageIdx].slots.map((s, i) => i === slotIdx ? photo : s),
      };
      return copy;
    });
  }

  const assignPhotoById = useCallback((pageIdx: number, slotIdx: number, photoId: number) => {
    const photo = photosRef.current.find((p) => p.id === photoId);
    if (photo) assignPhoto(pageIdx, slotIdx, photo);
  }, []);

  // Clamp mobilePageIdx when pages are deleted
  useEffect(() => {
    if (pages.length > 0 && mobilePageIdx >= pages.length) {
      setMobilePageIdx(pages.length - 1);
    }
  }, [pages.length, mobilePageIdx]);

  // Mobile: tap on a slot selects it (or deselects if same)
  function handleMobileSlotTap(pageIdx: number, slotIdx: number) {
    const id = `${pageIdx}-${slotIdx}`;
    setSelectedSlotId((prev) => (prev === id ? null : id));
  }

  // Mobile: tap a photo from the strip
  function handleMobilePhotoTap(photo: UploadedPhoto) {
    if (selectedSlotId) {
      const [pageIdx, slotIdx] = selectedSlotId.split("-").map(Number);
      assignPhoto(pageIdx, slotIdx, photo);
      setSelectedSlotId(null);
      return;
    }
    // No slot selected → assign to first empty slot of current page
    const page = pagesRef.current[mobilePageIdx];
    if (!page) return;
    const emptyIdx = page.slots.findIndex((s) => s === null);
    if (emptyIdx !== -1) {
      assignPhoto(mobilePageIdx, emptyIdx, photo);
    }
  }

  const handleRemoveFromPage = useCallback((pageIdx: number, slotIdx: number) => {
    setPages((prev) => {
      const copy = [...prev];
      copy[pageIdx] = {
        ...copy[pageIdx],
        slots: copy[pageIdx].slots.map((s, i) => i === slotIdx ? null : s),
      };
      return copy;
    });
  }, []);

  const updateSlotPosition = useCallback((pageIdx: number, slotIdx: number, x: number, y: number, zoom: number) => {
    setPages((prev) => {
      const copy = [...prev];
      copy[pageIdx] = {
        ...copy[pageIdx],
        slotPositions: { ...copy[pageIdx].slotPositions, [slotIdx]: { x, y, zoom } },
      };
      return copy;
    });
  }, []);

  // Swap two slots — same page or across different pages. Crop/zoom travels with the photo.
  const handleSwapSlots = useCallback((fromPageIdx: number, fromSlot: number, toPageIdx: number, toSlot: number) => {
    if (fromPageIdx === toPageIdx && fromSlot === toSlot) return;
    setPages((prev) => {
      const copy = [...prev];
      const fromPageOrig = copy[fromPageIdx];
      const toPageOrig = copy[toPageIdx];
      const fromPhoto = fromPageOrig.slots[fromSlot];
      const toPhoto = toPageOrig.slots[toSlot];
      const fromPos = fromPageOrig.slotPositions?.[fromSlot];
      const toPos = toPageOrig.slotPositions?.[toSlot];

      const newFromPage = { ...fromPageOrig, slots: [...fromPageOrig.slots], slotPositions: { ...fromPageOrig.slotPositions } };
      newFromPage.slots[fromSlot] = toPhoto;
      if (toPos !== undefined) newFromPage.slotPositions[fromSlot] = toPos;
      else delete newFromPage.slotPositions[fromSlot];

      if (fromPageIdx === toPageIdx) {
        newFromPage.slots[toSlot] = fromPhoto;
        if (fromPos !== undefined) newFromPage.slotPositions[toSlot] = fromPos;
        else delete newFromPage.slotPositions[toSlot];
        copy[fromPageIdx] = newFromPage;
      } else {
        const newToPage = { ...toPageOrig, slots: [...toPageOrig.slots], slotPositions: { ...toPageOrig.slotPositions } };
        newToPage.slots[toSlot] = fromPhoto;
        if (fromPos !== undefined) newToPage.slotPositions[toSlot] = fromPos;
        else delete newToPage.slotPositions[toSlot];
        copy[fromPageIdx] = newFromPage;
        copy[toPageIdx] = newToPage;
      }
      return copy;
    });
  }, []);

  function handleDeletePhoto(uid: number) {
    const photo = photos.find((p) => p.uid === uid);
    if (photo) {
      setPages((prev) =>
        prev.map((page) => ({
          ...page,
          slots: page.slots.map((s) => (s && s.id === photo.id ? null : s)),
        }))
      );
    }
    removePhoto(uid);
  }

  // #7 Delete page
  function handleDeletePage(pageIdx: number) {
    if (customEditor) return;
    const page = pages[pageIdx];
    const hasPhotos = page?.slots.some(Boolean);
    if (hasPhotos) { setDeletePageIdx(pageIdx); return; }
    setPages((prev) => {
      const copy = prev.filter((_, i) => i !== pageIdx);
      return copy.map((p, i) => ({ ...p, pageNumber: i + 1 }));
    });
  }

  // #8 Duplicate page (only the layout, not the photos already placed)
  function handleDuplicatePage(pageIdx: number) {
    if (customEditor) return;
    setPages((prev) => {
      const page = prev[pageIdx];
      const newPage: PageData = {
        ...page,
        pageNumber: prev.length + 1,
        slots: page.slots.map(() => null),
        slotPositions: undefined,
      };
      const copy = [...prev];
      copy.splice(pageIdx + 1, 0, newPage);
      return copy.map((p, i) => ({ ...p, pageNumber: i + 1 }));
    });
  }

  // #9 Reorder pages: applies the full order chosen in the "Ordenar páginas"
  // panel (original indices by new position). Pages are renumbered 1..n and
  // their slots and framing travel with them.
  const applyPageOrder = useCallback((order: number[]) => {
    setPages((prev) => reorderPages(prev, order));
    // A mobile slot selection points at a page index that may now hold another page.
    setSelectedSlotId(null);
  }, []);

  const openPageOrder = useCallback(() => setPageOrderOpen(true), []);

  // interact.js drag
  useEffect(() => {
    if (step !== 2) return;
    const timer = setTimeout(() => {
      interact(".draggable-photo").draggable({
        inertia: true,
        autoScroll: true,
        listeners: {
          start(event) {
            const t = event.target as HTMLElement;
            t.style.zIndex = "9999";
            t.style.opacity = "0.75";
            t.style.boxShadow = "0 8px 24px rgba(0,0,0,0.3)";
          },
          move(event) {
            const t = event.target as HTMLElement;
            const x = (parseFloat(t.getAttribute("data-x") || "0")) + event.dx;
            const y = (parseFloat(t.getAttribute("data-y") || "0")) + event.dy;
            t.style.translate = `${x}px ${y}px`;
            t.setAttribute("data-x", String(x));
            t.setAttribute("data-y", String(y));
          },
          end(event) {
            const t = event.target as HTMLElement;
            t.style.zIndex = "";
            t.style.opacity = "";
            t.style.boxShadow = "";
            t.style.translate = "";
            t.setAttribute("data-x", "0");
            t.setAttribute("data-y", "0");
          },
        },
      });
    }, 150);
    return () => clearTimeout(timer);
  }, [step]);

  // #15 Paso 6 — subir la captura de pago
  function handleFileSelected(file: File) {
    const url = URL.createObjectURL(file);
    setPendingFile(file);
    setPendingPreview(url);
    setUploadError(null);
  }

  function handleCancelPending() {
    if (pendingPreview) URL.revokeObjectURL(pendingPreview);
    setPendingFile(null);
    setPendingPreview(null);
    setUploadError(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  // La orden solo se crea en este momento — recién cuando hay un comprobante
  // real para subir, no antes. Si ya se creó en un intento anterior (subida
  // fallida), paymentToken evita volver a confirmar y duplicar la orden.
  async function handleUploadPayment() {
    if (!pendingFile || !themeId || !product) return;
    setSubmitting(true);
    setUploadError(null);
    try {
      let token = paymentToken;
      if (!token) {
        const body = {
          photobookProductId: product.id,
          photobookThemeId: themeId,
          ...(draftToken ? { draftToken } : {}),
          coverType,
          customerEmail: form.email,
          customerFullName: form.name,
          customerPhone: form.phone,
          deliveryAddress: form.deliveryAddress,
          ...(form.deliveryDistrict ? { deliveryDistrict: form.deliveryDistrict } : {}),
          ...(form.deliveryCity ? { deliveryCity: form.deliveryCity } : {}),
          ...(form.deliveryRegion ? { deliveryRegion: form.deliveryRegion } : {}),
          ...(form.deliveryDepartment ? { deliveryDepartment: form.deliveryDepartment } : {}),
          wantsRush,
          rushFeeCents: wantsRush ? RUSH_FEE_CENTS : 0,
          pricePerPageCents: product.pricePerPageCents,
          ...(promo ? { promoCode: promo.code } : {}),
          pages: pages.map((p) => ({
            pageNumber: p.pageNumber,
            layoutKey: p.layoutKey,
            slots: p.slots
              .map((s, i) => (s ? { assetId: s.id, slotIndex: i, cropData: p.slotPositions?.[i] ?? null } : null))
              .filter((s): s is { assetId: number; slotIndex: number; cropData: { x: number; y: number; zoom?: number } | null } => s !== null),
          })),
          assetIds: photos.map((p) => p.id),
        };
        const res = await fetch(`${API}/api/photobook/projects`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error((err as { message?: string }).message ?? "Error"); }
        const result = await res.json().catch(() => null);
        token = (result?.order?.paymentLink?.token as string | undefined) ?? null;
        if (!token) throw new Error("No se pudo generar el pago. Intentá de nuevo.");
        setPaymentToken(token);
        clearDraft(draftKey); // #13
      }

      const formData = new FormData();
      formData.append("file", pendingFile);
      const voucherRes = await fetch(`${API}/api/payment/${token}/voucher`, { method: "POST", body: formData });
      if (!voucherRes.ok) { const err = await voucherRes.json().catch(() => ({})); throw new Error((err as { message?: string }).message ?? "Error al subir el comprobante"); }

      if (pendingPreview) URL.revokeObjectURL(pendingPreview);
      setSubmitted(true);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Error al enviar el comprobante");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFinalizeCustomPhotobook() {
    if (customEditor && !customFormatValid) {
      setUploadError("El formato de tu photobook no es válido. Elige una cantidad de hojas permitida antes de finalizar.");
      onChangeFormat?.(buildDraftData());
      return;
    }
    if (customEditor && customCoverSurchargeCents == null) {
      setStep(4);
      setFormErrors((current) => ({ ...current, customCoverSurchargeCents: "Ingresa un importe válido (hasta dos decimales) para ambas tapas." }));
      return;
    }
    setSubmitting(true);
    setUploadError(null);
    try {
      const response = await fetch(`${API}/api/photobook/custom-editor/finalize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: { ...buildDraftData(), step: 6 }, ...(promo && !isRevision ? { promoCode: promo.code } : {}) }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error((error as { message?: string }).message ?? "No se pudo finalizar tu photobook");
      }
      const result = await response.json() as { revision?: boolean; order?: { paymentLink?: { url?: string } } };
      // An admin revision only replaces the pages and queues the print PDF; there is no order to pay.
      if (result.revision === true) {
        setRevisionSaved(true);
        setSubmitted(true);
        return;
      }
      if (customEditor) {
        const paymentUrl = result.order?.paymentLink?.url;
        if (!paymentUrl) throw new Error("No pudimos preparar el pago de tu photobook");
        window.location.assign(paymentUrl);
        return;
      }
      clearDraft(draftKey);
      setSubmitted(true);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "No se pudo finalizar tu photobook");
    } finally {
      setSubmitting(false);
    }
  }

  // #3 Sidebar drag-over handlers for OS file drop
  function handleSidebarDragOver(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.types.includes("Files")) setSidebarDragOver(true);
  }
  function handleSidebarDragLeave(e: React.DragEvent) {
    e.preventDefault();
    setSidebarDragOver(false);
  }
  function handleSidebarDrop(e: React.DragEvent) {
    e.preventDefault();
    setSidebarDragOver(false);
    const files = e.dataTransfer.files;
    if (files.length) handleUploadFiles(Array.from(files));
  }

  const photoLimitReached = photos.length >= MAX_PHOTOS;

  function handleUploadFiles(files: File[]) {
    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) return;
    uploadFiles(files.slice(0, remaining));
  }

  return (
    <div style={{ minHeight: "100vh", background: step === 3 ? "#f5f0e8" : "#f8f8fa" }}>
      {isRevision && (
        <div role="note" style={{ background: "#17242d", color: "#fff", padding: isMobile ? "10px 16px" : "10px 48px", fontSize: "13px", lineHeight: 1.5, textAlign: "center" }}>
          <strong>Modo revisión PixelArt</strong> — Los cambios reemplazan las páginas de este photobook y regeneran el PDF de imprenta. El cliente no recibe ninguna notificación.
        </div>
      )}

      {/* #13 Draft restoration banner */}
      {hasDraft && step === 1 && (
        <div style={{ background: "#fef3c7", borderBottom: "1px solid #fde68a", padding: "10px 48px", display: "flex", justifyContent: "center", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 13, color: "#92400e" }}>Tienes un borrador guardado.</span>
          <button onClick={restoreDraft} style={{ padding: "5px 14px", borderRadius: 6, border: "none", background: ACCENT, color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Restaurar</button>
          <button onClick={discardDraft} style={{ padding: "5px 14px", borderRadius: 6, border: "1px solid #d1d5db", background: "#fff", color: "#666", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Descartar</button>
        </div>
      )}

      {/* Header */}
      <div style={{ background: "#fff", borderBottom: "1px solid #eee", padding: isMobile ? "10px 16px" : "14px 48px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: "11px", fontWeight: 600, color: ACCENT, textTransform: "uppercase", letterSpacing: "1px" }}>PHOTOBOOK</div>
          <div style={{ fontSize: isMobile ? "13px" : "16px", fontWeight: 700, color: "#111", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{temaNombre}</div>
        </div>
        {/* Steps — show icons only on mobile */}
        <div style={{ display: "flex", gap: isMobile ? "6px" : "4px" }}>
          {steps.map((s) => (
            <button key={s.number} onClick={() => {
                if (customEditor && !customFormatValid && s.number > step) {
                  setUploadError("El formato de tu photobook no es válido. Elige una cantidad de hojas permitida para continuar.");
                  onChangeFormat?.(buildDraftData());
                  return;
                }
                if (s.number <= step) setStep(s.number);
              }} style={{ display: "flex", alignItems: "center", gap: "4px", padding: isMobile ? "4px 6px" : "6px 10px", borderRadius: "8px", border: step === s.number ? `2px solid ${ACCENT}` : "1px solid #e5e7eb", background: step === s.number ? `${ACCENT}10` : step > s.number ? "#f0fdf4" : "#fff", cursor: s.number <= step ? "pointer" : "default", fontFamily: "inherit" }}>
              <span style={{ width: "20px", height: "20px", borderRadius: "50%", background: step === s.number ? ACCENT : step > s.number ? "#22c55e" : "#d0d0d0", color: "#fff", fontSize: "11px", fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{step > s.number ? "✓" : s.number}</span>
              {!isMobile && <span style={{ fontSize: "11px", fontWeight: 600, color: step === s.number ? ACCENT : "#999" }}>{s.label}</span>}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexShrink: 0 }}>
            {guideAvailable && (
              <button
                type="button"
                onClick={() => setGuideOpen(true)}
                aria-label={isMobile ? "Ver guía" : undefined}
                style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, minWidth: isMobile ? 40 : undefined, height: isMobile ? 40 : 32, padding: isMobile ? 0 : "0 12px", borderRadius: 999, border: `1px solid ${ACCENT}40`, background: `${ACCENT}0d`, color: ACCENT, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}
              >
                <CircleHelp size={isMobile ? 20 : 15} aria-hidden="true" />
                {!isMobile && "Ver guía"}
              </button>
            )}
            {!(isMobile && guideAvailable) && <div style={{ fontSize: "12px", color: "#999" }}>Paso {step}/{steps.length}</div>}
          </div>
      </div>

      <div style={{ maxWidth: step === 2 ? "none" : "1000px", margin: "0 auto", padding: step === 2 ? (isMobile ? "0 0 90px" : "32px 16px 120px") : (isMobile ? "16px 16px 120px" : "32px 48px 120px") }}>
        <PhotobookEditorCore
          {...{ customEditor, ACCENT, hasDraft, restoreDraft, discardDraft, isMobile, step, setStep, pages, coverType, hojas,
              MIN_HOJAS, MIN_CARAS, MAX_PHOTOS, photoLimitReached, handleUploadFiles, pendingDuplicates,
              resolveDuplicate, uploading, progress, photos, removePhoto: handleDeletePhoto, handleSidebarDragOver,
              handleSidebarDragLeave, handleSidebarDrop, sidebarDragOver, showOnlyAvailable,
              setShowOnlyAvailable, visiblePhotos, placedPhotoIds, totalPages, totalCents,
                  fmtPrice: customEditor ? fmtPriceWithCents : fmtPrice,
              openAutoDistribute, addPage, dupAlert, LAYOUTS, changeLayout, assignPhotoById,
              handleRemoveFromPage, handleDeletePage, handleDuplicatePage, openPageOrder,
              setZoomPageIdx, handleSwapSlots, updateSlotPosition, coverUrl, backCoverUrl, mobilePageIdx,
              setMobilePageIdx, selectedSlotId, handleMobileSlotTap, LOW_RES_THRESHOLD, handleMobilePhotoTap,
              temaNombre }}
        />

        {step === 4 && (
          <div style={{ maxWidth: "600px", margin: "0 auto" }}>
            <div style={{ marginBottom: "28px" }}>
              <h2 style={{ margin: "0 0 6px", fontSize: isMobile ? "22px" : "26px", fontWeight: 900, color: "#111" }}>Completa tu pedido</h2>
              <p style={{ margin: 0, fontSize: "14px", color: "#888" }}>Tus datos de contacto y preferencias de entrega.</p>
            </div>

            {/* Sección 1: Contacto */}
            <div style={{ background: "#fff", borderRadius: "16px", border: "1px solid #eee", padding: isMobile ? "18px 16px" : "24px", marginBottom: "16px" }}>
              <div style={{ fontSize: "11px", fontWeight: 700, color: ACCENT, textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: "16px" }}>Datos de contacto</div>
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                {[
                  { label: "Nombre completo", key: "name", type: "text", inputMode: undefined as React.HTMLAttributes<HTMLInputElement>["inputMode"], maxLength: undefined as number | undefined, placeholder: undefined as string | undefined },
                  { label: "Email", key: "email", type: "email", inputMode: "email" as React.HTMLAttributes<HTMLInputElement>["inputMode"], maxLength: undefined, placeholder: undefined },
                  { label: "Teléfono", key: "phone", type: "tel", inputMode: "tel" as React.HTMLAttributes<HTMLInputElement>["inputMode"], maxLength: 12, placeholder: "+51912345678" },
                ].map((f) => (
                  <div key={f.key}>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#6b7280", marginBottom: "5px" }}>
                      {f.label} <span style={{ color: "#ef4444" }}>*</span>
                    </label>
                    <input
                      type={f.type}
                      inputMode={f.inputMode}
                      placeholder={f.placeholder}
                      value={form[f.key as keyof typeof form] as string}
                      onChange={(e) => {
                        let val = e.target.value;
                        if (f.key === "phone") val = val.replace(/[^\d+]/g, "").replace(/(?!^\+)\+/g, "").slice(0, 12);
                        setForm((p) => ({ ...p, [f.key]: val }));
                        setFormErrors((p) => { const n = { ...p }; delete n[f.key]; return n; });
                      }}
                      maxLength={f.maxLength}
                      style={{ width: "100%", padding: "10px 12px", borderRadius: "10px", border: formErrors[f.key] ? "1.5px solid #ef4444" : "1px solid #e5e7eb", fontSize: "14px", fontFamily: "inherit", boxSizing: "border-box", outline: "none" }}
                    />
                    {formErrors[f.key] && <div style={{ marginTop: "4px", fontSize: "12px", color: "#ef4444", fontWeight: 500 }}>{formErrors[f.key]}</div>}
                  </div>
                ))}
              </div>
            </div>

            {/* Sección 2: Entrega */}
            <div style={{ background: "#fff", borderRadius: "16px", border: "1px solid #eee", padding: isMobile ? "18px 16px" : "24px", marginBottom: "16px" }}>
              <div style={{ fontSize: "11px", fontWeight: 700, color: ACCENT, textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: "16px" }}>Entrega</div>
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#6b7280", marginBottom: "5px" }}>
                    Dirección de entrega <span style={{ color: "#ef4444" }}>*</span>
                  </label>
                  <input
                    type="text" value={form.deliveryAddress} required aria-invalid={Boolean(formErrors.deliveryAddress)}
                    onChange={(e) => { setForm((p) => ({ ...p, deliveryAddress: e.target.value })); setFormErrors((p) => { const n = { ...p }; delete n.deliveryAddress; return n; }); }}
                    style={{ width: "100%", padding: "10px 12px", borderRadius: "10px", border: formErrors.deliveryAddress ? "1.5px solid #ef4444" : "1px solid #e5e7eb", fontSize: "14px", fontFamily: "inherit", boxSizing: "border-box" }}
                  />
                  {formErrors.deliveryAddress && <div style={{ marginTop: "4px", fontSize: "12px", color: "#ef4444", fontWeight: 500 }}>{formErrors.deliveryAddress}</div>}
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#6b7280", marginBottom: "5px" }}>Distrito <span style={{ color: "#ef4444" }}>*</span></label>
                  <input
                    type="text" value={form.deliveryDistrict} required aria-invalid={Boolean(formErrors.deliveryDistrict)}
                    onChange={(e) => { setForm((p) => ({ ...p, deliveryDistrict: e.target.value })); setFormErrors((p) => { const n = { ...p }; delete n.deliveryDistrict; return n; }); }}
                    style={{ width: "100%", padding: "10px 12px", borderRadius: "10px", border: formErrors.deliveryDistrict ? "1.5px solid #ef4444" : "1px solid #e5e7eb", fontSize: "14px", fontFamily: "inherit", boxSizing: "border-box" }}
                  />
                  {formErrors.deliveryDistrict && <div style={{ marginTop: "4px", fontSize: "12px", color: "#ef4444", fontWeight: 500 }}>{formErrors.deliveryDistrict}</div>}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: "14px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#6b7280", marginBottom: "5px" }}>Ciudad <span style={{ color: "#ef4444" }}>*</span></label>
                    <input
                      type="text" value={form.deliveryCity} required aria-invalid={Boolean(formErrors.deliveryCity)}
                      onChange={(e) => { setForm((p) => ({ ...p, deliveryCity: e.target.value })); setFormErrors((p) => { const n = { ...p }; delete n.deliveryCity; return n; }); }}
                      style={{ width: "100%", padding: "10px 12px", borderRadius: "10px", border: formErrors.deliveryCity ? "1.5px solid #ef4444" : "1px solid #e5e7eb", fontSize: "14px", fontFamily: "inherit", boxSizing: "border-box" }}
                    />
                    {formErrors.deliveryCity && <div style={{ marginTop: "4px", fontSize: "12px", color: "#ef4444", fontWeight: 500 }}>{formErrors.deliveryCity}</div>}
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#6b7280", marginBottom: "5px" }}>Departamento <span style={{ color: "#ef4444" }}>*</span></label>
                    <input
                      type="text" value={form.deliveryDepartment} required aria-invalid={Boolean(formErrors.deliveryDepartment)}
                      onChange={(e) => { setForm((p) => ({ ...p, deliveryDepartment: e.target.value })); setFormErrors((p) => { const n = { ...p }; delete n.deliveryDepartment; return n; }); }}
                      style={{ width: "100%", padding: "10px 12px", borderRadius: "10px", border: formErrors.deliveryDepartment ? "1.5px solid #ef4444" : "1px solid #e5e7eb", fontSize: "14px", fontFamily: "inherit", boxSizing: "border-box" }}
                    />
                    {formErrors.deliveryDepartment && <div style={{ marginTop: "4px", fontSize: "12px", color: "#ef4444", fontWeight: 500 }}>{formErrors.deliveryDepartment}</div>}
                  </div>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#6b7280", marginBottom: "5px" }}>Región <span style={{ color: "#ef4444" }}>*</span></label>
                  <input
                    type="text" value={form.deliveryRegion} required aria-invalid={Boolean(formErrors.deliveryRegion)}
                    onChange={(e) => { setForm((p) => ({ ...p, deliveryRegion: e.target.value })); setFormErrors((p) => { const n = { ...p }; delete n.deliveryRegion; return n; }); }}
                    style={{ width: "100%", padding: "10px 12px", borderRadius: "10px", border: formErrors.deliveryRegion ? "1.5px solid #ef4444" : "1px solid #e5e7eb", fontSize: "14px", fontFamily: "inherit", boxSizing: "border-box" }}
                  />
                  {formErrors.deliveryRegion && <div style={{ marginTop: "4px", fontSize: "12px", color: "#ef4444", fontWeight: 500 }}>{formErrors.deliveryRegion}</div>}
                </div>
                {/* Normal / Express cards */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={() => setWantsRush(false)}
                    style={{ padding: "16px", borderRadius: "14px", textAlign: "left", cursor: "pointer", border: !wantsRush ? `2px solid ${ACCENT}` : "2px solid #e5e7eb", background: !wantsRush ? `${ACCENT}08` : "#fff", fontFamily: "inherit", transition: "all 0.2s", boxShadow: !wantsRush ? `0 4px 16px ${ACCENT}18` : "none" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={!wantsRush ? ACCENT : "#6b7280"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 17H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v3"/><rect x="9" y="11" width="14" height="10" rx="1"/><circle cx="12" cy="20" r="1"/><circle cx="20" cy="20" r="1"/></svg>
                      <span style={{ fontSize: "13px", fontWeight: 700, color: !wantsRush ? ACCENT : "#333" }}>Entrega normal</span>
                      {!wantsRush && <span style={{ marginLeft: "auto", fontSize: "11px", background: ACCENT, color: "#fff", borderRadius: "6px", padding: "2px 7px", fontWeight: 700 }}>Seleccionado</span>}
                    </div>
                    <div style={{ fontSize: "12px", color: "#888" }}>{MIN_NORMAL_DAYS} días hábiles</div>
                    <div style={{ fontSize: "12px", fontWeight: 700, color: "#374151", marginTop: "4px" }}>Sin recargo</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setWantsRush(true)}
                    style={{ padding: "16px", borderRadius: "14px", textAlign: "left", cursor: "pointer", border: wantsRush ? `2px solid ${ACCENT}` : "2px solid #e5e7eb", background: wantsRush ? `${ACCENT}08` : "#fff", fontFamily: "inherit", transition: "all 0.2s", boxShadow: wantsRush ? `0 4px 16px ${ACCENT}18` : "none" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={wantsRush ? ACCENT : "#6b7280"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                      <span style={{ fontSize: "13px", fontWeight: 700, color: wantsRush ? ACCENT : "#333" }}>Entrega express</span>
                      {wantsRush && <span style={{ marginLeft: "auto", fontSize: "11px", background: ACCENT, color: "#fff", borderRadius: "6px", padding: "2px 7px", fontWeight: 700 }}>Seleccionado</span>}
                    </div>
                    <div style={{ fontSize: "12px", color: "#888" }}>{MIN_RUSH_DAYS} días hábiles</div>
                    <div style={{ fontSize: "12px", fontWeight: 700, color: "#e74c6f", marginTop: "4px" }}>{customEditor ? "A coordinar" : "+S/ 25"}</div>
                  </button>
                </div>

                {/* Aviso Lima */}
                <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", padding: "10px 14px", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: "10px", fontSize: "12px", color: "#92400e", lineHeight: 1.5 }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#92400e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: "1px" }}><path d="M12 22s-8-4.5-8-11.8A8 8 0 0 1 12 2a8 8 0 0 1 8 8.2c0 7.3-8 11.8-8 11.8z"/><circle cx="12" cy="10" r="3"/></svg>
                  <span>El envío se realiza desde <strong>Lima</strong>. Para zonas alejadas, los tiempos pueden variar. Nuestro equipo se comunicará contigo para coordinar la entrega.</span>
                </div>
              </div>
            </div>


            {/* Sección 4: Tapa + Precio */}
            <div style={{ background: "#fff", borderRadius: "16px", border: "1px solid #eee", padding: isMobile ? "18px 16px" : "24px", marginBottom: "16px" }}>
              <div style={{ fontSize: "11px", fontWeight: 700, color: ACCENT, textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: "16px" }}>{customEditor ? "Formato seleccionado" : "Tipo de tapa"}</div>
              {!customEditor && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "16px" }}>
                {(["TAPA_DELGADA", "TAPA_GRUESA"] as CoverType[]).map((ct) => {
                  const isActive = coverType === ct;
                  return (
                    <button key={ct} onClick={() => setCoverType(ct)} style={{ padding: "14px", borderRadius: "12px", border: "none", cursor: "pointer", fontFamily: "inherit", textAlign: "left", background: isActive ? `${ACCENT}10` : "#f9fafb", outline: isActive ? `2px solid ${ACCENT}` : "2px solid #e5e7eb", transition: "all 0.15s" }}>
                      <div style={{ fontSize: "13px", fontWeight: 700, color: isActive ? ACCENT : "#111" }}>{ct === "TAPA_DELGADA" ? "Tapa Delgada" : "Tapa Gruesa"}</div>
                      <div style={{ fontSize: "12px", color: "#9ca3af", marginTop: "2px" }}>{ct === "TAPA_DELGADA" ? "Cartulina estándar" : "Tapa dura resistente"}</div>
                    </button>
                  );
                })}
              </div>}
              {customEditor && (
                    <div style={{ marginBottom: "16px", padding: "16px", borderRadius: "12px", background: `${ACCENT}08`, border: `1px solid ${ACCENT}20` }}>
                      <label htmlFor="custom-cover-surcharge" style={{ display: "block", fontSize: "13px", fontWeight: 700, color: "#374151", marginBottom: "6px" }}>
                        Importe acordado por ambas tapas (S/) <span style={{ color: "#ef4444" }}>*</span>
                      </label>
                      <input
                        id="custom-cover-surcharge"
                        type="text"
                        inputMode="decimal"
                        placeholder="Ej. 25,00"
                        value={customCoverSurchargeInput}
                        aria-invalid={Boolean(formErrors.customCoverSurchargeCents)}
                        aria-describedby="custom-cover-surcharge-help"
                        onChange={(event) => {
                          setCustomCoverSurchargeInput(event.target.value);
                          setFormErrors((current) => { const next = { ...current }; delete next.customCoverSurchargeCents; return next; });
                        }}
                        style={{ width: "100%", boxSizing: "border-box", padding: "11px 12px", borderRadius: "9px", border: formErrors.customCoverSurchargeCents ? "1.5px solid #ef4444" : "1px solid #d8c8da", fontSize: "15px", fontFamily: "inherit" }}
                      />
                      <div id="custom-cover-surcharge-help" style={{ marginTop: "6px", fontSize: "12px", lineHeight: 1.5, color: "#777" }}>
                        Ingresa el total acordado con el administrador por las dos tapas. El comprobante Yape se seguirá revisando manualmente.
                      </div>
                      {formErrors.customCoverSurchargeCents && <div role="alert" style={{ marginTop: "5px", color: "#ef4444", fontSize: "12px" }}>{formErrors.customCoverSurchargeCents}</div>}
                    </div>
                  )}

                  {customEditor && (
                    <div style={{ padding: "14px 16px", borderRadius: "12px", background: "#faf9fb", border: "1px solid #eee", marginBottom: "16px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#6b7280", marginBottom: "6px" }}>
                        <span>{hojas} hojas · {coverType === "TAPA_GRUESA" ? "Tapa Gruesa" : "Tapa Delgada"}</span>
                        <span>{fmtPrice(getPriceCents(coverType, hojas) ?? 0)}</span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#6b7280", marginBottom: "6px" }}>
                        <span>Adicional por tapas personalizadas</span>
                        <span>{customCoverSurchargeCents == null ? "Pendiente" : fmtPriceWithCents(customCoverSurchargeCents)}</span>
                      </div>
                      {wantsRush && <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#6b7280", marginBottom: "6px" }}><span>Entrega express</span><span>{fmtPriceWithCents(RUSH_FEE_CENTS)}</span></div>}
                      {customCoverSurchargeCents != null && <>
                        <div style={{ height: "1px", background: `${ACCENT}20`, margin: "8px 0" }} />
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <span style={{ fontSize: "13px", fontWeight: 700, color: "#374151" }}>Total estimado (envío aparte)</span>
                          <span style={{ fontSize: "22px", fontWeight: 900, color: ACCENT }}>{fmtPriceWithCents(totalCents)}</span>
                        </div>
                      </>}
                    </div>
                  )}

                  {/* Precio consolidado */}
              <div hidden={customEditor} style={{ padding: "14px 16px", borderRadius: "12px", background: `${ACCENT}08`, border: `1px solid ${ACCENT}20` }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#6b7280", marginBottom: "6px" }}>
                  <span>{hojas} hojas · {coverType === "TAPA_GRUESA" ? "Tapa Gruesa" : "Tapa Delgada"}</span>
                  <span>{fmtPrice(getPriceCents(coverType, hojas) ?? 0)}</span>
                </div>
                {wantsRush && (
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#6b7280", marginBottom: "6px" }}>
                    <span>Express</span>
                    <span>+S/ 25</span>
                  </div>
                )}
                <div style={{ height: "1px", background: `${ACCENT}20`, margin: "8px 0" }} />
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "13px", fontWeight: 700, color: "#374151" }}>Total</span>
                  <span style={{ fontSize: "22px", fontWeight: 900, color: ACCENT }}>{fmtPrice(totalCents)}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 5 && !submitted && (
          <div style={{ maxWidth: "600px", margin: "0 auto" }}>
            {/* Header */}
            <div style={{ marginBottom: "28px" }}>
              <h2 style={{ margin: "0 0 6px", fontSize: isMobile ? "22px" : "26px", fontWeight: 900, color: "#111" }}>Revisa tu pedido</h2>
              <p style={{ margin: 0, fontSize: "14px", color: "#888" }}>{customEditor ? "Verificá que todo esté bien antes de finalizar tu photobook." : "Verificá que todo esté bien antes de pasar a pagar."}</p>
            </div>

            {/* Resumen del photobook */}
            <div style={{ background: "#fff", borderRadius: "16px", border: "1px solid #eee", padding: isMobile ? "18px 16px" : "24px", marginBottom: "14px" }}>
              <div style={{ fontSize: "11px", fontWeight: 700, color: ACCENT, textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: "16px" }}>Tu photobook</div>
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {[
                  {
                    icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>,
                    label: "Tema", value: temaNombre,
                  },
                  {
                    icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/></svg>,
                    label: "Páginas", value: `${totalPages} páginas (${hojas} hojas)`,
                  },
                  {
                    icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>,
                    label: "Tapa", value: coverType === "TAPA_GRUESA" ? "Tapa Gruesa (dura resistente)" : "Tapa Delgada (cartulina estándar)",
                  },
                  {
                    icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>,
                    label: "Fotos colocadas", value: `${placedPhotoIds.size} de ${photos.length}`,
                  },
                ].map((row, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <div style={{ width: 32, height: 32, borderRadius: 8, background: `${ACCENT}10`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{row.icon}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: "11px", color: "#9ca3af", fontWeight: 600 }}>{row.label}</div>
                      <div style={{ fontSize: "14px", color: "#111", fontWeight: 600 }}>{row.value}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Datos de contacto */}
            <div style={{ background: "#fff", borderRadius: "16px", border: "1px solid #eee", padding: isMobile ? "18px 16px" : "24px", marginBottom: "14px" }}>
              <div style={{ fontSize: "11px", fontWeight: 700, color: ACCENT, textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: "16px" }}>Contacto</div>
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {[
                  { icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>, label: "Nombre", value: form.name },
                  { icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>, label: "Email", value: form.email },
                  { icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.35 2 2 0 0 1 3.58 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.56a16 16 0 0 0 6.29 6.29l1.62-1.62a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>, label: "Teléfono", value: form.phone },
                ].map((row, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <div style={{ width: 32, height: 32, borderRadius: 8, background: `${ACCENT}10`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{row.icon}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: "11px", color: "#9ca3af", fontWeight: 600 }}>{row.label}</div>
                      <div style={{ fontSize: "14px", color: "#111", fontWeight: 600 }}>{row.value}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Entrega */}
            <div style={{ background: "#fff", borderRadius: "16px", border: "1px solid #eee", padding: isMobile ? "18px 16px" : "24px", marginBottom: "14px" }}>
              <div style={{ fontSize: "11px", fontWeight: 700, color: ACCENT, textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: "16px" }}>Entrega</div>
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {[
                  { icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s-8-4.5-8-11.8A8 8 0 0 1 12 2a8 8 0 0 1 8 8.2c0 7.3-8 11.8-8 11.8z"/><circle cx="12" cy="10" r="3"/></svg>, label: "Dirección", value: [form.deliveryAddress, form.deliveryDistrict, form.deliveryCity, form.deliveryDepartment, form.deliveryRegion].filter(Boolean).join(", ") },
                  { icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={wantsRush ? "#e74c6f" : ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{wantsRush ? <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/> : <><path d="M5 17H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v3"/><rect x="9" y="11" width="14" height="10" rx="1"/><circle cx="12" cy="20" r="1"/><circle cx="20" cy="20" r="1"/></>}</svg>, label: "Tipo de entrega", value: wantsRush ? `Express — ${MIN_RUSH_DAYS} días hábiles${customEditor ? "" : " (+S/ 25)"}` : `Normal — ${MIN_NORMAL_DAYS} días hábiles` },
                ].map((row, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <div style={{ width: 32, height: 32, borderRadius: 8, background: `${ACCENT}10`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{row.icon}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: "11px", color: "#9ca3af", fontWeight: 600 }}>{row.label}</div>
                      <div style={{ fontSize: "14px", color: "#111", fontWeight: 600 }}>{row.value}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Total */}
            <div style={{ background: `${ACCENT}08`, borderRadius: "16px", border: `1.5px solid ${ACCENT}25`, padding: isMobile ? "18px 16px" : "24px", marginBottom: "24px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#6b7280" }}>
                  <span>{hojas} hojas · {coverType === "TAPA_GRUESA" ? "Tapa Gruesa" : "Tapa Delgada"}</span>
                  <span>{fmtPrice(getPriceCents(coverType, hojas) ?? 0)}</span>
                </div>
                {wantsRush && (
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#6b7280" }}>
                    <span>Entrega express</span>
                    <span>+S/ 25</span>
                  </div>
                )}
              </div>
              {customEditor && <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", color: "#6b7280", marginBottom: "8px" }}><span>Adicional por tapas personalizadas</span><span>{customCoverSurchargeCents == null ? "Pendiente" : fmtPriceWithCents(customCoverSurchargeCents)}</span></div>}
                  <div style={{ height: "1px", background: `${ACCENT}20`, marginBottom: "12px" }} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "14px", fontWeight: 700, color: "#374151" }}>{customEditor ? "Total estimado (envío aparte)" : "Total a pagar"}</span>
                <span style={{ fontSize: "28px", fontWeight: 900, color: ACCENT }}>{customEditor && customCoverSurchargeCents == null ? "Completa el importe acordado" : customEditor ? fmtPriceWithCents(totalCents) : fmtPrice(totalCents)}</span>
              </div>
              <div style={{ marginTop: "8px", fontSize: "12px", color: "#9ca3af" }}>El costo de envío se calcula al confirmar el pedido.</div>
            </div>

            {/* CTA */}
            <button
              onClick={() => setStep(6)}
              style={{ width: "100%", padding: "16px 0", borderRadius: "14px", border: "none", background: ACCENT, color: "#fff", fontSize: "16px", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: "10px", transition: "background 0.2s" }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              {isRevision ? "Continuar" : "Continuar al pago"}
            </button>
          </div>
        )}

        {step === 6 && !submitted && (
          customEditor ? (
            <div style={{ maxWidth: "600px", margin: "0 auto" }}>
              <div style={{ marginBottom: "28px" }}>
                <h2 style={{ margin: "0 0 6px", fontSize: isMobile ? "22px" : "26px", fontWeight: 900, color: "#111" }}>{isRevision ? "Guarda la revisión" : "Finaliza tu photobook"}</h2>
                <p style={{ margin: 0, fontSize: "14px", color: "#888" }}>{isRevision ? "Las páginas interiores guardadas reemplazarán las del photobook finalizado." : "Revisaremos tus páginas interiores junto con la tapa y contratapa que ya aprobaste."}</p>
              </div>
              <div style={{ background: "#fff", borderRadius: "16px", border: "1px solid #e5e7eb", padding: "24px" }}>
                <h3 style={{ margin: "0 0 10px", fontSize: "16px", fontWeight: 700, color: "#111" }}>{isRevision ? "Todo listo para guardar" : "Todo listo para continuar al pago"}</h3>
                <p style={{ margin: "0 0 20px", fontSize: "14px", lineHeight: 1.6, color: "#6b7280" }}>{isRevision ? "Al guardar, se reemplazan las páginas de este photobook y se regenera el PDF de imprenta. No se crea un nuevo pedido ni un nuevo pago." : "Al continuar, guardaremos tus cubiertas aprobadas y páginas interiores, y te llevaremos al pago por QR. Podrás volver a este acceso mientras el pago esté pendiente."}</p>
                {!isRevision && (
                  <PromoCodeField
                    onPreview={previewPromo}
                    applied={promo}
                    discountCents={promoDiscountCents}
                    totalCents={payableCents}
                    onChange={(next) => { setPromo(next); setUploadError(null); }}
                  />
                )}
                {uploadError && <div style={{ padding: "10px 14px", borderRadius: "10px", background: "#fef2f2", border: "1px solid #fecaca", fontSize: "13px", color: "#dc2626", fontWeight: 500, marginBottom: "14px" }}>{uploadError}</div>}
                <button onClick={handleFinalizeCustomPhotobook} disabled={submitting} style={{ width: "100%", padding: "14px 0", borderRadius: "12px", border: "none", background: submitting ? "#d1d5db" : ACCENT, color: "#fff", fontSize: "15px", fontWeight: 700, cursor: submitting ? "wait" : "pointer", fontFamily: "inherit" }}>
                  {isRevision
                    ? (submitting ? "Guardando cambios..." : "Guardar y regenerar PDF")
                    : (submitting ? "Preparando pago..." : "Continuar al pago")}
                </button>
              </div>
            </div>
          ) : (
          <div style={{ maxWidth: "600px", margin: "0 auto" }}>
            <div style={{ marginBottom: "28px" }}>
              <h2 style={{ margin: "0 0 6px", fontSize: isMobile ? "22px" : "26px", fontWeight: 900, color: "#111" }}>Pagá tu photobook</h2>
              <p style={{ margin: 0, fontSize: "14px", color: "#888" }}>Escaneá el QR, hacé el pago, y subí la captura para terminar tu pedido.</p>
            </div>

            {/* Código de promoción — una vez creada la orden, el código queda fijo */}
            {(!paymentToken || promo) && (
              <PromoCodeField
                onPreview={previewPromo}
                applied={promo}
                locked={Boolean(paymentToken)}
                discountCents={promoDiscountCents}
                totalCents={payableCents}
                onChange={(next) => { setPromo(next); setUploadError(null); }}
              />
            )}

            {/* Monto */}
            <div style={{ background: "#f9fafb", borderRadius: "16px", border: "1px solid #e5e7eb", padding: "24px", textAlign: "center", marginBottom: "24px" }}>
              <div style={{ fontSize: "14px", color: "#6b7280", marginBottom: "8px" }}>Total a pagar</div>
              <div style={{ fontSize: "40px", fontWeight: 900, color: "#111" }}>{promo ? fmtPriceWithCents(payableCents) : fmtPrice(totalCents)}</div>
            </div>

            {/* QR Yape */}
            <div style={{ background: "#fff", borderRadius: "16px", border: "1px solid #e5e7eb", padding: "24px", textAlign: "center", marginBottom: "24px" }}>
              <h3 style={{ margin: "0 0 4px 0", fontSize: "16px", fontWeight: 700, color: "#111" }}>Escaneá con Yape</h3>
              <p style={{ margin: "0 0 16px 0", fontSize: "13px", color: "#9ca3af" }}>Abre Yape, tocá el ícono de QR y escaneá</p>
              <img
                src={getAssetUrl("QRPago/QR_Pago_Pixelart.png")}
                alt="QR de pago Yape PixelArt"
                style={{ width: "240px", height: "240px", objectFit: "contain", display: "block", margin: "0 auto", borderRadius: "12px" }}
              />
            </div>

            {/* Subir comprobante */}
            <div style={{ background: "#fff", borderRadius: "16px", border: "1px solid #e5e7eb", padding: "24px" }}>
              <h3 style={{ margin: "0 0 8px 0", fontSize: "16px", fontWeight: 700, color: "#111" }}>Subí tu comprobante</h3>
              <p style={{ margin: "0 0 20px 0", fontSize: "14px", color: "#6b7280" }}>Después de pagar, subí la captura de pantalla del pago realizado.</p>

              <input
                type="file" accept="image/*" ref={fileRef} style={{ display: "none" }}
                onChange={(e) => { const file = e.target.files?.[0]; if (file) handleFileSelected(file); }}
              />

              {!pendingFile && (
                <button
                  onClick={() => fileRef.current?.click()}
                  style={{ width: "100%", padding: "14px 0", borderRadius: "12px", border: "2px dashed #d1d5db", background: "#f9fafb", color: "#6b7280", fontSize: "15px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: "10px" }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                  Seleccionar captura de pago
                </button>
              )}

              {pendingFile && (
                <div>
                  <div style={{ borderRadius: "12px", overflow: "hidden", border: "1px solid #e5e7eb", marginBottom: "16px", maxHeight: "280px", display: "flex", alignItems: "center", justifyContent: "center", background: "#f9fafb" }}>
                    <img src={pendingPreview!} alt="Comprobante" style={{ maxWidth: "100%", maxHeight: "280px", objectFit: "contain", display: "block" }} />
                  </div>
                  <div style={{ fontSize: "13px", color: "#6b7280", marginBottom: "16px", textAlign: "center" }}>
                    <strong style={{ color: "#111" }}>{pendingFile.name}</strong>
                    <span style={{ color: "#9ca3af" }}> · {(pendingFile.size / 1024).toFixed(0)} KB</span>
                  </div>
                  {uploadError && (
                    <div style={{ padding: "10px 14px", borderRadius: "10px", background: "#fef2f2", border: "1px solid #fecaca", fontSize: "13px", color: "#dc2626", fontWeight: 500, marginBottom: "14px", textAlign: "center" }}>
                      {uploadError}
                    </div>
                  )}
                  <div style={{ display: "flex", gap: "10px" }}>
                    <button
                      onClick={handleCancelPending}
                      disabled={submitting}
                      style={{ flex: 1, padding: "13px 0", borderRadius: "12px", border: "1.5px solid #e5e7eb", background: "#fff", color: "#374151", fontSize: "14px", fontWeight: 600, cursor: submitting ? "not-allowed" : "pointer", fontFamily: "inherit" }}
                    >
                      Cambiar imagen
                    </button>
                    <button
                      onClick={handleUploadPayment}
                      disabled={submitting}
                      style={{ flex: 2, padding: "13px 0", borderRadius: "12px", border: "none", background: submitting ? "#d1d5db" : ACCENT, color: "#fff", fontSize: "14px", fontWeight: 700, cursor: submitting ? "wait" : "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}
                    >
                      {submitting ? (
                        <>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
                          Enviando...
                        </>
                      ) : (
                        <>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                          Sí, enviar comprobante
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          )
        )}

        {submitted && (
          <div style={{ maxWidth: "480px", margin: "0 auto", textAlign: "center", padding: "60px 20px" }}>
            <div style={{ width: 72, height: 72, borderRadius: "50%", background: "#d1fae5", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 20px" }}>
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </div>
            <h2 style={{ fontSize: "26px", fontWeight: 900, color: "#065f46", margin: "0 0 10px" }}>{revisionSaved ? "Cambios guardados" : customEditor ? "¡Redirigiendo al pago!" : "¡Comprobante enviado!"}</h2>
            <p style={{ fontSize: "15px", color: "#6b7280", lineHeight: 1.6, margin: 0 }}>{revisionSaved ? "El PDF de imprenta se está regenerando y estará disponible en el admin en 1–2 minutos." : customEditor ? "Estamos preparando tu pago por QR." : "Tu pago fue recibido correctamente. Nuestro equipo lo revisará y te contactaremos por correo con la confirmación y fecha de entrega."}</p>
          </div>
        )}
      </div>

      {/* Nav bar */}
      {!submitted && zoomPageIdx === null && (
        <div style={{ position: "fixed", bottom: 0, left: 0, right: 0, background: "#fff", borderTop: "1px solid #eee", zIndex: 100, boxShadow: "0 -2px 8px rgba(0,0,0,0.06)" }}>
          {step === 3 && pages.filter((p) => p.slots.some(Boolean)).length < requiredFilledPages && (
            <div style={{ background: "#fef3c7", borderBottom: "1px solid #fde68a", padding: "8px 24px", textAlign: "center", fontSize: 13, color: "#92400e", fontWeight: 600 }}>
              {(() => { const f = pages.filter((p) => p.slots.some(Boolean)).length; return `Necesitas ${requiredFilledPages - f} página${requiredFilledPages - f !== 1 ? "s" : ""} con fotos más para continuar (tienes ${f} de ${requiredFilledPages})`; })()}
            </div>
          )}
          <div style={{ padding: isMobile ? "10px 16px" : "14px 48px", display: "grid", gridTemplateColumns: "1fr 1fr 1fr", alignItems: "center" }}>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <button onClick={() => step > 1 && setStep(step - 1)} disabled={step === 1} style={{ padding: "10px 24px", borderRadius: "10px", border: step === 1 ? "1px solid #e5e7eb" : `1px solid ${ACCENT}`, background: "#fff", color: step === 1 ? "#ccc" : ACCENT, fontSize: "14px", fontWeight: 600, cursor: step === 1 ? "not-allowed" : "pointer", fontFamily: "inherit" }}>Anterior</button>
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: "15px", fontWeight: 800, color: "#111" }}>{steps[step - 1]?.label}</div>
            <div style={{ fontSize: "12px", color: "#aaa", marginTop: "2px" }}>Paso {step} de {steps.length}</div>
          </div>
          <div style={{ display: "flex", justifyContent: "center" }}>
          {step < 5 ? (
            <button onClick={() => {
              if (step === 1 && photos.length === 0) return;
              if (customEditor && !customFormatValid) {
                    setUploadError("El formato de tu photobook no es válido. Elige una cantidad de hojas permitida para continuar.");
                    onChangeFormat?.(buildDraftData());
                    return;
                  }
                  const filledPages = pages.filter((p) => p.slots.some(Boolean)).length;
              if (step === 2 && filledPages < requiredFilledPages) { setIncompleteWarningOpen(true); return; }
              if (step === 3 && filledPages < requiredFilledPages) return;
              if (step === 4) {
                const errors: Record<string, string> = {};
                if (!form.name.trim()) errors.name = "El nombre es requerido";
                if (!form.email.trim()) errors.email = "El email es requerido";
                else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errors.email = "Ingresa un email válido";
                if (!form.phone.trim()) errors.phone = "El teléfono es requerido";
                else if (!isValidEditorPhone(form.phone)) errors.phone = "Ingresa un número válido (+51 seguido de 9 dígitos)";
                if (!form.deliveryAddress.trim()) errors.deliveryAddress = "La dirección es requerida";
                if (!form.deliveryDistrict.trim()) errors.deliveryDistrict = "El distrito es requerido";
                if (!form.deliveryCity.trim()) errors.deliveryCity = "La ciudad es requerida";
                if (!form.deliveryRegion.trim()) errors.deliveryRegion = "La región es requerida";
                if (!form.deliveryDepartment.trim()) errors.deliveryDepartment = "El departamento es requerido";
                    if (customEditor && customCoverSurchargeCents == null) errors.customCoverSurchargeCents = "Ingresa un importe válido (hasta dos decimales) para ambas tapas.";
                if (Object.keys(errors).length > 0) { setFormErrors(errors); return; }
                setFormErrors({});
              }
              setStep(step + 1);
              if (step === 1 && pages.length === 0) runAutoDistribute(4);
            }} style={{ padding: "10px 24px", borderRadius: "10px", border: "none", background: step === 3 && pages.filter((p) => p.slots.some(Boolean)).length < requiredFilledPages ? "#d1d5db" : ACCENT, color: "#fff", fontSize: "14px", fontWeight: 700, cursor: step === 3 && pages.filter((p) => p.slots.some(Boolean)).length < requiredFilledPages ? "not-allowed" : "pointer", fontFamily: "inherit" }}>Siguiente</button>
          ) : (
            <div />
          )}
          </div>
          </div>
        </div>
      )}

      {/* Delete page confirmation modal */}
      {deletePageIdx !== null && (
        <div style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 20px" }}>
          <div style={{ background: "#fff", borderRadius: 20, padding: "28px 24px", width: "min(400px, 100%)", boxShadow: "0 24px 64px rgba(0,0,0,0.3)" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
              <div style={{ width: 56, height: 56, borderRadius: "50%", background: "#fef2f2", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  <path d="M10 11v6" />
                  <path d="M14 11v6" />
                  <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                </svg>
              </div>
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, color: "#111", textAlign: "center", marginBottom: 8 }}>
              ¿Eliminar esta página?
            </div>
            <div style={{ fontSize: 14, color: "#6b7280", textAlign: "center", marginBottom: 24, lineHeight: 1.6 }}>
              Esta página tiene fotos asignadas. Si la eliminás, las fotos vuelven a estar disponibles en el panel.
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button
                onClick={() => setDeletePageIdx(null)}
                style={{ flex: 1, padding: "13px 0", borderRadius: 12, border: "1.5px solid #e5e7eb", background: "#fff", color: "#374151", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}
              >Cancelar</button>
              <button
                onClick={() => {
                  const idx = deletePageIdx;
                  setDeletePageIdx(null);
                  setPages((prev) => {
                    const copy = prev.filter((_, i) => i !== idx);
                    return copy.map((p, i) => ({ ...p, pageNumber: i + 1 }));
                  });
                }}
                style={{ flex: 1, padding: "13px 0", borderRadius: 12, border: "none", background: "#ef4444", color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}
              >Eliminar</button>
            </div>
          </div>
        </div>
      )}

      {/* Incomplete pages warning modal (step 2 → 3) */}
      {incompleteWarningOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 20px" }}>
          <div style={{ background: "#fff", borderRadius: 20, padding: "28px 24px", width: "min(440px, 100%)", boxShadow: "0 24px 64px rgba(0,0,0,0.3)" }}>
            <div style={{ fontSize: 40, textAlign: "center", marginBottom: 12 }}>📷</div>
            <div style={{ fontSize: 19, fontWeight: 800, color: "#111", textAlign: "center", marginBottom: 8 }}>
              Te faltan páginas
            </div>
            {(() => {
              const f = pages.filter((p) => p.slots.some(Boolean)).length;
              return (
                <div style={{ fontSize: 14, color: "#6b7280", textAlign: "center", marginBottom: 20, lineHeight: 1.6 }}>
                  Tienes <strong style={{ color: "#111" }}>{f} página{f !== 1 ? "s" : ""} con fotos</strong> y el mínimo para realizar la compra es <strong style={{ color: ACCENT }}>{requiredFilledPages}</strong>.
                  {customEditor ? " Completa todas las páginas del formato elegido para continuar." : <><br />¿Quieres pasar a la previsualización de todas formas?</>}
                </div>
              );
            })()}
            <div style={{ display: "flex", gap: 10 }}>
              <button
                onClick={() => setIncompleteWarningOpen(false)}
                style={{ flex: 1, padding: "13px 0", borderRadius: 12, border: "1.5px solid #e5e7eb", background: "#fff", color: "#374151", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}
              >Volver al editor</button>
              {!customEditor && <button
                onClick={() => { setIncompleteWarningOpen(false); setStep(3); }}
                style={{ flex: 1, padding: "13px 0", borderRadius: 12, border: "none", background: ACCENT, color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}
              >Ver preview</button>}
            </div>
          </div>
        </div>
      )}

      {/* Auto-distribute modal */}
      {autoDistributeOpen && (() => {
        const pool = buildPhotoPool();
        const hasContent = pages.some((p) => p.slots.some(Boolean));
        return (
          <div
            onClick={() => setAutoDistributeOpen(false)}
            style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 20px" }}
          >
            <div onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 20, padding: "28px 24px", width: "min(460px, 100%)", boxShadow: "0 24px 64px rgba(0,0,0,0.3)" }}>
              <div style={{ fontSize: 20, fontWeight: 800, color: "#111", marginBottom: 4 }}>Distribuir fotos</div>
              <div style={{ fontSize: 14, color: "#888", marginBottom: hasContent ? 16 : 24 }}>
                {pool.length} foto{pool.length !== 1 ? "s" : ""} · elige cuántas por página
              </div>

              {hasContent && (
                <div style={{ padding: "10px 14px", borderRadius: 10, background: "#fef3c7", border: "1px solid #fde68a", fontSize: 13, color: "#92400e", marginBottom: 20 }}>
                  Esto va a reemplazar el orden actual de tus páginas.
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 20 }}>
                {[1, 2, 3, 4].map((n) => {
                  const pagesCount = Math.ceil(pool.length / n);
                  return (
                    <button
                      key={n}
                      onClick={() => runAutoDistribute(n)}
                      style={{ padding: "18px 12px", borderRadius: 14, border: `2px solid ${ACCENT}30`, background: `${ACCENT}08`, cursor: "pointer", fontFamily: "inherit", textAlign: "center", transition: "border-color 0.15s, background 0.15s" }}
                      onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.borderColor = ACCENT; (e.currentTarget as HTMLElement).style.background = `${ACCENT}18`; }}
                      onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.borderColor = `${ACCENT}30`; (e.currentTarget as HTMLElement).style.background = `${ACCENT}08`; }}
                    >
                      <div style={{ fontSize: 36, fontWeight: 900, color: ACCENT, lineHeight: 1 }}>{n}</div>
                      <div style={{ fontSize: 13, color: "#6b7280", fontWeight: 600, marginTop: 4 }}>foto{n > 1 ? "s" : ""} por página</div>
                      <div style={{ width: 40, height: 1, background: "#e5e7eb", margin: "10px auto" }} />
                      <div style={{ fontSize: 22, fontWeight: 800, color: "#111", lineHeight: 1 }}>{pagesCount}</div>
                      <div style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>páginas totales</div>
                    </button>
                  );
                })}
              </div>

              <button
                onClick={() => setAutoDistributeOpen(false)}
                style={{ width: "100%", padding: "13px 0", borderRadius: 12, border: "1.5px solid #e5e7eb", background: "#fff", color: "#6b7280", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}
              >Cancelar</button>
            </div>
          </div>
        );
      })()}

      {/* "Ordenar páginas" — draft order, applied only on "Aplicar orden" */}
      {pageOrderOpen && step === 2 && (
        <PageOrderPanel
          pages={pages}
          isMobile={isMobile}
          accent={ACCENT}
          onApply={(order) => { applyPageOrder(order); setPageOrderOpen(false); }}
          onCancel={() => setPageOrderOpen(false)}
        />
      )}

      {/* Editor guide */}
      {guideOpen && guideAvailable && (
        <EditorGuideModal
          isMobile={isMobile}
          fixedPageCount={customEditor}
          revisionMode={isRevision}
          accent={ACCENT}
          onClose={() => setGuideOpen(false)}
        />
      )}

      {/* #12 Zoom modal — at root level so it covers everything */}
      {zoomPageIdx !== null && pages[zoomPageIdx] && (
        <div onClick={() => setZoomPageIdx(null)} style={{
          position: "fixed", inset: 0, zIndex: 9999,
          background: "rgba(0,0,0,0.7)",
          display: "flex", alignItems: "center", justifyContent: "center",
          cursor: "zoom-out",
        }}>
          <div onClick={(e) => e.stopPropagation()} style={{
            background: "#FFFEF9", borderRadius: 8,
            width: "min(600px, 90vw, 85vh)", height: "min(600px, 90vw, 85vh)", padding: 0,
            boxShadow: "0 20px 60px rgba(0,0,0,0.4)",
            position: "relative", cursor: "default",
            display: "grid",
            ...(() => {
              const lk = pages[zoomPageIdx].layoutKey;
              switch (lk) {
                case "FULL_1": return { gridTemplateColumns: "1fr", gridTemplateRows: "1fr" };
                case "GRID_2": return { gridTemplateColumns: "1fr", gridTemplateRows: "1fr 1fr" };
                case "GRID_3": return { gridTemplateColumns: "1fr 1fr", gridTemplateRows: "1fr 1fr" };
                case "GRID_4": default: return { gridTemplateColumns: "1fr 1fr", gridTemplateRows: "1fr 1fr" };
              }
            })(),
            gridTemplateAreas: (() => {
              const lk = pages[zoomPageIdx].layoutKey;
              switch (lk) {
                case "FULL_1": return `"a"`;
                case "GRID_2": return `"a" "b"`;
                case "GRID_3": return `"a a" "b c"`;
                case "GRID_4": default: return `"a b" "c d"`;
              }
            })(),
            gap: 0,
          }}>
            {pages[zoomPageIdx].slots.map((s, i) => {
              const areas = ["a", "b", "c", "d"];
              return (
                <div key={i} style={{
                  overflow: "hidden", background: "#f0ede8",
                  gridArea: areas[i],
                  display: "flex", alignItems: "center", justifyContent: "center",
                }}>
                  {s ? (
                    <img src={s.preview} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                  ) : (
                    <span style={{ color: "#ccc", fontSize: 14 }}>Vacío</span>
                  )}
                </div>
              );
            })}
            <button onClick={() => setZoomPageIdx(null)} style={{
              position: "absolute", top: -12, right: -12,
              width: 32, height: 32, borderRadius: "50%",
              border: "none", background: "#fff", color: "#333",
              fontSize: 16, fontWeight: 700, cursor: "pointer",
              boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
              display: "flex", alignItems: "center", justifyContent: "center",
            }}>✕</button>
            <div style={{ position: "absolute", bottom: -32, left: "50%", transform: "translateX(-50%)", color: "#fff", fontSize: 13 }}>
              Página {pages[zoomPageIdx].pageNumber}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
