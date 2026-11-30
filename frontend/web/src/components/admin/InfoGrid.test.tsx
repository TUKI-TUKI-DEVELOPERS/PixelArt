import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import InfoGrid from "./InfoGrid";

describe("InfoGrid", () => {
  afterEach(cleanup);

  it("pairs every label with its value in a description list, in order", () => {
    const { container } = render(
      <InfoGrid
        items={[
          { label: "Cliente", value: "Ana Cliente" },
          { label: "Correo", value: <a href="mailto:ana@example.com">ana@example.com</a> },
          { label: "Dirección", value: "Av. Ejército 123, Arequipa", full: true },
        ]}
      />,
    );

    const list = container.querySelector("dl");
    expect(list).toBeTruthy();
    const pairs = Array.from(list!.children).map((item) => [
      item.querySelector("dt")?.textContent,
      item.querySelector("dd")?.textContent,
    ]);
    expect(pairs).toEqual([
      ["Cliente", "Ana Cliente"],
      ["Correo", "ana@example.com"],
      ["Dirección", "Av. Ejército 123, Arequipa"],
    ]);
  });

  it("lets an item span the full width", () => {
    const { container } = render(
      <InfoGrid items={[{ label: "Cliente", value: "Ana" }, { label: "Notas", value: "Texto largo", full: true }]} />,
    );

    const [first, second] = Array.from(container.querySelector("dl")!.children);
    expect(first.hasAttribute("data-full")).toBe(false);
    expect(second.hasAttribute("data-full")).toBe(true);
  });

  it("can span the full width on mobile only", () => {
    const { container } = render(
      <InfoGrid items={[{ label: "Email", value: "ana@example.com", full: "mobile" }, { label: "Total", value: "S/ 150.00" }]} />,
    );

    const [email, total] = Array.from(container.querySelector("dl")!.children);
    expect(email.getAttribute("data-full")).toBe("mobile");
    expect(total.hasAttribute("data-full")).toBe(false);
  });

  it("accepts a minimum column width for the auto-fit grid", () => {
    const { container } = render(<InfoGrid minColumnWidth={220} items={[{ label: "Cliente", value: "Ana" }]} />);
    expect((container.querySelector("dl") as HTMLElement).style.getPropertyValue("--info-min")).toBe("220px");
  });
});
