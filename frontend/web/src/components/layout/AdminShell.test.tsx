import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const navigation = vi.hoisted(() => ({ pathname: "/admin", push: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ push: navigation.push }),
}));

import AdminShell from "./AdminShell";
import AdminSearchBar from "./AdminSearchBar";
import { AdminNavProvider } from "./AdminNavContext";

type ApiFixtures = {
  demos?: unknown[];
  orders?: unknown[];
  customRequests?: unknown[];
};

const NAV_LABELS = [
  "Dashboard",
  "Solicitudes Demo",
  "Solicitudes Photobooks",
  "Photobooks a medida",
  "Órdenes",
  "Feedback",
  "Promociones",
];

function json(data: unknown) {
  return new Response(JSON.stringify(data), { status: 200 });
}

function stubAdminApi({ demos = [], orders = [], customRequests = [] }: ApiFixtures = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/admin-api/demo/requests") return json(demos);
    if (url === "/admin-api/orders") return json(orders);
    if (url === "/admin-api/photobook/custom-requests") return json(customRequests);
    return json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function flushAsync() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function shellTree() {
  return (
    <AdminShell>
      <p>Contenido</p>
    </AdminShell>
  );
}

async function renderShell() {
  const utils = render(shellTree());
  await flushAsync();
  return utils;
}

function openMenu() {
  const menuButton = screen.getByRole("button", { name: "Abrir menú" });
  fireEvent.click(menuButton);
  return { menuButton, dialog: screen.getByRole("dialog", { name: "Menú" }) };
}

describe("AdminShell", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    navigation.pathname = "/admin";
    document.documentElement.style.overflow = "";
  });

  describe("navigation drawer (mobile)", () => {
    it("opens a modal menu from the hamburger button and moves focus into it", async () => {
      stubAdminApi();
      await renderShell();

      const menuButton = screen.getByRole("button", { name: "Abrir menú" });
      expect(menuButton.getAttribute("aria-expanded")).toBe("false");

      fireEvent.click(menuButton);

      const dialog = screen.getByRole("dialog", { name: "Menú" });
      expect(menuButton.getAttribute("aria-expanded")).toBe("true");
      expect(dialog.getAttribute("aria-modal")).toBe("true");
      expect(menuButton.getAttribute("aria-controls")).toBe(dialog.id);
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(document.documentElement.style.overflow).toBe("hidden");
    });

    it("lists every section with its pending count, the admin email and logout", async () => {
      stubAdminApi({ customRequests: [{ id: 41, status: "PENDING_REVIEW" }] });
      await renderShell();

      const { dialog } = openMenu();

      for (const label of NAV_LABELS) {
        expect(within(dialog).getByRole("link", { name: new RegExp(`^${label}`) })).toBeTruthy();
      }
      expect(within(dialog).getByRole("link", { name: /Photobooks a medida 1/ })).toBeTruthy();
      expect(within(dialog).getByText("admin@pixelart.local")).toBeTruthy();
      expect(within(dialog).getByRole("button", { name: "Cerrar sesión" })).toBeTruthy();
    });

    it("closes on Escape, unlocks scrolling and returns focus to the hamburger button", async () => {
      stubAdminApi();
      await renderShell();
      const { menuButton } = openMenu();

      fireEvent.keyDown(document, { key: "Escape" });

      expect(screen.queryByRole("dialog", { name: "Menú" })).toBeNull();
      expect(menuButton.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(menuButton);
      expect(document.documentElement.style.overflow).toBe("");
    });

    it("closes when the backdrop is clicked", async () => {
      stubAdminApi();
      await renderShell();
      openMenu();

      fireEvent.click(screen.getByTestId("admin-nav-backdrop"));

      expect(screen.queryByRole("dialog", { name: "Menú" })).toBeNull();
    });

    it("closes with the close button", async () => {
      stubAdminApi();
      await renderShell();
      const { dialog } = openMenu();

      fireEvent.click(within(dialog).getByRole("button", { name: "Cerrar menú" }));

      expect(screen.queryByRole("dialog", { name: "Menú" })).toBeNull();
    });

    it("closes when the route changes", async () => {
      stubAdminApi();
      const { rerender } = await renderShell();
      openMenu();

      navigation.pathname = "/admin/ordenes";
      rerender(shellTree());
      await flushAsync();

      expect(screen.queryByRole("dialog", { name: "Menú" })).toBeNull();
    });

    it("closes when a section is chosen, even the current one", async () => {
      stubAdminApi();
      await renderShell();
      const { dialog } = openMenu();
      const link = within(dialog).getByRole("link", { name: /^Dashboard/ });
      // jsdom cannot perform real navigations; the close must not depend on one.
      link.addEventListener("click", (event) => event.preventDefault());

      fireEvent.click(link);

      expect(screen.queryByRole("dialog", { name: "Menú" })).toBeNull();
    });

    it("keeps keyboard focus inside the open drawer", async () => {
      stubAdminApi();
      await renderShell();
      const { dialog } = openMenu();
      const closeButton = within(dialog).getByRole("button", { name: "Cerrar menú" });
      const logoutButton = within(dialog).getByRole("button", { name: "Cerrar sesión" });

      logoutButton.focus();
      fireEvent.keyDown(logoutButton, { key: "Tab" });
      expect(document.activeElement).toBe(closeButton);

      fireEvent.keyDown(closeButton, { key: "Tab", shiftKey: true });
      expect(document.activeElement).toBe(logoutButton);
    });
  });

  describe("pending indicator", () => {
    it("shows a red dot on the hamburger button when any count is pending", async () => {
      const fetchMock = stubAdminApi({ demos: [{ id: 1, status: "RECEIVED" }] });
      render(shellTree());

      const menuButton = screen.getByRole("button", { name: "Abrir menú" });
      expect(await within(menuButton).findByTestId("nav-pending-dot")).toBeTruthy();
      expect(fetchMock).toHaveBeenCalledWith("/admin-api/demo/requests");
      expect(fetchMock).toHaveBeenCalledWith("/admin-api/orders");
      expect(fetchMock).toHaveBeenCalledWith("/admin-api/photobook/custom-requests");
    });

    it("shows no dot when nothing is pending", async () => {
      stubAdminApi({ demos: [{ id: 1, status: "PROPOSALS_SENT" }] });
      await renderShell();

      expect(screen.queryByTestId("nav-pending-dot")).toBeNull();
    });
  });

  describe("search (mobile)", () => {
    it("enters search mode with a focused input and leaves it with the back button", async () => {
      stubAdminApi();
      await renderShell();
      const searchButton = screen.getByRole("button", { name: "Buscar" });

      fireEvent.click(searchButton);
      await flushAsync();

      const input = screen.getByPlaceholderText("Buscar cliente, email, #orden… (⌘K)");
      expect(document.activeElement).toBe(input);

      fireEvent.click(screen.getByRole("button", { name: "Cerrar búsqueda" }));

      expect(screen.queryByRole("button", { name: "Cerrar búsqueda" })).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Buscar" }));
    });

    it("shows orders and demo requests grouped, and navigates to the chosen result", async () => {
      stubAdminApi({
        orders: [
          { id: 9, customerFullName: "Fernando Paye", customerEmail: "fer@example.com", status: "AWAITING_PAYMENT_PROOF", channel: "PHOTOBOOK" },
          { id: 13, customerFullName: "Fernando Ríos", customerEmail: "rios@example.com", status: "CONFIGURING_PHOTOBOOK", channel: "PHOTOBOOK" },
        ],
        demos: [{ id: 6, customerFullName: "Fernanda Ruiz", customerEmail: "fernanda@example.com", status: "PROPOSALS_SENT" }],
      });
      const { container } = await renderShell();

      fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
      await flushAsync();
      fireEvent.change(screen.getByPlaceholderText("Buscar cliente, email, #orden… (⌘K)"), { target: { value: "fern" } });

      const header = container.querySelector("header") as HTMLElement;
      expect(within(header).getByText("Órdenes")).toBeTruthy();
      expect(within(header).getByText("Solicitudes")).toBeTruthy();
      expect(within(header).getByText("Esperando Pago")).toBeTruthy();
      expect(within(header).getByText("Configurando photobook")).toBeTruthy();

      fireEvent.click(within(header).getByRole("button", { name: /Fernando Paye/ }));

      expect(navigation.push).toHaveBeenCalledWith("/admin/ordenes/9");
      expect(screen.queryByRole("button", { name: "Cerrar búsqueda" })).toBeNull();
    });
  });

  describe("page title", () => {
    it.each([
      ["/admin", "Dashboard"],
      ["/admin/ordenes/3", "Órdenes"],
      ["/admin/photobooks/proyectos", "Photobooks"],
      ["/admin/photobooks/a-medida", "Photobooks a medida"],
      ["/admin/photobooks/a-medida/7", "Photobooks a medida"],
    ])("labels %s as %s", (pathname, label) => {
      stubAdminApi();
      navigation.pathname = pathname;

      render(
        <AdminNavProvider>
          <AdminSearchBar />
        </AdminNavProvider>,
      );

      expect(screen.getByText(label)).toBeTruthy();
      if (label !== "Dashboard") expect(screen.queryByText("Dashboard")).toBeNull();
    });
  });

  describe("sidebar rail (tablet) and collapsed sidebar (desktop)", () => {
    it("gives every rail link an accessible name and a tooltip, also when collapsed", async () => {
      stubAdminApi({ customRequests: [{ id: 41, status: "PENDING_REVIEW" }] });
      await renderShell();
      const nav = screen.getByRole("navigation", { name: "Navegación principal" });

      fireEvent.click(screen.getByRole("button", { name: "Contraer navegación" }));

      for (const label of NAV_LABELS) {
        const link = within(nav).getByRole("link", { name: new RegExp(`^${label}`) });
        expect(link.getAttribute("title")).toBe(label);
      }
      expect(within(nav).getByRole("link", { name: /Photobooks a medida 1/ })).toBeTruthy();
      expect(within(nav).getByRole("link", { name: /^Dashboard/ }).getAttribute("aria-current")).toBe("page");
    });

    it("expands the rail into the overlay menu and collapses it on Escape", async () => {
      stubAdminApi();
      await renderShell();
      const expandButton = screen.getByRole("button", { name: "Expandir menú" });

      fireEvent.click(expandButton);

      const dialog = screen.getByRole("dialog", { name: "Menú" });
      expect(expandButton.getAttribute("aria-expanded")).toBe("true");
      expect(expandButton.getAttribute("aria-controls")).toBe(dialog.id);

      fireEvent.keyDown(document, { key: "Escape" });

      expect(screen.queryByRole("dialog", { name: "Menú" })).toBeNull();
      expect(document.activeElement).toBe(expandButton);
    });
  });
});
