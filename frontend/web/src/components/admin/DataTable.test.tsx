import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import DataTable, { ShowBelow, type DataTableColumn } from "./DataTable";

type Customer = { id: number; name: string; email: string; status: string };

const ROWS: Customer[] = [
  { id: 1, name: "Ana Cliente", email: "ana@example.com", status: "Activo" },
  { id: 2, name: "Luis Cliente", email: "luis@example.com", status: "Inactivo" },
];

function columns(onEdit: (row: Customer) => void = () => {}): DataTableColumn<Customer>[] {
  return [
    { key: "id", header: "#", cell: (row) => row.id },
    { key: "name", header: "Cliente", cell: (row) => row.name },
    { key: "status", header: "Estado", cell: (row) => row.status, hideBelow: "desktop" },
    {
      key: "actions",
      header: "",
      cell: (row) => <button type="button" onClick={() => onEdit(row)}>Editar</button>,
    },
  ];
}

describe("DataTable", () => {
  afterEach(cleanup);

  it("renders a labelled table with a header row and one row per item", () => {
    render(
      <DataTable
        label="Clientes"
        columns={columns()}
        rows={ROWS}
        rowKey={(row) => row.id}
        card={(row) => ({ title: row.name })}
      />,
    );

    const table = screen.getByRole("table", { name: "Clientes" });
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["#", "Cliente", "Estado", ""]);
    expect(within(table).getAllByRole("row")).toHaveLength(ROWS.length + 1);
    expect(within(table).getByText("Luis Cliente")).toBeTruthy();
  });

  it("renders one card per row with its label, badge, title, subtitle and amount", () => {
    render(
      <DataTable
        label="Clientes"
        columns={columns()}
        rows={ROWS}
        rowKey={(row) => row.id}
        card={(row) => ({
          label: `#${row.id}`,
          badge: <span>{row.status}</span>,
          title: row.name,
          subtitle: row.email,
          amount: "S/ 90.00",
        })}
      />,
    );

    const cards = within(screen.getByRole("list", { name: "Clientes" })).getAllByRole("listitem");
    expect(cards).toHaveLength(ROWS.length);
    const first = within(cards[0]);
    expect(first.getByText("#1")).toBeTruthy();
    expect(first.getByText("Activo")).toBeTruthy();
    expect(first.getByText("Ana Cliente")).toBeTruthy();
    expect(first.getByText("ana@example.com")).toBeTruthy();
    expect(first.getByText("S/ 90.00")).toBeTruthy();
  });

  it("exposes card actions as real buttons with accessible names", () => {
    const onEdit = vi.fn();
    render(
      <DataTable
        label="Clientes"
        columns={columns(onEdit)}
        rows={ROWS}
        rowKey={(row) => row.id}
        card={(row) => ({
          title: row.name,
          actions: <button type="button" onClick={() => onEdit(row)}>Editar</button>,
        })}
      />,
    );

    const secondCard = within(screen.getByRole("list", { name: "Clientes" })).getAllByRole("listitem")[1];
    fireEvent.click(within(secondCard).getByRole("button", { name: "Editar" }));
    expect(onEdit).toHaveBeenCalledWith(ROWS[1]);
  });

  it("turns the whole card into a link when rowHref is given", () => {
    render(
      <DataTable
        label="Clientes"
        columns={columns()}
        rows={ROWS}
        rowKey={(row) => row.id}
        rowHref={(row) => `/admin/clientes/${row.id}`}
        rowLabel={(row) => `Ver cliente #${row.id}`}
        card={(row) => ({ title: row.name })}
      />,
    );

    const cards = within(screen.getByRole("list", { name: "Clientes" })).getAllByRole("listitem");
    const link = within(cards[0]).getByRole("link", { name: "Ver cliente #1" });
    expect(link.getAttribute("href")).toBe("/admin/clientes/1");
    expect(within(link).getByText("Ana Cliente")).toBeTruthy();
  });

  it("keeps cards without rowHref free of links", () => {
    render(
      <DataTable
        label="Clientes"
        columns={columns()}
        rows={ROWS}
        rowKey={(row) => row.id}
        card={(row) => ({ title: row.name })}
      />,
    );

    expect(within(screen.getByRole("list", { name: "Clientes" })).queryByRole("link")).toBeNull();
  });

  it("marks low-priority header and body cells with their hideBelow breakpoint", () => {
    render(
      <DataTable
        label="Clientes"
        columns={columns()}
        rows={ROWS}
        rowKey={(row) => row.id}
        card={(row) => ({ title: row.name })}
      />,
    );

    const table = screen.getByRole("table", { name: "Clientes" });
    const statusHeader = within(table).getByRole("columnheader", { name: "Estado" });
    expect(statusHeader.getAttribute("data-hide-below")).toBe("desktop");
    expect(within(table).getByText("Inactivo").closest("td")?.getAttribute("data-hide-below")).toBe("desktop");
    expect(within(table).getByRole("columnheader", { name: "Cliente" }).hasAttribute("data-hide-below")).toBe(false);
  });

  it("renders a busy skeleton instead of rows while loading", () => {
    render(
      <DataTable
        label="Clientes"
        columns={columns()}
        rows={[]}
        rowKey={(row) => row.id}
        card={(row) => ({ title: row.name })}
        loading
        skeletonRows={3}
      />,
    );

    const table = screen.getByRole("table", { name: "Clientes" });
    expect(table.getAttribute("aria-busy")).toBe("true");
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull();
  });

  it("applies a row style to both the table row and its card", () => {
    render(
      <DataTable
        label="Clientes"
        columns={columns()}
        rows={ROWS}
        rowKey={(row) => row.id}
        rowStyle={(row) => (row.id === 2 ? { background: "rgb(254, 252, 232)" } : undefined)}
        card={(row) => ({ title: row.name })}
      />,
    );

    const table = screen.getByRole("table", { name: "Clientes" });
    expect((within(table).getByText("Luis Cliente").closest("tr") as HTMLElement).style.background).toBe("rgb(254, 252, 232)");
    const secondCard = within(screen.getByRole("list", { name: "Clientes" })).getAllByRole("listitem")[1];
    expect(secondCard.style.background).toBe("rgb(254, 252, 232)");
  });
});

describe("DataTable empty state", () => {
  afterEach(cleanup);

  it("shows the empty message inside the table and as the only card when there are no rows", () => {
    render(
      <DataTable
        label="Clientes"
        columns={columns()}
        rows={[]}
        rowKey={(row) => row.id}
        card={(row) => ({ title: row.name })}
        empty="Aún no hay clientes."
      />,
    );

    const table = screen.getByRole("table", { name: "Clientes" });
    const emptyCell = within(table).getByText("Aún no hay clientes.").closest("td");
    expect(emptyCell?.getAttribute("colspan")).toBe("4");
    const cards = within(screen.getByRole("list", { name: "Clientes" })).getAllByRole("listitem");
    expect(cards).toHaveLength(1);
    expect(cards[0].textContent).toBe("Aún no hay clientes.");
  });
});

describe("ShowBelow", () => {
  afterEach(cleanup);

  it("marks content that only shows below a breakpoint", () => {
    render(<ShowBelow breakpoint="desktop">Photo</ShowBelow>);
    expect(screen.getByText("Photo").getAttribute("data-show-below")).toBe("desktop");
  });
});
