"use client";
import { RotateCcw } from "lucide-react";
import { SCALE_LABEL, STATUS_LABEL, type Filters, type Scale, type Status } from "@/lib/types";

const PILL_ON: Record<Scale, string> = {
  single_family: "bg-teal-600 text-white border-teal-600",
  multi_family: "bg-violet-600 text-white border-violet-600",
  big_building: "bg-orange-600 text-white border-orange-600",
};
const DOT: Record<Scale, string> = { single_family: "bg-teal-500", multi_family: "bg-violet-500", big_building: "bg-orange-500" };
const VALUES = [0, 250_000, 1_000_000, 5_000_000, 25_000_000, 100_000_000];
const valueLabel = (v: number) => (v === 0 ? "Any value" : v >= 1e6 ? `$${v / 1e6}M+` : `$${v / 1e3}K+`);

export default function FilterBar({ filters, cities, onChange }: {
  filters: Filters; cities: { city: string; n: number }[]; onChange: (f: Filters) => void;
}) {
  const toggleScale = (s: Scale) =>
    onChange({ ...filters, scales: filters.scales.includes(s) ? filters.scales.filter((x) => x !== s) : [...filters.scales, s] });
  const dirty = filters.scales.length || filters.city || filters.stage || filters.minValue || filters.recent;
  const select = "h-9 rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-sm text-ink shadow-sm focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200";

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-5 py-3">
      <div className="flex items-center gap-1.5">
        {(Object.keys(SCALE_LABEL) as Scale[]).map((s) => {
          const on = filters.scales.includes(s);
          return (
            <button key={s} onClick={() => toggleScale(s)} aria-pressed={on}
              className={`inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition ${on ? PILL_ON[s] : "border-slate-200 bg-white text-ink-soft hover:border-slate-300 hover:text-ink"}`}>
              {!on && <span className={`h-2 w-2 rounded-full ${DOT[s]}`} />}
              {SCALE_LABEL[s]}
            </button>
          );
        })}
      </div>
      <div className="mx-2 h-6 w-px bg-slate-200" />
      <select aria-label="City" className={select} value={filters.city} onChange={(e) => onChange({ ...filters, city: e.target.value })}>
        <option value="">All cities</option>
        {cities.map((c) => <option key={c.city} value={c.city}>{c.city} ({c.n})</option>)}
      </select>
      <select aria-label="Permit stage" className={select} value={filters.stage} onChange={(e) => onChange({ ...filters, stage: e.target.value as Status | "" })}>
        <option value="">Any stage</option>
        {(Object.keys(STATUS_LABEL) as Status[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
      </select>
      <select aria-label="Minimum value" className={select} value={filters.minValue} onChange={(e) => onChange({ ...filters, minValue: Number(e.target.value) })}>
        {VALUES.map((v) => <option key={v} value={v}>{valueLabel(v)}</option>)}
      </select>
      <label className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm shadow-sm transition ${filters.recent ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-ink-soft hover:text-ink"}`}>
        <input type="checkbox" className="sr-only" checked={filters.recent} onChange={(e) => onChange({ ...filters, recent: e.target.checked })} />
        <span className={`h-2 w-2 rounded-full ${filters.recent ? "bg-emerald-400" : "bg-slate-300"}`} />
        Updated in last 7 days
      </label>
      {dirty ? (
        <button onClick={() => onChange({ scales: [], city: "", stage: "", minValue: 0, recent: false })}
          className="ml-1 inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-soft hover:bg-slate-100 hover:text-ink">
          <RotateCcw size={14} /> Reset
        </button>
      ) : null}
    </div>
  );
}
