"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLanguage } from "../../../components/language-context";
import { clearAccessToken, getAccessToken, isUnauthorized } from "../../../auth/session";
import { listInventoryProducts, type InventoryCategory, type InventoryProduct, type InventoryUnit } from "../../../../lib/inventory";
import { getStockStatus } from "../../../../lib/inventory-stock";
import "../../backoffice.css";
import "./products.css";

type DirectoryState = "loading" | "ready" | "error";

const CATEGORY_LABELS: Record<InventoryCategory, { en: string; es: string }> = {
  ppe: { en: "PPE", es: "Protección personal" },
  wound_care: { en: "Wound care", es: "Cuidado de heridas" },
  diagnostics: { en: "Diagnostics", es: "Diagnóstico" },
  medications: { en: "Medications", es: "Medicamentos" },
  consumables: { en: "Consumables", es: "Consumibles" },
};

const UNIT_LABELS: Record<InventoryUnit, { en: string; es: string }> = {
  box: { en: "Box", es: "Caja" },
  unit: { en: "Unit", es: "Unidad" },
  pack: { en: "Pack", es: "Paquete" },
  vial: { en: "Vial", es: "Vial" },
};

export default function ProductsDirectory() {
  const { language } = useLanguage();
  const isEn = language === "en";
  const router = useRouter();
  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [state, setState] = useState<DirectoryState>("loading");
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const loadProducts = useCallback(async (signal: AbortSignal) => {
    if (!getAccessToken()) {
      clearAccessToken();
      router.replace("/login?next=%2Fbackoffice%2Finventory%2Fproducts");
      return;
    }

    setState("loading");
    setError("");
    try {
      const result = await listInventoryProducts(signal);
      if (!Array.isArray(result)) throw new Error(isEn ? "The inventory response is invalid." : "La respuesta del inventario no es válida.");
      setProducts(result);
      setState("ready");
    } catch (cause) {
      if (signal.aborted) return;
      if (isUnauthorized(cause)) {
        clearAccessToken();
        router.replace("/login?next=%2Fbackoffice%2Finventory%2Fproducts");
        return;
      }
      setProducts([]);
      setError(cause instanceof Error ? cause.message : (isEn ? "Unable to load medical supplies." : "No se pudieron cargar los suministros médicos."));
      setState("error");
    }
  }, [isEn, router]);

  useEffect(() => {
    const controller = new AbortController();
    void loadProducts(controller.signal);
    return () => controller.abort();
  }, [loadProducts, reloadKey]);

  return <div className="backoffice-shell inventory-products-shell">
    <main className="main-content">
      <header className="topbar">
        <div><span className="eyebrow">HealthCore Digital</span><span className="breadcrumb"> / {isEn ? "Inventory" : "Inventario"}</span></div>
        <div className="topbar-actions"><span className="secure-label">◈ {isEn ? "Secure internal view" : "Vista interna segura"}</span><span className="avatar" aria-hidden="true">HC</span></div>
      </header>
      <div className="content-wrap">
        <section className="welcome inventory-products-heading" aria-labelledby="inventory-products-title">
          <div><p className="eyebrow accent">{isEn ? "Medical inventory" : "Inventario médico"}</p><h1 id="inventory-products-title">{isEn ? "Medical supplies" : "Suministros médicos"}</h1><p className="intro">{isEn ? "Review current supplies and stock across HealthCore clinics." : "Consulta los suministros y las existencias actuales de las clínicas HealthCore."}</p></div>
          <span className="inventory-products-count" aria-live="polite">{state === "ready" ? `${products.length} ${isEn ? (products.length === 1 ? "product" : "products") : (products.length === 1 ? "producto" : "productos")}` : ""}</span>
        </section>

        <section className="panel inventory-products-panel" aria-labelledby="inventory-directory-title" aria-busy={state === "loading"}>
          <div className="panel-heading"><div><p className="eyebrow">{isEn ? "Catalog" : "Catálogo"}</p><h2 id="inventory-directory-title">{isEn ? "Registered supplies" : "Suministros registrados"}</h2></div></div>
          {state === "loading" && <div className="inventory-feedback" role="status" aria-live="polite"><span className="inventory-spinner" aria-hidden="true" />{isEn ? "Loading medical supplies…" : "Cargando suministros médicos…"}</div>}
          {state === "error" && <div className="inventory-feedback inventory-feedback-error" role="alert"><p>{error}</p><button type="button" className="button-primary" onClick={() => setReloadKey((value) => value + 1)}>{isEn ? "Retry" : "Reintentar"}</button></div>}
          {state === "ready" && products.length === 0 && <p className="inventory-feedback" role="status">{isEn ? "No medical supplies are registered." : "No hay suministros médicos registrados."}</p>}
          {state === "ready" && products.length > 0 && <div className="inventory-table-wrap">
            <table className="inventory-table">
              <caption className="sr-only">{isEn ? "Registered medical supplies and current stock" : "Suministros médicos registrados y stock actual"}</caption>
              <thead><tr><th scope="col">{isEn ? "Supply" : "Suministro"}</th><th scope="col">SKU</th><th scope="col">{isEn ? "Category" : "Categoría"}</th><th scope="col">{isEn ? "Unit" : "Unidad"}</th><th scope="col">{isEn ? "Country" : "País"}</th><th scope="col">{isEn ? "Current stock" : "Stock actual"}</th><th scope="col"><span className="sr-only">{isEn ? "Actions" : "Acciones"}</span></th></tr></thead>
              <tbody>{products.map((product) => {
                const stockStatus = getStockStatus(product.current_stock);
                const inboundHref = `/backoffice/inventory/orders/inbound?supply_id=${encodeURIComponent(String(product.id))}`;
                const outboundHref = `/backoffice/inventory/orders/outbound?supply_id=${encodeURIComponent(String(product.id))}`;
                return <tr key={product.id}>
                  <th scope="row" className="inventory-product-name">{product.name}</th>
                  <td><code>{product.sku}</code></td>
                  <td>{CATEGORY_LABELS[product.category][language]}</td>
                  <td>{UNIT_LABELS[product.unit][language]}</td>
                  <td>{product.country === "US" ? (isEn ? "United States" : "Estados Unidos") : (isEn ? "United Kingdom" : "Reino Unido")}</td>
                  <td><span className="inventory-stock-number">{product.current_stock}</span><span className={`inventory-stock-status inventory-stock-${stockStatus.className}`}>{stockStatus.label[language]}</span></td>
                  <td><div className="inventory-row-actions"><Link className="inventory-action-link" href={inboundHref}>{isEn ? "Inbound" : "Entrada"}</Link><Link className="inventory-action-link inventory-action-outbound" href={outboundHref}>{isEn ? "Outbound" : "Salida"}</Link></div></td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
        </section>
      </div>
      <footer>{isEn ? "HealthCore Digital · Medical inventory" : "HealthCore Digital · Inventario médico"}<span>{isEn ? "Stock levels are provided by the HealthCore API" : "El stock se consulta desde la API de HealthCore"}</span></footer>
    </main>
  </div>;
}
