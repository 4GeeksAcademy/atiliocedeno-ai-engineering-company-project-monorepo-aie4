import { afterEach, beforeEach, describe, expect, jest, test } from "@jest/globals";
import { apiRequest } from "../../uis/talent-pipeline-tracker/app/auth/session";
import {
  createInboundOrder, createInventoryProduct, createOutboundOrder, getInventoryProduct,
  listInventoryProducts, type InventoryProductInput,
} from "../../uis/talent-pipeline-tracker/lib/inventory";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
const originalFetch = globalThis.fetch;
const originalBase = process.env.NEXT_PUBLIC_INVENTORY_API_URL;
const fetchMock = jest.fn<typeof fetch>();
const product = { id: 7, name: "Gloves", sku: "QA-7", category: "ppe", unit: "box", country: "US", current_stock: 0 };
function reply(body: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
}

beforeEach(() => {
  delete process.env.NEXT_PUBLIC_INVENTORY_API_URL;
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    localStorage: { getItem: () => "fixture-token" },
    location: { protocol: "http:" },
  } });
  Object.defineProperty(globalThis, "document", { configurable: true, value: { documentElement: { lang: "es" }, cookie: "" } });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalBase === undefined) delete process.env.NEXT_PUBLIC_INVENTORY_API_URL;
  else process.env.NEXT_PUBLIC_INVENTORY_API_URL = originalBase;
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
  if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
  else Reflect.deleteProperty(globalThis, "document");
});

describe("inventory API", () => {
  test.each([
    [undefined, "/api/healthcore/inventory/products"],
    ["http://localhost:8000/", "http://localhost:8000/inventory/products"],
    ["/api/healthcore/inventory/", "/api/healthcore/inventory/products"],
    ["  ", "/api/healthcore/inventory/products"],
  ])("uses the configured inventory base %s and the existing Bearer", async (base, expected) => {
    if (base !== undefined) process.env.NEXT_PUBLIC_INVENTORY_API_URL = base;
    reply([product]);
    await expect(listInventoryProducts()).resolves.toEqual([product]);
    expect(fetchMock).toHaveBeenCalledWith(expected, expect.objectContaining({
      headers: { Authorization: "Bearer fixture-token" },
    }));
  });

  test.each([
    { products: [] },
    [{ ...product, category: "unexpected" }],
    [{ ...product, country: "CA" }],
    [{ ...product, current_stock: "7" }],
    [product, product],
  ])("rejects an unexpected successful catalog %j", async body => {
    reply(body);
    await expect(listInventoryProducts()).rejects.toMatchObject({ code: "invalid_inventory" });
  });

  test("uses separate POST endpoints with only the API movement fields", async () => {
    const movement = { supply_id: 7, quantity: 2, clinic_id: 1 };
    const inbound = { ...movement, vendor_name: "Vendor" };
    const outbound = { ...movement, consumption_type: "clinical_use" } as const;
    reply({ id: 1 }, 201);
    reply({ id: 2 }, 201);
    await createInboundOrder(inbound);
    await createOutboundOrder(outbound);
    expect(fetchMock.mock.calls).toEqual([
      ["/api/healthcore/inventory/orders/inbound", expect.objectContaining({ method: "POST", body: JSON.stringify(inbound) })],
      ["/api/healthcore/inventory/orders/outbound", expect.objectContaining({ method: "POST", body: JSON.stringify(outbound) })],
    ]);
  });

  test("creates a catalog supply with the contract fields and no initial stock", async () => {
    const payload: InventoryProductInput = {
      name: "Gloves", sku: "QA-7", category: "ppe", unit: "box", country: "US",
    };
    reply(product, 201);
    await expect(createInventoryProduct(payload)).resolves.toEqual(product);
    expect(fetchMock).toHaveBeenCalledWith("/api/healthcore/inventory/products", expect.objectContaining({
      method: "POST", body: JSON.stringify(payload),
      headers: { "Content-Type": "application/json", Authorization: "Bearer fixture-token" },
    }));
  });

  test.each([{}, { ...product, sku: "OTHER-SKU" }, { ...product, current_stock: 1 }])(
    "rejects an invalid supply confirmation %j",
    async (body) => {
      const payload: InventoryProductInput = {
        name: "Gloves", sku: "QA-7", category: "ppe", unit: "box", country: "US",
      };
      reply(body, 201);
      await expect(createInventoryProduct(payload)).rejects.toMatchObject({ code: "invalid_inventory" });
    },
  );

  test("requires the detail response to belong to the selected supply", async () => {
    reply({ ...product, id: 8 });
    await expect(getInventoryProduct(7)).rejects.toMatchObject({ code: "invalid_inventory" });
  });

  test("preserves localized login feedback for the existing backend error", async () => {
    reply({ detail: "Incorrect email or password" }, 401);
    await expect(apiRequest("/auth/login")).rejects.toMatchObject({
      status: 401, message: "Correo electrónico o contraseña incorrectos.",
    });
  });

  test("uses message when detail is blank and tolerates irregular location metadata", async () => {
    reply({ detail: "", message: "Mensaje alternativo" }, 400);
    await expect(listInventoryProducts()).rejects.toMatchObject({ status: 400, message: "Mensaje alternativo" });
    reply({ detail: [{ loc: 4, msg: "Mensaje legible" }, { loc: ["body", "quantity"], msg: "Cantidad inválida" }] }, 422);
    await expect(listInventoryProducts()).rejects.toMatchObject({ status: 422, message: "Mensaje legible Cantidad inválida", fields: { quantity: "Cantidad inválida" } });
  });
});
