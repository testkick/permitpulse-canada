"use client";
import { forwardRef } from "react";
import { Clock, FileText, Flame, Phone, Repeat, UserX } from "lucide-react";
import ScaleBadge from "./ScaleBadge";
import CopyButton from "./CopyButton";
import { ago, money, titleAddress } from "@/lib/format";
import { LEAD_LABEL, ROLE_LABEL, STATUS_LABEL, type ProjectListItem, type Role } from "@/lib/types";
import { PHASE_LABEL, PRODUCT_LABEL, SCOPE_LABEL, buyWindow, primaryBuyer, type Product } from "@/lib/segmentation";

const CHIPS: { label: string; roles: Role[]; title: string }[] = [
  { label: "Arch", roles: ["architect", "designer"], title: "Architect / designer identified" },
  { label: "GC", roles: ["general_contractor"], title: "General contractor identified" },
  { label: "Elec", roles: ["sub_electrical"], title: "Electrical sub identified" },
];
const LEAD_STYLE: Record<string, string> = {
  new: "bg-sky-50 text-sky-700", contacted: "bg-amber-50 text-amber-700", quoting: "bg-indigo-50 text-indigo-700",
  won: "bg-emerald-50 text-emerald-700", ignored: "bg-slate-100 text-slate-500",
};
const SHORT: Record<Product, string> = { windows_doors: "windows & doors", flooring_tile: "flooring & tile", lighting: "lighting", interior_doors_millwork: "interior doors" };

const ProjectCard = forwardRef<HTMLButtonElement, {
  p: ProjectListItem; product: Product | ""; active: boolean; onClick: () => void; onHover: (id: number | null) => void;
}>(function ProjectCard({ p, product, active, onClick, onHover }, ref) {
  const others = p.roles.filter((r) => !CHIPS.some((c) => c.roles.includes(r)));
  const fresh = p.days_since_update <= 7;
  const win = product ? buyWindow(product, p.build_phase, p.work_scope) : null;
  const buyer = product ? primaryBuyer(product, p.stakeholders, p.scale_category, p.declared_value_cad) : null;
  const spend = product ? p.spend?.[product] ?? null : null;
  const repeat = p.stakeholders.some((s) => s.is_repeat_builder);

  return (
    <button ref={ref} onClick={onClick} onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(null)}
      className={`group w-full rounded-xl border bg-white p-4 text-left transition ${active ? "border-slate-900 shadow-md ring-1 ring-slate-900" : win?.hot ? "border-orange-300 hover:border-orange-400 hover:shadow-sm" : "border-slate-200 hover:border-slate-300 hover:shadow-sm"} ${p.lead_stage === "ignored" ? "opacity-60" : ""}`}>
      {win?.hot && (
        <div className="-mx-4 -mt-4 mb-3 flex items-center gap-1.5 rounded-t-xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-1.5 text-xs font-semibold text-white">
          <Flame size={13} /> {win.label}
        </div>
      )}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold text-ink">{titleAddress(p.normalized_address)}</div>
          <div className="mt-0.5 text-xs text-ink-soft">{p.city}, {p.province}{p.postal_code ? ` · ${p.postal_code}` : ""}</div>
        </div>
        <div className="shrink-0 text-right">
          {product ? (
            spend == null ? (
              <>
                <div className="text-sm font-medium text-ink-faint">Est. Spend Pending</div>
                <div className="text-[11px] text-ink-faint">value not disclosed</div>
              </>
            ) : (
              <>
                <div className="text-[15px] font-semibold tabular-nums text-ink">{money(spend)}</div>
                <div className="text-[11px] text-ink-faint">est. {SHORT[product]} · of {money(p.declared_value_cad)}</div>
              </>
            )
          ) : (
            <>
              <div className="text-[15px] font-semibold tabular-nums text-ink">{money(p.declared_value_cad)}</div>
              <div className="text-[11px] text-ink-faint">declared</div>
            </>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <ScaleBadge scale={p.scale_category} />
        {p.work_scope && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{SCOPE_LABEL[p.work_scope]}</span>}
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
          {p.build_phase ? PHASE_LABEL[p.build_phase] : STATUS_LABEL[p.status]}
        </span>
        {p.dwelling_units ? <span className="text-[11px] text-ink-soft">{p.dwelling_units} units</span> : null}
        {repeat && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700" title="A linked company has 3+ projects in the past year"><Repeat size={11} />Repeat builder</span>}
        {p.lead_stage && <span className={`ml-auto rounded-md px-1.5 py-0.5 text-[11px] font-medium ${LEAD_STYLE[p.lead_stage]}`}>{LEAD_LABEL[p.lead_stage]}</span>}
      </div>

      {product && buyer ? (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
          {buyer.stakeholder ? (
            <div className="min-w-0 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">{ROLE_LABEL[buyer.role]}</span>
                <span className="truncate font-medium text-ink">{buyer.stakeholder.company_name}</span>
                {buyer.stakeholder.is_repeat_builder && <Repeat size={12} className="shrink-0 text-emerald-600" aria-label="Repeat builder" />}
                {buyer.stakeholder.source === "web" && <span className="shrink-0 rounded bg-amber-100 px-1 py-px text-[10px] font-semibold text-amber-800" title="Found online; verify before relying on it">web</span>}
              </div>
              {buyer.fallback && <div className="mt-0.5 text-[11px] text-ink-faint">{ROLE_LABEL[primaryBuyer(product, [], p.scale_category, p.declared_value_cad).role]} not on permit; next best buyer</div>}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs text-ink-faint">
              <UserX size={13} /> {ROLE_LABEL[buyer.role]}: role not listed yet
            </div>
          )}
          {buyer.stakeholder?.phone ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-xs text-ink-soft" onClick={(e) => e.stopPropagation()}>
              <Phone size={12} />{buyer.stakeholder.phone}<CopyButton value={buyer.stakeholder.phone} label="phone" />
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-3 text-[11px] text-ink-soft">
              <span className={`inline-flex items-center gap-1 ${fresh ? "font-medium text-emerald-700" : ""}`}><Clock size={12} />{ago(p.days_since_update)}</span>
            </span>
          )}
        </div>
      ) : (
        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
          <div className="flex items-center gap-1">
            {CHIPS.map((c) => {
              const on = p.roles.some((r) => c.roles.includes(r));
              return (
                <span key={c.label} title={on ? c.title : `No ${c.label.toLowerCase()} identified yet`}
                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${on ? "bg-slate-900 text-white" : "bg-slate-50 text-slate-300 line-through decoration-slate-300"}`}>
                  {c.label}
                </span>
              );
            })}
            {others.length > 0 && <span className="text-[11px] text-ink-faint" title={others.join(", ")}>+{others.length}</span>}
          </div>
          <div className="flex items-center gap-3 text-[11px] text-ink-soft">
            <span className="inline-flex items-center gap-1"><FileText size={12} />{p.permit_count}</span>
            <span className={`inline-flex items-center gap-1 ${fresh ? "font-medium text-emerald-700" : ""}`}><Clock size={12} />{ago(p.days_since_update)}</span>
          </div>
        </div>
      )}
      {product && !win?.hot && p.build_phase && (
        <div className="sr-only">Not in the {PRODUCT_LABEL[product]} buy window</div>
      )}
    </button>
  );
});
export default ProjectCard;
