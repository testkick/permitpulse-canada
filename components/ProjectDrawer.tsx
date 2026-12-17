"use client";
import { useEffect, useState } from "react";
import { Building2, ExternalLink, FileText, Flame, Globe, Mail, MapPin, Phone, Repeat, Search, Star, User, X } from "lucide-react";
import { PHASE_LABEL, PRODUCT_LABEL, PRODUCTS, SCOPE_LABEL, buyWindow, primaryBuyer, type BuildPhase, type Product, type WorkScope } from "@/lib/segmentation";
import { money } from "@/lib/format";
import ScaleBadge from "./ScaleBadge";
import CopyButton from "./CopyButton";
import { ago, fmtDate, moneyFull, titleAddress } from "@/lib/format";
import { LEAD_LABEL, ROLE_LABEL, STATUS_LABEL, type LeadStage, type Role, type Scale, type Status } from "@/lib/types";

interface Detail {
  project: any;
  permits: { id: number; source: string; municipal_permit_number: string; permit_category: string; status: Status | null;
    raw_description: string | null; applied_date: string | null; issued_date: string | null; source_url: string | null }[];
  stakeholders: { id: number; company_name: string; contact_name: string | null; role: Role; phone: string | null;
    email: string | null; website: string | null; first_detected_permit: string | null;
    repeat_builder_count: number; is_repeat_builder: boolean;
    source: "permit" | "calgary_dp" | "web"; source_url: string | null; evidence: string | null; confidence: "high" | "medium" | null }[];
  addresses: { raw_address: string; source: string; first_seen_at: string }[];
  lead: { stage: LeadStage; notes: string | null; updated_at: string } | null;
}

const CAT_STYLE: Record<string, string> = {
  building: "bg-slate-900", demolition: "bg-rose-500", electrical: "bg-amber-500", plumbing: "bg-sky-500", mechanical: "bg-emerald-500",
};
const STAGES: LeadStage[] = ["new", "contacted", "quoting", "won", "ignored"];
const STAGE_ON: Record<LeadStage, string> = {
  new: "bg-sky-600 text-white", contacted: "bg-amber-500 text-white", quoting: "bg-indigo-600 text-white",
  won: "bg-emerald-600 text-white", ignored: "bg-slate-500 text-white",
};
const WORK_LABEL: Record<string, string> = { new_construction: "New construction", renovation: "Renovation", addition: "Addition", demolition: "Demolition" };

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="border-t border-slate-100 px-6 py-5">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-faint">
        {title}{count != null && <span className="ml-1.5 text-ink-faint/70">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

function Field({ icon: Icon, value, href, label }: { icon: any; value: string | null; href?: string; label: string }) {
  if (!value) return null;
  return (
    <div className="group flex items-center gap-2 text-sm">
      <Icon size={13} className="shrink-0 text-ink-faint" />
      {href ? <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="truncate text-ink-soft hover:text-ink hover:underline">{value}</a>
            : <span className="truncate text-ink-soft">{value}</span>}
      <CopyButton value={value} label={label} />
    </div>
  );
}

const SHARE_COLOR: Record<Product, string> = {
  windows_doors: "bg-sky-500", flooring_tile: "bg-amber-500", lighting: "bg-yellow-400", interior_doors_millwork: "bg-rose-400",
};

function SupplierShare({ spend, scope, product }: { spend: Record<Product, number | null>; scope: WorkScope | null; product: Product | "" }) {
  const known = PRODUCTS.filter((k) => spend?.[k] != null);
  if (!known.length) {
    return <p className="text-sm text-ink-faint">Value not disclosed. Estimated category spend will appear once the city publishes a declared value.</p>;
  }
  const total = known.reduce((a, k) => a + (spend[k] ?? 0), 0);
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
        {PRODUCTS.map((k) => (spend[k] ?? 0) > 0 && (
          <div key={k} className={`${SHARE_COLOR[k]} ${product && product !== k ? "opacity-30" : ""}`} style={{ width: `${((spend[k] ?? 0) / total) * 100}%` }} title={PRODUCT_LABEL[k]} />
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
        {PRODUCTS.map((k) => (
          <div key={k} className={`flex items-center justify-between ${product === k ? "font-semibold text-ink" : "text-ink-soft"}`}>
            <dt className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-sm ${SHARE_COLOR[k]}`} />{PRODUCT_LABEL[k]}</dt>
            <dd className="tabular-nums">{k === "windows_doors" && scope === "tenant_improvement" ? <span className="text-xs text-ink-faint">n/a for TI</span> : money(spend[k])}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[11px] text-ink-faint">Rule-of-thumb shares of declared value (windows/doors 6%, flooring/tile 5%, interior doors/millwork 4%, lighting 3%).</p>
    </div>
  );
}

export default function ProjectDrawer({ id, product, onClose, onLeadChange }: {
  id: number | null; product: Product | ""; onClose: () => void; onLeadChange: (id: number, stage: LeadStage) => void;
}) {
  const [d, setD] = useState<Detail | null>(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");

  useEffect(() => {
    if (id == null) return;
    let cancelled = false;
    setD(null);
    fetch(`/api/projects/${id}`).then((r) => r.json()).then((j) => { if (!cancelled) { setD(j); setNotes(j.lead?.notes ?? ""); } });
    return () => { cancelled = true; };
  }, [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function saveLead(patch: { stage?: LeadStage; notes?: string }) {
    if (id == null) return;
    setSaving("saving");
    const r = await fetch("/api/leads", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ project_id: id, ...patch }) });
    const j = await r.json();
    setD((prev) => (prev ? { ...prev, lead: j.lead } : prev));
    if (j.lead?.stage) onLeadChange(id, j.lead.stage);
    setSaving("saved");
    setTimeout(() => setSaving("idle"), 1200);
  }

  const open = id != null;
  const p = d?.project;
  const win = p && product ? buyWindow(product, p.build_phase as BuildPhase, p.work_scope as WorkScope) : null;
  const buyer = p && product && d ? primaryBuyer(product, d.stakeholders, p.scale_category, p.declared_value_cad) : null;
  return (
    <>
      <div onClick={onClose} className={`fixed inset-0 z-[1000] bg-slate-900/20 transition-opacity ${open ? "opacity-100" : "pointer-events-none opacity-0"}`} />
      <aside className={`fixed right-0 top-0 z-[1001] flex h-full w-[560px] max-w-full flex-col bg-white shadow-2xl transition-transform duration-200 ${open ? "translate-x-0" : "translate-x-full"}`}
        role="dialog" aria-label="Project details">
        {!p ? (
          <div className="flex flex-1 items-center justify-center text-sm text-ink-faint">{open ? "Loading…" : null}</div>
        ) : (
          <>
            <header className="px-6 pb-5 pt-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2"><ScaleBadge scale={p.scale_category as Scale} size="md" />
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{STATUS_LABEL[p.status as Status]}</span>
                  </div>
                  <h2 className="mt-3 text-xl font-semibold tracking-tight text-ink">{titleAddress(p.normalized_address)}</h2>
                  <div className="mt-1 flex items-center gap-1.5 text-sm text-ink-soft"><MapPin size={13} />{p.city}, {p.province}{p.postal_code ? ` ${p.postal_code}` : ""}</div>
                </div>
                <button onClick={onClose} className="rounded-lg p-1.5 text-ink-faint hover:bg-slate-100 hover:text-ink" aria-label="Close"><X size={18} /></button>
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 text-sm">
                {[
                  ["Declared value", moneyFull(p.declared_value_cad)],
                  ["Work scope", p.work_scope ? SCOPE_LABEL[p.work_scope as WorkScope] : (WORK_LABEL[p.work_type] ?? "—")],
                  ["Build phase", p.build_phase ? PHASE_LABEL[p.build_phase as BuildPhase] : "—"],
                  ["Dwelling units", p.dwelling_units ?? "—"],
                  ["Floor area", p.floor_area_sqm ? `${Math.round(p.floor_area_sqm).toLocaleString()} m²` : "—"],
                  ["Storeys", p.storeys ?? "—"],
                ].map(([k, v]) => (
                  <div key={k as string} className="bg-white px-3 py-2.5">
                    <dt className="text-[11px] text-ink-faint">{k}</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-ink">{v as string}</dd>
                  </div>
                ))}
              </dl>
              {p.phase_reason && <p className="mt-2 text-xs text-ink-faint">Phase basis: {p.phase_reason} · last update {ago(p.days_since_update)}</p>}
              {win?.hot && (
                <div className="mt-3 flex items-center gap-2 rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 px-3 py-2 text-sm font-semibold text-white">
                  <Flame size={15} /> {win.label}
                  <span className="ml-auto text-xs font-medium text-white/85">{product && PRODUCT_LABEL[product]}</span>
                </div>
              )}
            </header>

            <div className="scrollbar-thin flex-1 overflow-y-auto">
              <Section title="Lead status">
                <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
                  {STAGES.map((s) => {
                    const on = (d.lead?.stage ?? null) === s;
                    return (
                      <button key={s} onClick={() => saveLead({ stage: s })}
                        className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${on ? STAGE_ON[s] + " shadow-sm" : "text-ink-soft hover:bg-white hover:text-ink"}`}>
                        {LEAD_LABEL[s]}
                      </button>
                    );
                  })}
                </div>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (d.lead?.notes ?? "") && saveLead({ notes })}
                  placeholder="Notes: who you spoke to, quote sent, next follow-up…" rows={3}
                  className="mt-3 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm placeholder:text-ink-faint focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200" />
                <div className="h-4 text-right text-[11px] text-ink-faint">{saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : ""}</div>
              </Section>

              <Section title="Est. supplier share">
                <SupplierShare spend={p.spend} scope={p.work_scope} product={product} />
              </Section>

              <Section title="Stakeholders" count={d.stakeholders.length}>
                {buyer && (
                  <p className="mb-3 text-xs text-ink-soft">
                    {buyer.stakeholder
                      ? <>Primary {product && PRODUCT_LABEL[product].toLowerCase()} buyer: <span className="font-semibold text-ink">{ROLE_LABEL[buyer.role]}</span>{buyer.fallback ? " (top role not on permit, next best)" : ""}</>
                      : <>Primary {product && PRODUCT_LABEL[product].toLowerCase()} buyer ({ROLE_LABEL[buyer.role]}): role not listed yet on this permit</>}
                  </p>
                )}
                {d.stakeholders.length === 0 ? (
                  <p className="text-sm text-ink-faint">No companies identified yet. They usually appear once trade permits or development applications are filed; larger projects are also researched online daily.</p>
                ) : (
                  <ul className="space-y-2.5">
                    {d.stakeholders.map((s) => (
                      <li key={s.id} className={`rounded-xl border p-3.5 ${buyer?.stakeholder?.id === s.id ? "border-orange-300 bg-orange-50/40 ring-1 ring-orange-200" : "border-slate-200"}`}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="group flex min-w-0 items-center gap-2">
                            <Building2 size={15} className="shrink-0 text-ink-faint" />
                            <span className="truncate font-medium text-ink">{s.company_name}</span>
                            <CopyButton value={s.company_name} label="company name" />
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {buyer?.stakeholder?.id === s.id && <span className="inline-flex items-center gap-1 rounded-md bg-orange-500 px-2 py-0.5 text-[11px] font-semibold text-white"><Star size={11} />Primary buyer</span>}
                            {s.is_repeat_builder && <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700" title={`${s.repeat_builder_count} projects in the past 12 months`}><Repeat size={11} />Repeat builder · {s.repeat_builder_count}</span>}
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{ROLE_LABEL[s.role]}</span>
                          </div>
                        </div>
                        <div className="mt-2 grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-x-4 gap-y-1 pl-[23px]">
                          <Field icon={User} value={s.contact_name} label="contact name" />
                          <Field icon={Phone} value={s.phone} href={s.phone ? `tel:${s.phone.replace(/[^\d+]/g, "")}` : undefined} label="phone" />
                          <Field icon={Mail} value={s.email} href={s.email ? `mailto:${s.email}` : undefined} label="email" />
                          <Field icon={Globe} value={s.website} href={s.website ? `https://${s.website.replace(/^https?:\/\//, "")}` : undefined} label="website" />
                        </div>
                        {!s.phone && !s.email && <p className="mt-1.5 pl-[23px] text-[11px] text-ink-faint">{s.source === "permit" ? "No contact details in the permit record." : "No contact details yet."}</p>}
                        {s.source === "permit" && s.first_detected_permit && <p className="mt-1.5 pl-[23px] text-[11px] text-ink-faint">First seen on permit {s.first_detected_permit}</p>}
                        {s.source !== "permit" && (
                          <div className={`ml-[23px] mt-2 rounded-lg px-2.5 py-2 text-[11px] ${s.source === "web" ? "bg-amber-50 text-amber-900" : "bg-sky-50 text-sky-900"}`}>
                            <div className="flex items-center gap-1.5 font-semibold">
                              {s.source === "web" ? <><Search size={11} /> Found online{s.confidence ? ` · ${s.confidence} confidence` : ""} · verify before relying on it</> : <><FileText size={11} /> From a Calgary development application</>}
                            </div>
                            {s.evidence && <p className="mt-1 leading-snug opacity-90">{s.source === "web" ? `“${s.evidence}”` : s.evidence}</p>}
                            {s.source_url && <a href={s.source_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 underline decoration-dotted hover:opacity-80">{(() => { try { return new URL(s.source_url).hostname.replace(/^www\./, ""); } catch { return "source"; } })()} <ExternalLink size={10} /></a>}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              <Section title="Permit timeline" count={d.permits.length}>
                <ol className="relative ml-1.5 border-l border-slate-200">
                  {d.permits.map((pm) => (
                    <li key={pm.id} className="mb-5 ml-5 last:mb-0">
                      <span className={`absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${CAT_STYLE[pm.permit_category] ?? "bg-slate-400"}`} />
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-sm font-semibold capitalize text-ink">{pm.permit_category}</span>
                        <span className="font-mono text-xs text-ink-soft">{pm.municipal_permit_number}</span>
                        {pm.status && <span className="text-xs text-ink-faint">· {STATUS_LABEL[pm.status]}</span>}
                      </div>
                      <div className="mt-0.5 text-xs text-ink-faint">
                        {pm.issued_date ? `Issued ${fmtDate(pm.issued_date)}` : "Not issued"}{pm.applied_date ? ` · Applied ${fmtDate(pm.applied_date)}` : ""}
                      </div>
                      {pm.raw_description && <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{pm.raw_description}</p>}
                      {pm.source_url && (
                        <a href={pm.source_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-ink-faint hover:text-ink">
                          {pm.source} open data <ExternalLink size={11} />
                        </a>
                      )}
                    </li>
                  ))}
                </ol>
              </Section>

              <Section title="Address history" count={d.addresses.length}>
                <ul className="space-y-1.5">
                  {d.addresses.map((a) => (
                    <li key={a.raw_address} className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-mono text-xs text-ink-soft">{a.raw_address}</span>
                      <span className="shrink-0 text-xs text-ink-faint">{a.source} · {fmtDate(a.first_seen_at)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[11px] text-ink-faint">All spellings that were merged into <span className="font-mono">{p.normalized_address}</span>. First seen {fmtDate(p.first_seen_at)}.</p>
              </Section>
            </div>
          </>
        )}
      </aside>
    </>
  );
}
