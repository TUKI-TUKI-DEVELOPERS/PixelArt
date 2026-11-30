import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/link", () => ({ default: (props: React.ComponentProps<"a">) => <a {...props} /> }));
import ProyectosPage from "./page";

type Status = "CONVERTED_TO_ORDER" | "CONFIRMED" | "DRAFT" | "CANCELLED";

let nextId = 1;
function projects(status: Status, count: number) {
  return Array.from({ length: count }, () => {
    const id = nextId++;
    return {
      id,
      customerEmail: `cliente${id}@example.com`,
      customerFullName: status === "DRAFT" ? null : `Cliente ${id}`,
      photobookThemeId: 1,
      pageCount: 30,
      calculatedTotalCents: 9000,
      status,
      createdAt: "2026-09-30T12:00:00.000Z",
    };
  });
}

function stubProjects(data: unknown[]) {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(data)));
}

function cardList() {
  return screen.getByRole("list", { name: "Proyectos photobook" });
}

describe("photobook projects list", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("opens on projects with an order and shows each filter count", async () => {
    stubProjects([...projects("CONVERTED_TO_ORDER", 3), ...projects("CONFIRMED", 1), ...projects("DRAFT", 5)]);
    render(<ProyectosPage />);

    const withOrder = await screen.findByRole("button", { name: /Con orden\s*3/ });
    expect(withOrder.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /Confirmados\s*1/ }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: /Borradores\s*5/ }).getAttribute("aria-pressed")).toBe("false");

    expect(within(cardList()).getAllByRole("listitem")).toHaveLength(3);
    expect(within(cardList()).queryByText("Borrador")).toBeNull();
    expect(screen.getByText("Mostrando 3 de 3")).toBeTruthy();
  });

  it("keeps cancelled projects reachable under their own filter", async () => {
    stubProjects([...projects("CONVERTED_TO_ORDER", 1), ...projects("CANCELLED", 2)]);
    render(<ProyectosPage />);

    fireEvent.click(await screen.findByRole("button", { name: /Cancelados\s*2/ }));

    const cards = within(cardList()).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    cards.forEach((card) => expect(within(card).getByText("Cancelado")).toBeTruthy());
  });

  it("switches to drafts when the Borradores filter is chosen", async () => {
    stubProjects([...projects("CONVERTED_TO_ORDER", 2), ...projects("DRAFT", 4)]);
    render(<ProyectosPage />);

    fireEvent.click(await screen.findByRole("button", { name: /Borradores/ }));

    const cards = within(cardList()).getAllByRole("listitem");
    expect(cards).toHaveLength(4);
    cards.forEach((card) => expect(within(card).getByText("Borrador")).toBeTruthy());
    expect(screen.getByText("Mostrando 4 de 4")).toBeTruthy();
  });

  it("renders 20 projects at a time and loads 20 more on demand", async () => {
    stubProjects(projects("CONVERTED_TO_ORDER", 45));
    render(<ProyectosPage />);

    await screen.findByText("Mostrando 20 de 45");
    expect(within(cardList()).getAllByRole("listitem")).toHaveLength(20);
    expect(within(screen.getByRole("table", { name: "Proyectos photobook" })).getAllByRole("row")).toHaveLength(21);

    fireEvent.click(screen.getByRole("button", { name: "Cargar más" }));
    expect(within(cardList()).getAllByRole("listitem")).toHaveLength(40);
    expect(screen.getByText("Mostrando 40 de 45")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cargar más" }));
    expect(within(cardList()).getAllByRole("listitem")).toHaveLength(45);
    expect(screen.getByText("Mostrando 45 de 45")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cargar más" })).toBeNull();
  });

  it("starts again from 20 when the filter changes", async () => {
    stubProjects([...projects("CONVERTED_TO_ORDER", 25), ...projects("DRAFT", 30)]);
    render(<ProyectosPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Cargar más" }));
    expect(screen.getByText("Mostrando 25 de 25")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Borradores/ }));
    expect(screen.getByText("Mostrando 20 de 30")).toBeTruthy();
  });

  it("links every project card to its detail page", async () => {
    const data = projects("CONVERTED_TO_ORDER", 2);
    stubProjects(data);
    render(<ProyectosPage />);

    await screen.findByText("Mostrando 2 de 2");
    const cards = within(cardList()).getAllByRole("listitem");
    cards.forEach((card, index) => {
      const link = within(card).getByRole("link", { name: `Ver proyecto #${data[index].id}` });
      expect(link.getAttribute("href")).toBe(`/admin/photobooks/proyectos/${data[index].id}`);
    });
    expect(within(cards[0]).getByText(`Proyecto #${data[0].id}`)).toBeTruthy();
    expect(within(cards[0]).getByText("30 páginas · 30/9/2026")).toBeTruthy();

    const table = screen.getByRole("table", { name: "Proyectos photobook" });
    expect(within(table).getAllByRole("link", { name: "Ver" }).map((link) => link.getAttribute("href"))).toEqual(
      data.map((project) => `/admin/photobooks/proyectos/${project.id}`),
    );
  });
});
