export type StockStatus = {
  label: { en: string; es: string };
  className: "out" | "low" | "available";
};

/** Stock thresholds: 0 is out, 1–10 is low, and >10 is available. */
export function getStockStatus(currentStock: number): StockStatus {
  if (currentStock === 0) return { label: { en: "Out of stock", es: "Agotado" }, className: "out" };
  if (currentStock <= 10) return { label: { en: "Low stock", es: "Stock bajo" }, className: "low" };
  return { label: { en: "Available", es: "Disponible" }, className: "available" };
}
