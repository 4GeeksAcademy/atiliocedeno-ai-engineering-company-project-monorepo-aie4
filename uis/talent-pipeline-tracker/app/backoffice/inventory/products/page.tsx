import { headers } from "next/headers";
import ProductsDirectory from "./products-directory";

export async function generateMetadata() {
  const language = (await headers()).get("x-healthcore-language");
  return language === "en"
    ? { title: "HealthCore Digital | Medical supplies", description: "Protected medical supplies inventory." }
    : { title: "HealthCore Digital | Suministros médicos", description: "Inventario protegido de suministros médicos." };
}

export default function InventoryProductsPage() {
  return <ProductsDirectory />;
}
