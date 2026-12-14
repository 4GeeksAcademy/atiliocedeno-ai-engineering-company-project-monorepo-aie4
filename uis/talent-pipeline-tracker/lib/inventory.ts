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

const CATEGORIES = ["ppe", "wound_care", "diagnostics", "medications", "consumables"] as const;
const UNITS = ["box", "unit", "pack", "vial"] as const;
const COUNTRIES = ["US", "UK"] as const;

export type InventoryCategory = typeof CATEGORIES[number];
export type InventoryUnit = typeof UNITS[number];
export type InventoryCountry = typeof COUNTRIES[number];
export type InventoryConsumptionType = "clinical_use" | "expiry_waste";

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

export type InventoryProduct = InventoryProductInput & {
  id: number;
  current_stock: number;
};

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

function isInventoryProduct(value: unknown): value is InventoryProduct {
  if (typeof value !== "object" || value === null) return false;
  const product = value as Partial<InventoryProduct>;
  return typeof product.id === "number" && Number.isSafeInteger(product.id) && product.id > 0
    && nonEmpty(product.name) && nonEmpty(product.sku)
    && includesValue(CATEGORIES, product.category) && includesValue(UNITS, product.unit)
    && includesValue(COUNTRIES, product.country)
    && typeof product.current_stock === "number" && Number.isSafeInteger(product.current_stock)
    && product.current_stock >= 0;
}

function invalidCatalog(): ApiError {
  const en = typeof document !== "undefined" && document.documentElement.lang === "en";
  return new ApiError(502, "invalid_inventory", en
    ? "The inventory response is invalid." : "La respuesta del inventario no es válida.");
}

/** Returns all products with their currently available stock. */
export async function listInventoryProducts(signal?: AbortSignal): Promise<InventoryProduct[]> {
  const products = await inventoryRequest<unknown>("/inventory/products", { signal });
  if (!Array.isArray(products) || !products.every(isInventoryProduct)
    || new Set(products.map(product => product.id)).size !== products.length) throw invalidCatalog();
  return products;
}

/** Returns one product and its current stock. */
export async function getInventoryProduct(id: number, signal?: AbortSignal): Promise<InventoryProduct> {
  const product = await inventoryRequest<unknown>(`/inventory/products/${id}`, { signal });
  if (!isInventoryProduct(product) || product.id !== id) throw invalidCatalog();
  return product;
}

/** Creates a product with no initial stock. */
export function createInventoryProduct(
  product: InventoryProductInput,
  signal?: AbortSignal,
): Promise<InventoryProduct> {
  return inventoryRequest<InventoryProduct>("/inventory/products", {
    method: "POST",
    body: product,
    signal,
  });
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
