/** Typed client for the authenticated HealthCore medical inventory API. */
import { ApiError, apiRequest, clearAccessToken, getAccessToken, isUnauthorized } from "../app/auth/session";

export function inventoryLoginDestination(cause: unknown): string | undefined {
  if (!isUnauthorized(cause)) return undefined;
  clearAccessToken();
  const next = window.location.pathname + window.location.search;
  const params = new URLSearchParams({ next, reason: "inventory-session" });
  return `/login?${params}`;
}

/** Require the session token before sending any protected inventory request. */
function inventoryRequest<T>(
  path: string,
  options: Parameters<typeof apiRequest<T>>[1] = {},
): Promise<T> {
  const token = getAccessToken();
  if (!token) {
    throw new ApiError(401, "unauthorized", "Authentication is required to access inventory.");
  }
  const configuredBase = process.env.NEXT_PUBLIC_INVENTORY_API_URL?.trim()
    .replace(/\/+$/, "").replace(/\/inventory$/, "");
  return apiRequest<T>(path, { ...options, token, baseUrl: configuredBase || undefined });
}

export const inventoryCategories = ["ppe", "wound_care", "diagnostics", "medications", "consumables"] as const;
export const inventoryUnits = ["box", "unit", "pack", "vial"] as const;
export const inventoryCountries = ["US", "UK"] as const;

export type InventoryCategory = typeof inventoryCategories[number];
export type InventoryUnit = typeof inventoryUnits[number];
export type InventoryCountry = typeof inventoryCountries[number];
export type InventoryConsumptionType = "clinical_use" | "expiry_waste";

export const inventoryCategoryLabels = {
  ppe: { en: "PPE", es: "Protección personal" },
  wound_care: { en: "Wound care", es: "Cuidado de heridas" },
  diagnostics: { en: "Diagnostics", es: "Diagnóstico" },
  medications: { en: "Medications", es: "Medicamentos" },
  consumables: { en: "Consumables", es: "Consumibles" },
} satisfies Record<InventoryCategory, { en: string; es: string }>;

export const inventoryCountryLabels = {
  US: { en: "United States", es: "Estados Unidos" },
  UK: { en: "United Kingdom", es: "Reino Unido" },
} satisfies Record<InventoryCountry, { en: string; es: string }>;

export const inventoryUnitLabels = {
  box: { en: "Box", es: "Caja", plural: { en: "boxes", es: "cajas" } },
  unit: { en: "Unit", es: "Unidad", plural: { en: "units", es: "unidades" } },
  pack: { en: "Pack", es: "Paquete", plural: { en: "packs", es: "paquetes" } },
  vial: { en: "Vial", es: "Vial", plural: { en: "vials", es: "viales" } },
} satisfies Record<InventoryUnit, { en: string; es: string; plural: { en: string; es: string } }>;

export type InventoryProductInput = {
  name: string;
  sku: string;
  category: InventoryCategory;
  unit: InventoryUnit;
  country: InventoryCountry;
};

type InventorySupplySummary = InventoryProductInput & { id: number };
export type InventoryProduct = InventorySupplySummary & { current_stock: number };

export type InventoryMovementInput = {
  supply_id: number;
  quantity: number;
  clinic_id: number;
};

export type InboundOrderInput = InventoryMovementInput & {
  vendor_name: string;
};

export type OutboundOrderInput = InventoryMovementInput & {
  consumption_type: InventoryConsumptionType;
};

export type InventoryMovement = InventoryMovementInput & {
  id: number;
  created_at: string;
  user_uuid: string;
};

export type InboundMovement = InventoryMovement & {
  vendor_name: string;
};

export type OutboundMovement = InventoryMovement & {
  consumption_type: InventoryConsumptionType;
};

export type InboundOrder = InventoryMovement & {
  type: "inbound";
  vendor_name: string;
  supply: Omit<InventoryProduct, "current_stock">;
};

export type OutboundOrder = InventoryMovement & {
  type: "outbound";
  consumption_type: InventoryConsumptionType;
  supply: Omit<InventoryProduct, "current_stock">;
};

export type InventoryOrder = InboundOrder | OutboundOrder;

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function includesValue<T extends string>(values: readonly T[], value: unknown): value is T {
  return values.some(option => option === value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isSupplySummary(value: unknown): value is InventorySupplySummary {
  if (typeof value !== "object" || value === null) return false;
  const product = value as Partial<InventorySupplySummary>;
  return isPositiveInteger(product.id)
    && nonEmpty(product.name) && nonEmpty(product.sku)
    && includesValue(inventoryCategories, product.category) && includesValue(inventoryUnits, product.unit)
    && includesValue(inventoryCountries, product.country);
}

function isInventoryProduct(value: unknown): value is InventoryProduct {
  if (!isSupplySummary(value) || !("current_stock" in value)) return false;
  const stock = value.current_stock;
  return typeof stock === "number" && Number.isSafeInteger(stock) && stock >= 0;
}

function invalidInventoryResponse(): ApiError {
  const en = typeof document !== "undefined" && document.documentElement.lang === "en";
  return new ApiError(502, "invalid_inventory", en
    ? "The inventory response is invalid." : "La respuesta del inventario no es válida.");
}

/** Returns all products with their currently available stock. */
export async function listInventoryProducts(signal?: AbortSignal): Promise<InventoryProduct[]> {
  const products = await inventoryRequest<unknown>("/inventory/products", { signal });
  if (!Array.isArray(products) || !products.every(isInventoryProduct)
    || new Set(products.map(product => product.id)).size !== products.length) throw invalidInventoryResponse();
  return products;
}

/** Returns one product and its current stock. */
export async function getInventoryProduct(id: number, signal?: AbortSignal): Promise<InventoryProduct> {
  const product = await inventoryRequest<unknown>(`/inventory/products/${id}`, { signal });
  if (!isInventoryProduct(product) || product.id !== id) throw invalidInventoryResponse();
  return product;
}

/** Creates a product with no initial stock. */
export async function createInventoryProduct(
  product: InventoryProductInput,
  signal?: AbortSignal,
): Promise<InventoryProduct> {
  const created = await inventoryRequest<unknown>("/inventory/products", {
    method: "POST",
    body: product,
    signal,
  });
  if (!isInventoryProduct(created) || created.sku !== product.sku.trim() || created.current_stock !== 0) {
    throw invalidInventoryResponse();
  }
  return created;
}

/** Registers an inbound delivery and increases stock. */
export function createInboundOrder(
  order: InboundOrderInput,
  signal?: AbortSignal,
): Promise<InboundMovement> {
  return inventoryRequest<InboundMovement>("/inventory/orders/inbound", {
    method: "POST",
    body: order,
    signal,
  });
}

/** Registers an outbound consumption and decreases stock. */
export function createOutboundOrder(
  order: OutboundOrderInput,
  signal?: AbortSignal,
): Promise<OutboundMovement> {
  return inventoryRequest<OutboundMovement>("/inventory/orders/outbound", {
    method: "POST",
    body: order,
    signal,
  });
}

/** Returns inbound and outbound movements, newest first. */
export function listInventoryOrders(signal?: AbortSignal): Promise<InventoryOrder[]> {
  return inventoryRequest<InventoryOrder[]>("/inventory/orders", { signal });
}

/** Suggestions from the existing supplier directory. Delivery requests store the name as text. */
export async function listInventoryVendorNames(signal?: AbortSignal): Promise<string[]> {
  const suppliers = await apiRequest<unknown>("/suppliers", { signal });
  if (!Array.isArray(suppliers)) throw new ApiError(502, "invalid_suppliers", "Invalid supplier directory.");

  const names = suppliers.flatMap((supplier: unknown) => {
    if (typeof supplier !== "object" || supplier === null) return [];
    const { name, status } = supplier as { name?: unknown; status?: unknown };
    return status === "active" && nonEmpty(name) ? [name.trim()] : [];
  });
  return [...new Set(names)];
}
