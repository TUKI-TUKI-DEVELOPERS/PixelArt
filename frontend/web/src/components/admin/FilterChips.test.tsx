import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import FilterChips from "./FilterChips";

const ITEMS = [
  { key: "all", label: "Todas", count: 13 },
  { key: "action", label: "Acción requerida", count: 4, urgent: true },
  { key: "done", label: "Finalizadas", count: 2 },
] as const;

describe("FilterChips", () => {
  afterEach(cleanup);

  it("renders a labelled group with one pressed-state button per filter and its count", () => {
    render(<FilterChips label="Filtrar órdenes" items={[...ITEMS]} value="all" onChange={() => {}} />);

    const group = screen.getByRole("group", { name: "Filtrar órdenes" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(["Todas13", "Acción requerida4", "Finalizadas2"]);
    expect(within(group).getByRole("button", { name: /Todas/ }).getAttribute("aria-pressed")).toBe("true");
    expect(within(group).getByRole("button", { name: /Finalizadas/ }).getAttribute("aria-pressed")).toBe("false");
  });

  it("reports the clicked filter key", () => {
    const onChange = vi.fn();
    render(<FilterChips label="Filtrar órdenes" items={[...ITEMS]} value="all" onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: /Finalizadas/ }));
    expect(onChange).toHaveBeenCalledWith("done");
  });

  it("flags an urgent count only while its chip is not selected", () => {
    const { rerender } = render(<FilterChips label="Filtrar" items={[...ITEMS]} value="all" onChange={() => {}} />);
    expect(screen.getByText("4").hasAttribute("data-urgent")).toBe(true);

    rerender(<FilterChips label="Filtrar" items={[...ITEMS]} value="action" onChange={() => {}} />);
    expect(screen.getByText("4").hasAttribute("data-urgent")).toBe(false);
  });

  it("does not flag an urgent filter while its count is zero", () => {
    render(<FilterChips label="Filtrar" items={[{ key: "action", label: "Acción requerida", count: 0, urgent: true }]} value="all" onChange={() => {}} />);
    expect(screen.getByText("0").hasAttribute("data-urgent")).toBe(false);
  });

  it("omits the count badge when a filter has no count", () => {
    render(<FilterChips label="Filtrar" items={[{ key: "x", label: "Sin conteo" }]} value="x" onChange={() => {}} />);
    expect(screen.getByRole("button", { name: "Sin conteo" }).textContent).toBe("Sin conteo");
  });
});
