import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

vi.mock("next/link", () => ({ default: (props: React.ComponentProps<"a">) => <a {...props} /> }));
import DashboardPage from "./page";

const orders = [
  { id: 13, channel: "PHOTOBOOK", status: "CONFIGURING_PHOTOBOOK", customerFullName: "Neals Paye", totalAmountCents: 0, createdAt: "2026-11-20T12:00:00.000Z" },
  { id: 7, channel: "CUSTOM_BOOK", status: "AWAITING_PAYMENT_PROOF", customerFullName: "Fernando Paye", totalAmountCents: 13000, createdAt: "2026-11-10T12:00:00.000Z" },
];

describe("admin dashboard", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("shows the four KPIs with their full titles", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
    render(<DashboardPage />);

    const tiles = within(screen.getByRole("list", { name: "Indicadores" })).getAllByRole("listitem");
    const titles = ["Solicitudes Pendientes", "Órdenes Activas", "Pagos por Revisar", "Feedback Promedio"];
    expect(tiles).toHaveLength(titles.length);
    titles.forEach((title, index) => expect(within(tiles[index]).getByText(title)).toBeTruthy());
  });

  it("lists recent orders as rows that link to each order", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => Response.json(String(input).endsWith("/orders") ? orders : [])));
    render(<DashboardPage />);

    const rows = within(await screen.findByRole("list", { name: "Órdenes recientes" })).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    const first = within(rows[0]);
    expect(first.getByRole("link", { name: "Ver orden #13" }).getAttribute("href")).toBe("/admin/ordenes/13");
    expect(first.getByText("#13 · Neals Paye")).toBeTruthy();
    expect(first.getByText("Photo")).toBeTruthy();
    expect(first.getByText("Configurando photobook")).toBeTruthy();
    expect(first.getByText("S/ 0.00")).toBeTruthy();
    expect(within(rows[1]).getByText("Libro")).toBeTruthy();
  });
});
