import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import PageHeader from "./PageHeader";
import AdminPage from "./AdminPage";

describe("PageHeader", () => {
  afterEach(cleanup);

  it("renders the title as the page h1 with its subtitle", () => {
    render(<PageHeader title="Promociones" subtitle="Códigos de descuento" />);

    expect(screen.getByRole("heading", { level: 1, name: "Promociones" })).toBeTruthy();
    expect(screen.getByText("Códigos de descuento")).toBeTruthy();
  });

  it("renders an eyebrow above the title and the actions slot", () => {
    render(
      <PageHeader
        eyebrow="Photobooks"
        title="Solicitudes a medida"
        actions={<button type="button">Nueva Promoción</button>}
      />,
    );

    const heading = screen.getByRole("heading", { level: 1 });
    const eyebrow = screen.getByText("Photobooks");
    expect(eyebrow.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: "Nueva Promoción" })).toBeTruthy();
  });

  it("stacks actions under the title on mobile by default and can keep them inline", () => {
    const { rerender } = render(<PageHeader title="Promociones" actions={<button type="button">Nueva</button>} />);
    expect(screen.getByRole("banner").getAttribute("data-actions")).toBe("stack");

    rerender(<PageHeader title="Órdenes" actionsLayout="inline" actions={<button type="button">Tabla</button>} />);
    expect(screen.getByRole("banner").getAttribute("data-actions")).toBe("inline");
  });
});

describe("AdminPage", () => {
  afterEach(cleanup);

  it("wraps the page content and applies an optional max width", () => {
    render(
      <AdminPage maxWidth={1280}>
        <p>Contenido</p>
      </AdminPage>,
    );

    const page = screen.getByText("Contenido").parentElement as HTMLElement;
    expect(page.style.maxWidth).toBe("1280px");
  });
});
