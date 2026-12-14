import type { InventoryConsumptionType, InventoryMovementInput } from "./inventory";

// Inventory's ClinicId schema accepts exactly 1–12. Incident CSV clinic codes use a different contract.
export const inventoryClinicIds = Array.from({ length: 12 }, (_, index) => index + 1);
export const maxInventoryQuantity = 2_147_483_647;

export type MovementDraft = { [Field in keyof InventoryMovementInput]: string };

export function inventoryQuantity(value: string): number | undefined {
  const number = Number(value);
  return /^\d+$/.test(value) && number > 0 && number <= maxInventoryQuantity ? number : undefined;
}

export function orderSupplyParam(value?: string | string[]): string {
  if (value === undefined) return "";
  return typeof value === "string" && /^[1-9]\d*$/.test(value) ? value : "invalid";
}

export function inventoryConsumptionType(value: string): InventoryConsumptionType | undefined {
  return value === "clinical_use" || value === "expiry_waste" ? value : undefined;
}

export function exceedsInventoryStock(quantity: number | undefined, stock: number): boolean {
  return quantity !== undefined && quantity > stock;
}
