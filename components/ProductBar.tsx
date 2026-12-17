"use client";
import { DoorOpen, Flame, Layers, Lightbulb, PanelsTopLeft, Grid3x3 } from "lucide-react";
import { PRODUCT_LABEL, PRODUCTS, type Product } from "@/lib/segmentation";

const ICON: Record<Product | "", any> = {
  "": Layers, windows_doors: PanelsTopLeft, flooring_tile: Grid3x3, lighting: Lightbulb, interior_doors_millwork: DoorOpen,
};

export default function ProductBar({ product, onChange, hotCount, loading }: {
  product: Product | ""; onChange: (p: Product | "") => void; hotCount: number; loading: boolean;
}) {
  const items: (Product | "")[] = ["", ...PRODUCTS];
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-slate-900 px-5 py-2.5">
      <div className="flex items-center gap-1 rounded-xl bg-white/10 p-1" role="tablist" aria-label="Product mode">
        {items.map((p) => {
          const Icon = ICON[p];
          const on = product === p;
          return (
            <button key={p || "all"} role="tab" aria-selected={on} onClick={() => onChange(p)}
              className={`inline-flex h-8 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition ${on ? "bg-white text-slate-900 shadow" : "text-slate-300 hover:bg-white/10 hover:text-white"}`}>
              <Icon size={15} />
              {p ? PRODUCT_LABEL[p] : "All Products"}
            </button>
          );
        })}
      </div>
      {product ? (
        <div className="inline-flex items-center gap-2 text-sm text-slate-200">
          <Flame size={15} className="text-orange-400" />
          {loading ? "…" : <><span className="font-semibold text-white">{hotCount}</span> in the {PRODUCT_LABEL[product].toLowerCase()} buy window now</>}
        </div>
      ) : (
        <div className="text-xs text-slate-400">Pick a product to rank projects by estimated spend and surface the right buyer</div>
      )}
    </div>
  );
}
