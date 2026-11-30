import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Collapsible from "./Collapsible";

describe("Collapsible", () => {
  afterEach(cleanup);

  it("starts collapsed with a named toggle that controls the hidden content", () => {
    render(
      <Collapsible title="Diseño del libro" hint="Degradado y dedicatoria">
        <p>Contenido del diseño</p>
      </Collapsible>,
    );

    const toggle = screen.getByRole("button", { name: /Diseño del libro.*Degradado y dedicatoria/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const content = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(content).toBeTruthy();
    expect(content!.hidden).toBe(true);
    // Still in the DOM: tablet/desktop CSS shows it without any click.
    expect(content!.textContent).toBe("Contenido del diseño");
  });

  it("toggles aria-expanded and the content visibility", () => {
    render(
      <Collapsible title="Archivos para imprenta">
        <button type="button">Generar PDF</button>
      </Collapsible>,
    );

    const toggle = screen.getByRole("button", { name: "Archivos para imprenta" });
    expect(screen.queryByRole("button", { name: "Generar PDF" })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "Generar PDF" })).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "Generar PDF" })).toBeNull();
  });

  it("can start expanded", () => {
    render(
      <Collapsible title="Voucher de pago" defaultOpen>
        <p>Voucher</p>
      </Collapsible>,
    );

    expect(screen.getByRole("button", { name: "Voucher de pago" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Voucher")).toBeTruthy();
  });

  it("keeps the tablet/desktop header in the DOM next to the toggle", () => {
    render(
      <Collapsible title="Archivos para imprenta" header={<h2>Archivos para imprenta · 20.5 × 29 cm</h2>}>
        <p>Slots</p>
      </Collapsible>,
    );

    expect(screen.getByRole("heading", { name: /20.5 × 29 cm/ })).toBeTruthy();
  });

  it("renders the content without a toggle when inactive", () => {
    render(
      <Collapsible title="Preparación de cubierta" hint="Completada" active={false}>
        <button type="button">Continuar a tapa frontal</button>
      </Collapsible>,
    );

    expect(screen.queryByRole("button", { name: /Preparación de cubierta/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Continuar a tapa frontal" })).toBeTruthy();
  });
});
