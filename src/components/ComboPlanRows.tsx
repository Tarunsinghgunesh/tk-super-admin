"use client";

import React from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  CATALOG_VERTICAL_LABELS,
  CatalogVertical,
  CUSTOM_PLAN_ID,
  findCatalogIdByPlanName,
  getCatalogPresetById,
  SERVICE_CATALOG,
} from "@/lib/serviceCatalog";

export interface EditablePlanRow {
  plan_name: string;
  description: string;
  qty: number;
  unit_price: number;
}

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

export function ComboPlanRows({
  title = "Combo Plans & Services",
  plans,
  onChange,
  defaultVertical,
  allowEmpty = false,
}: {
  title?: string;
  plans: EditablePlanRow[];
  onChange: (next: EditablePlanRow[]) => void;
  defaultVertical?: CatalogVertical;
  allowEmpty?: boolean;
}) {
  const totalDeal = plans.reduce(
    (sum, p) => sum + Number(p.qty || 1) * Number(p.unit_price || 0),
    0
  );

  const groupedOrder: CatalogVertical[] = defaultVertical
    ? [
        defaultVertical,
        ...(["brandboost", "webcraft", "tapserve"] as CatalogVertical[]).filter(
          (v) => v !== defaultVertical
        ),
      ]
    : ["brandboost", "webcraft", "tapserve"];

  function handlePresetSelect(idx: number, presetId: string) {
    const next = [...plans];
    if (presetId === CUSTOM_PLAN_ID) {
      next[idx] = {
        plan_name: "",
        description: "",
        qty: next[idx].qty || 1,
        unit_price: 0,
      };
      onChange(next);
      return;
    }
    const preset = getCatalogPresetById(presetId);
    if (!preset) return;
    next[idx] = {
      plan_name: preset.plan_name,
      description: preset.description,
      qty: next[idx].qty || 1,
      unit_price: preset.default_unit_price,
    };
    onChange(next);
  }

  function addBlankRow() {
    const defaultItem = defaultVertical
      ? SERVICE_CATALOG.find((c) => c.vertical === defaultVertical)
      : undefined;
    onChange([
      ...plans,
      defaultItem
        ? {
            plan_name: defaultItem.plan_name,
            description: defaultItem.description,
            qty: 1,
            unit_price: defaultItem.default_unit_price,
          }
        : { plan_name: "", description: "", qty: 1, unit_price: 0 },
    ]);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-extrabold text-[#6E142C]">
          {title} (Total: {formatINR(totalDeal)})
        </span>
        <button
          type="button"
          onClick={addBlankRow}
          className="inline-flex items-center gap-1 rounded-lg bg-[#FFF1F3] border border-[#F3C6D0] hover:bg-[#FDE2E7] px-2.5 py-1 text-xs font-bold text-[#8B1E3F]"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Plan
        </button>
      </div>

      {plans.length === 0 && (
        <div className="rounded-xl border border-dashed border-[#F3C6D0] bg-[#FFF1F3]/40 p-3 text-center text-xs text-[#5E4A51]">
          No setup / add-on plans selected. Click <strong>+ Add Plan</strong> to attach a preset or custom service.
        </div>
      )}

      {plans.map((p, idx) => {
        const matchedPresetId = findCatalogIdByPlanName(p.plan_name);
        return (
          <div
            key={idx}
            className="rounded-xl bg-[#FFF1F3]/70 border border-[#F3C6D0] p-3 space-y-2"
          >
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
              <div className="sm:col-span-5">
                <label className="block text-[10px] font-bold uppercase text-[#6E142C] mb-0.5">
                  Service / Plan Preset
                </label>
                <select
                  value={matchedPresetId}
                  onChange={(e) => handlePresetSelect(idx, e.target.value)}
                  className="w-full rounded-lg border border-[#F3C6D0] bg-white px-2.5 py-1.5 text-xs font-bold text-[#1F171A]"
                >
                  {groupedOrder.map((vertical) => (
                    <optgroup key={vertical} label={CATALOG_VERTICAL_LABELS[vertical]}>
                      {SERVICE_CATALOG.filter((item) => item.vertical === vertical).map(
                        (item) => (
                          <option key={item.id} value={item.id}>
                            {item.plan_name} (₹{item.default_unit_price.toLocaleString("en-IN")})
                          </option>
                        )
                      )}
                    </optgroup>
                  ))}
                  <option value={CUSTOM_PLAN_ID}>Custom Plan (Manual Entry)</option>
                </select>
              </div>

              <div className="sm:col-span-4">
                <label className="block text-[10px] font-bold uppercase text-[#5E4A51] mb-0.5">
                  Plan / Service Name
                </label>
                <input
                  required
                  placeholder="Enter plan or service name"
                  value={p.plan_name}
                  onChange={(e) => {
                    const next = [...plans];
                    next[idx] = { ...next[idx], plan_name: e.target.value };
                    onChange(next);
                  }}
                  className="w-full rounded-lg border border-[#F3C6D0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F171A]"
                />
              </div>

              <div className="sm:col-span-1">
                <label className="block text-[10px] font-bold uppercase text-[#5E4A51] mb-0.5">
                  Qty
                </label>
                <input
                  required
                  type="number"
                  min="1"
                  value={p.qty}
                  onChange={(e) => {
                    const next = [...plans];
                    next[idx] = { ...next[idx], qty: Number(e.target.value) };
                    onChange(next);
                  }}
                  className="w-full rounded-lg border border-[#F3C6D0] bg-white px-2 py-1.5 text-xs text-[#1F171A]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-[#5E4A51] mb-0.5">
                  Unit Price (₹)
                </label>
                <input
                  required
                  type="number"
                  min="0"
                  value={p.unit_price}
                  onChange={(e) => {
                    const next = [...plans];
                    next[idx] = { ...next[idx], unit_price: Number(e.target.value) };
                    onChange(next);
                  }}
                  className="w-full rounded-lg border border-[#F3C6D0] bg-white px-2 py-1.5 text-xs font-bold text-[#6E142C]"
                />
              </div>
            </div>

            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-[10px] font-bold uppercase text-[#5E4A51] mb-0.5">
                  Deliverables / Description
                </label>
                <input
                  required
                  placeholder="Scope & deliverables included in this plan"
                  value={p.description}
                  onChange={(e) => {
                    const next = [...plans];
                    next[idx] = { ...next[idx], description: e.target.value };
                    onChange(next);
                  }}
                  className="w-full rounded-lg border border-[#F3C6D0] bg-white px-2.5 py-1.5 text-xs text-[#1F171A]"
                />
              </div>

              {(allowEmpty || plans.length > 1) && (
                <button
                  type="button"
                  onClick={() => onChange(plans.filter((_, i) => i !== idx))}
                  className="rounded-lg p-1.5 text-[#8B1E3F] hover:bg-[#FDE2E7]"
                  title="Remove Plan"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
