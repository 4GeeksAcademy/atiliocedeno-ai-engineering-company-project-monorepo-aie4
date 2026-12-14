/** Typed client for the authenticated HealthCore medical inventory API. */
import { ApiError, apiRequest, getAccessToken } from "../app/auth/session";

/** Require the session token before sending any protected inventory request. */
function inventoryRequest<T>(
  path: string,
  options: Parameters<typeof apiRequest<T>>[1] = {},
): Promise<T> {
  const token = getAccessToken();
  if (!token) {
    throw new ApiError(401, "unauthorized", "Authentication is required to access inventory.");
  }
  return apiRequest<T>(path, { ...options, token });
}

export type InventoryCategory =
  | "ppe"
  | "wound_care"
  | "diagnostics"
  | "medications"
  | "consumables";

export type InventoryUnit = "box" | "unit" | "pack" | "vial";
export type InventoryCountry = "US" | "UK";
export type InventoryConsumptionType = "clinical_use" | "expiry_waste";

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

/** Returns all products with their currently available stock. */
export function listInventoryProducts(signal?: AbortSignal): Promise<InventoryProduct[]> {
  return inventoryRequest<InventoryProduct[]>("/inventory/products", { signal });
}

/** Returns one product and its current stock. */
export function getInventoryProduct(
  id: number,
  signal?: AbortSignal,
): Promise<InventoryProduct> {
  return inventoryRequest<InventoryProduct>(`/inventory/products/${id}`, { signal });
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
