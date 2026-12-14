import { describe, expect, test } from "@jest/globals";
import { getStockStatus } from "../../uis/talent-pipeline-tracker/lib/inventory-stock";

describe("medical inventory stock status", () => {
  test("marks zero stock as out of stock", () => {
    expect(getStockStatus(0)).toEqual({
      label: { en: "Out of stock", es: "Agotado" },
      className: "out",
    });
  });

  test.each([1, 10])( "marks %i units as low stock", (stock) => {
    expect(getStockStatus(stock).className).toBe("low");
  });

  test("marks stock above ten as available", () => {
    expect(getStockStatus(11)).toEqual({
      label: { en: "Available", es: "Disponible" },
      className: "available",
    });
  });
});