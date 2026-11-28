import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import EditorGuideModal, { EDITOR_GUIDE_STORAGE_KEY, isEditorGuideDismissed } from "./EditorGuideModal";

function renderGuide(props: Partial<React.ComponentProps<typeof EditorGuideModal>> = {}) {
  const onClose = vi.fn();
  render(<EditorGuideModal isMobile={false} fixedPageCount={false} onClose={onClose} {...props} />);
  return { onClose };
}

const featureTitles = () => screen.getAllByRole("listitem").map((item) => item.querySelector("[data-feature-title]")?.textContent);

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EditorGuideModal", () => {
  it("presents the editor features in PixelArt style with the new page ordering highlighted", () => {
    renderGuide();

    const dialog = screen.getByRole("dialog", { name: "Así funciona el editor" });
    expect(dialog).toBeTruthy();
    expect(featureTitles()).toEqual([
      "Sube tus fotos",
      "Auto-distribuir",
      "Diseño de cada página",
      "Arrastra fotos a las páginas",
      "Intercambia fotos",
      "Ajusta el encuadre",
      "Vista ampliada",
      "Ordenar páginas",
      "Agrega, duplica o elimina páginas",
      "Guardado automático",
    ]);
    const ordering = screen.getAllByRole("listitem").find((item) => item.textContent?.includes("Ordenar páginas"))!;
    expect(within(ordering).getByText("Nuevo")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Empezar a editar" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "No volver a mostrar" })).toBeTruthy();
  });

  it("hides page count actions when the page count is fixed (custom and revision modes)", () => {
    renderGuide({ fixedPageCount: true });

    expect(featureTitles()).not.toContain("Agrega, duplica o elimina páginas");
    expect(featureTitles()).toContain("Ordenar páginas");
  });

  it("describes the touch gestures on phones and hides desktop-only tools", () => {
    renderGuide({ isMobile: true });

    const titles = featureTitles();
    expect(titles).toContain("Coloca fotos con un toque");
    expect(titles).not.toContain("Arrastra fotos a las páginas");
    expect(titles).not.toContain("Intercambia fotos");
    expect(titles).not.toContain("Vista ampliada");
    expect(screen.getByText(/Toca dos veces una foto/)).toBeTruthy();
  });

  it("explains in revision mode that the book only changes when the revision is saved", () => {
    renderGuide({ fixedPageCount: true, revisionMode: true });

    expect(screen.getByText(/el libro cambia únicamente cuando guardas la revisión/)).toBeTruthy();
  });

  it("closes with Empezar a editar without remembering anything by default", () => {
    const { onClose } = renderGuide();

    fireEvent.click(screen.getByRole("button", { name: "Empezar a editar" }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(EDITOR_GUIDE_STORAGE_KEY)).toBeNull();
    expect(isEditorGuideDismissed()).toBe(false);
  });

  it("remembers No volver a mostrar on any way of closing", () => {
    const { onClose } = renderGuide();

    fireEvent.click(screen.getByRole("checkbox", { name: "No volver a mostrar" }));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar guía" }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(EDITOR_GUIDE_STORAGE_KEY)).toBe("1");
    expect(isEditorGuideDismissed()).toBe(true);
  });

  it("never breaks when browser storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(isEditorGuideDismissed()).toBe(false);

    const { onClose } = renderGuide();
    fireEvent.click(screen.getByRole("checkbox", { name: "No volver a mostrar" }));
    fireEvent.click(screen.getByRole("button", { name: "Empezar a editar" }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
