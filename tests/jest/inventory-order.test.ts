import { describe, expect, test } from "@jest/globals";
import {
  exceedsInventoryStock, inventoryClinicIds, inventoryConsumptionType, inventoryQuantity, orderSupplyParam,
} from "../../uis/talent-pipeline-tracker/lib/inventory-order";

describe("inventory order constraints", () => {
  test.each([
    [100, "30", true],
    [100, "100", true],
    [100, "101", false],
    [70, "80", false],
    [0, "1", false],
    [50, "0", false],
    [50, "-1", false],
  ])("stock %i and requested quantity %s", (stock, input, allowed) => {
    const quantity = inventoryQuantity(input);
    expect(quantity !== undefined && !exceedsInventoryStock(quantity, stock)).toBe(allowed);
  });

  test.each(["", " ", "1.5", "1e2", "2147483648"])("rejects invalid quantities %j", value => {
    expect(inventoryQuantity(value)).toBeUndefined();
  });

  test("uses the backend quantity limit and numbered clinics", () => {
    expect(inventoryQuantity("2147483647")).toBe(2_147_483_647);
    expect(inventoryClinicIds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  test("accepts both backend reasons and rejects unknown values", () => {
    expect(inventoryConsumptionType("clinical_use")).toBe("clinical_use");
    expect(inventoryConsumptionType("expiry_waste")).toBe("expiry_waste");
    expect(inventoryConsumptionType("damaged")).toBeUndefined();
  });

  test("separates manual selection, valid deep links and invalid input", () => {
    expect(orderSupplyParam()).toBe("");
    expect(orderSupplyParam("1")).toBe("1");
    for (const value of ["", "0", "-2", "1.5", " 1 ", ["1", "2"]]) {
      expect(orderSupplyParam(value)).toBe("invalid");
    }
  });
});
