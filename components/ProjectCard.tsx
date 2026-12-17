"use client";
import { forwardRef } from "react";
import { Clock, FileText } from "lucide-react";
import ScaleBadge from "./ScaleBadge";
import { ago, money, titleAddress } from "@/lib/format";
import { LEAD_LABEL, STATUS_LABEL, type ProjectListItem, type Role } from "@/lib/types";

const CHIPS: { label: string; roles: Role[]; title: string }[] = [
  { label: "Arch", roles: ["architect", "designer"], title: "Architect / designer identified" },
  { label: "GC", roles: ["general_contractor"], title: "General contractor identified" },
  { label: "Elec", roles: ["sub_electrical"], title: "Electrical sub identified" },
];
const LEAD_STYLE: Record<string, string> = {
  new: "bg-sky-50 text-sky-700", contacted: "bg-amber-50 text-amber-700", quoting: "bg-indigo-50 text-indigo-700",
  won: "bg-emerald-50 text-emerald-700", ignored: "bg-slate-100 text-slate-500",
};

const ProjectCard = forwardRef<HTMLButtonElement, {
  p: ProjectListItem; active: boolean; onClick: () => void; onHover: (id: number | null) => void;
}>(function ProjectCard({ p, active, onClick, onHover }, ref) {
  const others = p.roles.filter((r) => !CHIPS.some((c) => c.roles.includes(r)));
  const fresh = p.days_since_update <= 7;
  return (
    <button ref={ref} onClick={onClick} onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(null)}
      className={`group w-full rounded-xl border bg-white p-4 text-left transition ${active ? "border-slate-900 shadow-md ring-1 ring-slate-900" : "border-slate-200 hover:border-slate-300 hover:shadow-sm"} ${p.lead_stage === "ignored" ? "opacity-60" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold text-ink">{titleAddress(p.normalized_address)}</div>
          <div className="mt-0.5 text-xs text-ink-soft">{p.city}, {p.province}{p.postal_code ? ` · ${p.postal_code}` : ""}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[15px] font-semibold tabular-nums text-ink">{money(p.declared_value_cad)}</div>
          <div className="text-[11px] text-ink-faint">declared</div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <ScaleBadge scale={p.scale_category} />
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{STATUS_LABEL[p.status]}</span>
        {p.dwelling_units ? <span className="text-[11px] text-ink-soft">{p.dwelling_units} units</span> : null}
        {p.storeys ? <span className="text-[11px] text-ink-soft">· {p.storeys} storeys</span> : null}
        {p.lead_stage && <span className={`ml-auto rounded-md px-1.5 py-0.5 text-[11px] font-medium ${LEAD_STYLE[p.lead_stage]}`}>{LEAD_LABEL[p.lead_stage]}</span>}
      </div>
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
    </button>
  );
});
export default ProjectCard;
