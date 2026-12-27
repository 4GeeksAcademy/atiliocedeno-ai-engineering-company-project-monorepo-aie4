"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ApiError } from "../../../auth/session";
import { useLanguage } from "../../../components/language-context";
import {
  createInventoryProduct, inventoryCategories, inventoryCategoryLabels, inventoryCountries,
  inventoryCountryLabels, inventoryLoginDestination, inventoryUnitLabels, inventoryUnits,
  type InventoryProductInput,
} from "../../../../lib/inventory";
import "../orders/orders.css";

type ProductField = keyof InventoryProductInput;
type ProductDraft = {
  [Field in ProductField]: InventoryProductInput[Field] | "";
};
type FieldErrors = Partial<Record<ProductField, string>>;

const emptyDraft: ProductDraft = { name: "", sku: "", category: "", unit: "", country: "" };
const fields = ["name", "sku", "category", "unit", "country"] as const;

export default function ProductRegistration({ onCreated }: { onCreated: () => void }) {
  const { language } = useLanguage();
  const en = language === "en";
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [requestError, setRequestError] = useState("");

  const labels: Record<ProductField, string> = {
    name: en ? "Supply name" : "Nombre del suministro",
    sku: "SKU",
    category: en ? "Category" : "Categoría",
    unit: en ? "Unit" : "Unidad",
    country: en ? "Country" : "País",
  };
  const options = {
    category: inventoryCategories.map(value => [value, inventoryCategoryLabels[value][language]] as const),
    unit: inventoryUnits.map(value => [value, inventoryUnitLabels[value][language]] as const),
    country: inventoryCountries.map(value => [value, inventoryCountryLabels[value][language]] as const),
  };

  function close() {
    if (saving.current) return;
    dialog.current?.close();
    setDraft(emptyDraft);
    setErrors({});
    setRequestError("");
  }

  function update(field: ProductField, value: string) {
    setDraft(current => ({ ...current, [field]: value }));
    setErrors(current => ({ ...current, [field]: undefined }));
    setRequestError("");
  }

  function focusField(form: HTMLFormElement, errors: FieldErrors) {
    const first = fields.find(field => errors[field]);
    const input = first && form.elements.namedItem(first);
    if (input instanceof HTMLElement) input.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const form = event.currentTarget;
    const { category, unit, country } = draft;
    const name = draft.name.trim();
    const sku = draft.sku.trim();

    if (!name || !sku || !category || !unit || !country) {
      const pending: FieldErrors = {};
      for (const field of fields) {
        if (!draft[field].trim()) pending[field] = en ? "This field is required." : "Este campo es obligatorio.";
      }
      setErrors(pending);
      setRequestError("");
      focusField(form, pending);
      return;
    }

    saving.current = true;
    setIsSaving(true);
    setErrors({});
    setRequestError("");
    try {
      await createInventoryProduct({ name, sku, category, unit, country });
      saving.current = false;
      close();
      onCreated();
    } catch (cause) {
      const login = inventoryLoginDestination(cause);
      if (login) {
        router.replace(login);
        return;
      }

      const invalidFields: FieldErrors = {};
      if (cause instanceof ApiError) {
        for (const field of fields) {
          if (cause.fields[field]) invalidFields[field] = cause.fields[field];
        }
        if (cause.status === 409) {
          invalidFields.sku = en ? "A supply with this SKU already exists." : "Ya existe un suministro con este SKU.";
        }
      }
      setErrors(invalidFields);
      if (!Object.keys(invalidFields).length) {
        setRequestError(cause instanceof Error ? cause.message
          : en ? "Unable to register the supply." : "No se pudo registrar el suministro.");
      }
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  }

  return <>
    <button ref={trigger} type="button" className="button-primary" aria-haspopup="dialog"
      aria-controls="inventory-product-dialog" onClick={() => dialog.current?.showModal()}>
      {en ? "Add supply" : "Agregar suministro"}
    </button>
    <dialog ref={dialog} id="inventory-product-dialog" className="panel inventory-order-shell inventory-product-dialog"
      aria-labelledby="inventory-product-dialog-title"
      onCancel={event => { event.preventDefault(); close(); }}
      onClose={() => trigger.current?.focus()}>
      <div className="panel-heading">
        <h2 id="inventory-product-dialog-title">{en ? "Register medical supply" : "Registrar suministro médico"}</h2>
      </div>
      <p className="inventory-product-help">
        {en ? "The initial stock is zero. Register a delivery to add stock."
          : "El stock inicial es cero. Registra una entrada para añadir existencias."}
      </p>
      <form noValidate onSubmit={submit}>
        <fieldset disabled={isSaving} className="inventory-order-fields">
          {fields.map(field => {
            const id = `inventory-product-${field}`;
            const attributes = {
              id, name: field, required: true, value: draft[field],
              "aria-invalid": errors[field] ? true : undefined,
              "aria-describedby": errors[field] ? `${id}-error` : undefined,
            };
            return <div key={field} className="inventory-order-field">
              <label htmlFor={id}>{labels[field]}</label>
              {field === "name" || field === "sku"
                ? <input {...attributes} autoFocus={field === "name"}
                    onChange={event => update(field, event.target.value)} />
                : <select {...attributes} onChange={event => update(field, event.target.value)}>
                    <option value="">{en ? "Select an option" : "Selecciona una opción"}</option>
                    {options[field].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>}
              {errors[field] && <p id={`${id}-error`} role="alert">{errors[field]}</p>}
            </div>;
          })}
        </fieldset>
        {requestError && <p className="inventory-order-error" role="alert">{requestError}</p>}
        <div className="inventory-product-dialog-actions">
          <button type="button" className="button-secondary" disabled={isSaving} onClick={close}>
            {en ? "Cancel" : "Cancelar"}
          </button>
          <button type="submit" className="button-primary" disabled={isSaving}>
            {isSaving ? (en ? "Saving…" : "Guardando…") : (en ? "Save supply" : "Guardar suministro")}
          </button>
        </div>
      </form>
    </dialog>
  </>;
}
