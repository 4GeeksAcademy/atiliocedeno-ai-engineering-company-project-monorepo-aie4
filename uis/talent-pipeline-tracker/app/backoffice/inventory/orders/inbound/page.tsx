import { headers } from "next/headers";
import { orderSupplyParam } from "../../../../../lib/inventory-order";
import InventoryOrderForm from "../order-form";

export async function generateMetadata() {
  const en = (await headers()).get("x-healthcore-language") === "en";
  return { title: en ? "HealthCore Digital | Register inbound delivery" : "HealthCore Digital | Registrar entrada de suministros" };
}

export default async function InboundOrderPage({ searchParams }: {
  searchParams: Promise<{ supply_id?: string | string[] }>;
}) {
  const supplyId = orderSupplyParam((await searchParams).supply_id);
  return <InventoryOrderForm direction="inbound" key={supplyId} initialSupplyId={supplyId} />;
}
