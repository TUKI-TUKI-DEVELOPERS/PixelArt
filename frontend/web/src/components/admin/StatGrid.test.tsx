import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import StatGrid from "./StatGrid";

describe("StatGrid", () => {
  afterEach(cleanup);

  it("renders each KPI as a list item with its full label, value and hint", () => {
    render(
      <StatGrid
        label="Indicadores"
        items={[
          { label: "Solicitudes Pendientes", value: "1", hint: "Por generar propuesta", color: "#3b82f6" },
          { label: "Órdenes Activas", value: "11", hint: "En curso", color: "#8b5cf6" },
        ]}
      />,
    );

    const tiles = within(screen.getByRole("list", { name: "Indicadores" })).getAllByRole("listitem");
    expect(tiles).toHaveLength(2);
    expect(within(tiles[0]).getByText("Solicitudes Pendientes")).toBeTruthy();
    expect(within(tiles[0]).getByText("1")).toBeTruthy();
    expect(within(tiles[0]).getByText("Por generar propuesta")).toBeTruthy();
    expect(within(tiles[1]).getByText("11")).toBeTruthy();
  });

  it("marks the grid variant so the compact row of small tiles can be styled", () => {
    const { rerender } = render(<StatGrid label="KPIs" items={[{ label: "Activas ahora", value: 0, color: "#065f46" }]} />);
    expect(screen.getByRole("list", { name: "KPIs" }).getAttribute("data-variant")).toBe("default");

    rerender(
      <StatGrid
        label="KPIs"
        variant="compact"
        items={[
          { label: "Activas ahora", value: 0, color: "#065f46", background: "#d1fae5" },
          { label: "Próximas", value: 0, color: "#1e40af", background: "#dbeafe" },
          { label: "Expiradas / Inactivas", value: 1, color: "#374151", background: "#f3f4f6" },
        ]}
      />,
    );
    const grid = screen.getByRole("list", { name: "KPIs" });
    expect(grid.getAttribute("data-variant")).toBe("compact");
    expect(within(grid).getAllByRole("listitem")).toHaveLength(3);
    expect(within(grid).getByText("Expiradas / Inactivas")).toBeTruthy();
  });

  it("keeps decorative icons out of the accessibility tree", () => {
    render(
      <StatGrid
        label="KPIs"
        items={[{ label: "Pagos por Revisar", value: 0, color: "#f59e0b", icon: <svg data-testid="kpi-icon" /> }]}
      />,
    );
    expect(screen.getByTestId("kpi-icon").parentElement?.getAttribute("aria-hidden")).toBe("true");
  });
});
