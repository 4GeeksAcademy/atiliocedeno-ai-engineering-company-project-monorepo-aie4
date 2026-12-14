"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError } from "../../../auth/session";
import { useLanguage } from "../../../components/language-context";
import {
  createInboundOrder, createOutboundOrder, getInventoryProduct, inventoryLoginDestination,
  inventoryUnitLabels, listInventoryProducts, listInventoryVendorNames, type InventoryProduct,
} from "../../../../lib/inventory";
import {
  exceedsInventoryStock, inventoryClinicIds, inventoryConsumptionType, inventoryQuantity,
  maxInventoryQuantity, type MovementDraft,
} from "../../../../lib/inventory-order";
import { getStockStatus } from "../../../../lib/inventory-stock";
import "../../backoffice.css";
import "../products/products.css";
import "./orders.css";

type Draft = MovementDraft & { vendor_name: string; consumption_type: string };
type FieldName = keyof Draft;
type FieldErrors = Readonly<Partial<Record<FieldName, string>>>;
type Catalog =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; products: InventoryProduct[] };

type StockResult = { id: number; version: number } & (
  | { state: "ready"; product: InventoryProduct }
  | { state: "error"; message: string }
);
const emptyDraft: Draft = { supply_id: "", quantity: "", clinic_id: "", vendor_name: "", consumption_type: "" };
const productsPath = "/backoffice/inventory/products";

function Field({ id, label, error, children }: {
  id: FieldName;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return <div className="inventory-order-field">
    <label htmlFor={id}>{label}</label>
    {children}
    {error && <p role="alert" id={`${id}-error`}>{error}</p>}
  </div>;
}

function errorAttributes(id: FieldName, error?: string) {
  return { "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${id}-error` : undefined };
}

export default function InventoryOrderForm({ initialSupplyId, direction }: {
  initialSupplyId: string;
  direction: "inbound" | "outbound";
}) {
  const outbound = direction === "outbound";
  const { language } = useLanguage();
  const en = language === "en";
  const t = (es: string, english: string) => en ? english : es;
  const router = useRouter();
  const [catalog, setCatalog] = useState<Catalog>({ state: "loading" });
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [vendors, setVendors] = useState<string[]>([]);
  const [vendorUnavailable, setVendorUnavailable] = useState(false);
  const [stockVersion, setStockVersion] = useState(0);
  const [stockResult, setStockResult] = useState<StockResult>();
  const [draft, setDraft] = useState<Draft>({ ...emptyDraft, supply_id: initialSupplyId });
  const [attempted, setAttempted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const submitLock = useRef(false);
  const active = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    listInventoryProducts(controller.signal).then(products => {
      if (!controller.signal.aborted) setCatalog({ state: "ready", products });
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      const login = inventoryLoginDestination(cause);
      if (login) { router.replace(login); return; }
      setCatalog({ state: "error", message: cause instanceof Error ? cause.message : "" });
    });
    return () => controller.abort();
  }, [catalogVersion, router]);

  useEffect(() => {
    if (outbound) return;
    const controller = new AbortController();
    listInventoryVendorNames(controller.signal).then(names => {
      if (!controller.signal.aborted) setVendors(names);
    }).catch(() => {
      if (!controller.signal.aborted) setVendorUnavailable(true);
    });
    return () => controller.abort();
  }, [outbound]);

  const products = catalog.state === "ready" ? catalog.products : [];
  const selected = products.find(product => String(product.id) === draft.supply_id);
  const invalidLink = catalog.state === "ready" && !!draft.supply_id && !selected;
  const quantity = inventoryQuantity(draft.quantity);
  const clinicId = inventoryClinicIds.find(id => String(id) === draft.clinic_id);
  const vendor = draft.vendor_name.trim();
  const consumption = inventoryConsumptionType(draft.consumption_type);
  const stockId = outbound ? selected?.id : undefined;
  const stock = stockResult && stockResult.id === stockId && stockResult.version === stockVersion
    ? stockResult : undefined;
  const current = stock?.state === "ready" ? stock.product : undefined;
  const overStock = current !== undefined && exceedsInventoryStock(quantity, current.current_stock);

  useEffect(() => {
    if (stockId === undefined) return;
    const controller = new AbortController();
    getInventoryProduct(stockId, controller.signal).then(product => {
      if (!controller.signal.aborted) setStockResult({ id: stockId, version: stockVersion, state: "ready", product });
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      const login = inventoryLoginDestination(cause);
      if (login) { router.replace(login); return; }
      setStockResult({
        id: stockId, version: stockVersion, state: "error",
        message: cause instanceof Error ? cause.message : "",
      });
    });
    return () => controller.abort();
  }, [router, stockId, stockVersion]);

  function refreshStock() {
    setStockVersion(version => version + 1);
  }

  function edit(field: FieldName, value: string) {
    if (field === "supply_id" && outbound) {
      setDraft(current => ({ ...current, supply_id: value, quantity: "" }));
      setFieldErrors(current => ({ ...current, supply_id: undefined, quantity: undefined }));
      refreshStock();
    } else {
      setDraft(current => ({ ...current, [field]: value }));
      setFieldErrors(current => ({ ...current, [field]: undefined }));
    }
    setFormError("");
    setSuccess(false);
  }

  function reloadCatalog() {
    setCatalog({ state: "loading" });
    setCatalogVersion(version => version + 1);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;
    setAttempted(true);
    setFormError("");
    setSuccess(false);
    if (!selected || quantity === undefined || clinicId === undefined) return;
    const movement = { supply_id: selected.id, quantity, clinic_id: clinicId };
    const send = outbound
      ? consumption && current && !overStock
        ? () => createOutboundOrder({ ...movement, consumption_type: consumption }) : undefined
      : vendor ? () => createInboundOrder({ ...movement, vendor_name: vendor }) : undefined;
    if (!send) return;

    submitLock.current = true;
    setSubmitting(true);
    setFieldErrors({});
    try {
      await send();
      if (!active.current) return;
      setDraft(outbound ? { ...emptyDraft, supply_id: String(selected.id) } : emptyDraft);
      setAttempted(false);
      setSuccess(true);
      if (outbound) refreshStock();
      else reloadCatalog();
    } catch (cause) {
      if (!active.current) return;
      const login = inventoryLoginDestination(cause);
      if (login) { router.replace(login); return; }
      // The outbound endpoint uses 400 exclusively for insufficient stock, including races.
      if (outbound && cause instanceof ApiError && cause.status === 400) {
        setFieldErrors({ quantity: cause.message });
        refreshStock();
        return;
      }
      if (cause instanceof ApiError) {
        setFieldErrors(cause.fields);
        if (cause.status === 422 && Object.keys(emptyDraft).some(field => cause.fields[field])) return;
      }
      setFormError(cause instanceof Error ? cause.message
        : t("No se pudo registrar el movimiento.", "Unable to register the movement."));
    } finally {
      submitLock.current = false;
      if (active.current) setSubmitting(false);
    }
  }

  const supplyError = fieldErrors.supply_id || (invalidLink
    ? t("El suministro del enlace no está disponible. Selecciona otro.", "The linked supply is unavailable. Select another.")
    : attempted && !selected ? t("Selecciona un suministro.", "Select a medical supply.") : undefined);
  const quantityError = fieldErrors.quantity || ((attempted || draft.quantity !== "") && quantity === undefined
    ? t("Introduce una cantidad entera mayor que cero, hasta 2.147.483.647.",
      "Enter a whole number greater than zero, up to 2,147,483,647.") : undefined)
    || (overStock && current
      ? t(`Stock insuficiente. Solo hay ${current.current_stock} unidades disponibles.`,
        `Insufficient stock. Only ${current.current_stock} units are available.`) : undefined);
  const clinicError = fieldErrors.clinic_id || (attempted && !clinicId
    ? t("Selecciona una clínica.", "Select a clinic.") : undefined);
  const vendorError = fieldErrors.vendor_name || (attempted && !vendor
    ? t("Introduce el nombre del proveedor.", "Enter the vendor name.") : undefined);

  const consumptionError = fieldErrors.consumption_type || (attempted && !consumption
    ? t("Selecciona el motivo de la salida.", "Select the reason for the withdrawal.") : undefined);
  const stockBadge = current ? getStockStatus(current.current_stock) : undefined;
  const stockUnits = current && (current.current_stock === 1
    ? inventoryUnitLabels[current.unit][language].toLowerCase()
    : inventoryUnitLabels[current.unit].plural[language]);

  return <div className="backoffice-shell inventory-products-shell inventory-order-shell">
    <main className="main-content">
      <header className="topbar">
        <div><span className="eyebrow">HealthCore Digital</span><span className="breadcrumb"> / {t("Inventario", "Inventory")}</span></div>
      </header>
      <div className="content-wrap">
        <section className="welcome">
          <div>
            <p className="eyebrow accent">{outbound ? t("Salida", "Outbound") : t("Entrada", "Inbound")}</p>
            <h1 id="inventory-order-title">{outbound ? t("Registrar salida de suministros", "Register outbound order")
              : t("Registrar entrada de suministros", "Register inbound delivery")}</h1>
            <p className="intro">{outbound
              ? t("Registra el consumo clínico o descarte de suministros médicos y consulta las existencias disponibles.",
                "Register clinical use or disposal of medical supplies and check available stock.")
              : t("Registra la recepción de suministros médicos y actualiza las existencias del inventario.",
                "Register received medical supplies and update inventory levels.")}</p>
          </div>
        </section>
        <section className="panel inventory-order-panel" aria-labelledby="inventory-order-title" aria-busy={catalog.state === "loading" || submitting}>
          {success && <p className="inventory-order-success" role="status">
            {outbound ? t("Salida de suministros registrada correctamente.", "Medical supply withdrawal recorded successfully.")
              : t("Entrada de suministros registrada correctamente.", "Medical supply delivery recorded successfully.")}
          </p>}
          {catalog.state === "loading" && <p role="status">{t("Cargando suministros médicos…", "Loading medical supplies…")}</p>}
          {catalog.state === "error" && <div className="inventory-order-feedback">
            <p role="alert">{catalog.message || t("No se pudieron cargar los suministros médicos.", "Unable to load medical supplies.")}</p>
            <button type="button" className="button-primary" onClick={reloadCatalog}>{t("Reintentar", "Retry")}</button>
          </div>}
          {catalog.state === "ready" && !products.length && <p role="status">
            {t("No hay suministros médicos registrados.", "No medical supplies are registered.")}
          </p>}
          {catalog.state === "ready" && products.length > 0 && <form noValidate onSubmit={submit}>
            <fieldset disabled={submitting} className="inventory-order-fields">
              <Field id="supply_id" label={t("Suministro médico", "Medical supply")} error={supplyError}>
                <select id="supply_id" required value={selected ? draft.supply_id : ""} onChange={event => edit("supply_id", event.target.value)} {...errorAttributes("supply_id", supplyError)}>
                  <option value="">{t("Selecciona un suministro", "Select a supply")}</option>
                  {products.map(product => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}
                </select>
              </Field>
              {outbound && selected && <div className="inventory-order-stock">
                {!stock && <p role="status">{t("Consultando el stock disponible…", "Checking available stock…")}</p>}
                {stock?.state === "error" && <div className="inventory-order-feedback">
                  <p role="alert">{stock.message || t("No se pudo consultar el stock.", "Unable to check stock.")}</p>
                  <button type="button" className="button-primary" onClick={refreshStock}>{t("Reintentar stock", "Retry stock check")}</button>
                </div>}
                {current && stockBadge && <p role="status">
                  {t("Stock disponible", "Available stock")}: <strong>{current.current_stock} {stockUnits}</strong>
                  <span className={`inventory-stock-status inventory-stock-${stockBadge.className}`}>{stockBadge.label[language]}</span>
                </p>}
              </div>}
              <Field id="quantity" label={outbound ? t("Cantidad de salida", "Withdrawal quantity") : t("Cantidad recibida", "Quantity received")} error={quantityError}>
                <input id="quantity" required disabled={outbound && !current} type="number" min={1} max={maxInventoryQuantity} step={1} value={draft.quantity}
                  onChange={event => edit("quantity", event.target.value)} {...errorAttributes("quantity", quantityError)} />
              </Field>
              <Field id="clinic_id" label={outbound ? t("Clínica", "Clinic") : t("Clínica receptora", "Receiving clinic")} error={clinicError}>
                <select id="clinic_id" required value={draft.clinic_id} onChange={event => edit("clinic_id", event.target.value)} {...errorAttributes("clinic_id", clinicError)}>
                  <option value="">{t("Selecciona una clínica", "Select a clinic")}</option>
                  {inventoryClinicIds.map(id => <option key={id} value={id}>{t("Clínica", "Clinic")} {id}</option>)}
                </select>
              </Field>
              {outbound ? <Field id="consumption_type" label={t("Motivo del consumo", "Reason for withdrawal")} error={consumptionError}>
                <select id="consumption_type" required value={draft.consumption_type}
                  onChange={event => edit("consumption_type", event.target.value)} {...errorAttributes("consumption_type", consumptionError)}>
                  <option value="">{t("Selecciona un motivo", "Select a reason")}</option>
                  <option value="clinical_use">{t("Uso clínico", "Clinical use")}</option>
                  <option value="expiry_waste">{t("Descarte por caducidad", "Expired supply disposal")}</option>
                </select>
              </Field> : <Field id="vendor_name" label={t("Nombre del proveedor", "Vendor name")} error={vendorError}>
                <input id="vendor_name" required list="inventory-vendors" value={draft.vendor_name}
                  onChange={event => edit("vendor_name", event.target.value)} {...errorAttributes("vendor_name", vendorError)} />
                <datalist id="inventory-vendors">{vendors.map(name => <option key={name} value={name} />)}</datalist>
                {vendorUnavailable && <small>{t("Las sugerencias no están disponibles. Puedes escribir el nombre.", "Vendor suggestions are unavailable. You can enter the name.")}</small>}
              </Field>}
            </fieldset>
            {formError && <p className="inventory-order-error" role="alert">{formError}</p>}
            <button type="submit" className="button-primary" disabled={submitting || (outbound && (!current || !quantity || overStock))}>
              {submitting ? t("Registrando…", "Submitting…") : outbound ? t("Registrar salida", "Register withdrawal")
                : t("Registrar entrada", "Register delivery")}
            </button>
          </form>}
          <Link className="inventory-order-back" href={productsPath}>{t("Volver al inventario", "Back to inventory")}</Link>
        </section>
      </div>
    </main>
  </div>;
}
