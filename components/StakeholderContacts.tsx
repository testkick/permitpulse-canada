"use client";
import { useState } from "react";
import { BadgeCheck, Check, Globe, Linkedin, Loader2, Mail, MapPin, Pencil, Phone, Sparkles, User, X } from "lucide-react";
import CopyButton from "./CopyButton";

export type EnrichmentStatus = "pending" | "in_progress" | "enriched" | "partial" | "not_found" | "failed";
export interface ContactEntry {
  full_name: string | null; title: string | null; email: string | null; phone: string | null;
  linkedin_url: string | null; email_verified: boolean; source: string; kind: "person" | "inbox";
}
export interface EnrichableStakeholder {
  id: number; company_name: string; contact_name: string | null; phone: string | null; email: string | null; website: string | null;
  enrichment_status: EnrichmentStatus; enriched_at: string | null; enrichment_source: string | null; confidence_score: number | null;
  linkedin_url: string | null; domain: string | null; business_address: string | null; contacts_json: ContactEntry[]; manual_fields: string[];
}

const PILL: Record<EnrichmentStatus, [string, string]> = {
  enriched: ["Enriched", "bg-emerald-50 text-emerald-700 ring-emerald-600/20"],
  partial: ["Partial", "bg-amber-50 text-amber-700 ring-amber-600/20"],
  pending: ["Pending", "bg-slate-50 text-slate-500 ring-slate-400/20"],
  in_progress: ["Searching…", "bg-sky-50 text-sky-700 ring-sky-600/20"],
  not_found: ["Not Found", "bg-rose-50 text-rose-700 ring-rose-600/20"],
  failed: ["Lookup failed", "bg-rose-50 text-rose-700 ring-rose-600/20"],
};

export function StatusPill({ status, score }: { status: EnrichmentStatus; score?: number | null }) {
  const [label, cls] = PILL[status] ?? PILL.pending;
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ring-inset ${cls}`}
      title={score != null ? `Confidence ${score}/100` : undefined}>{label}</span>
  );
}

function Line({ icon: Icon, value, href, label }: { icon: any; value: string | null; href?: string; label: string }) {
  if (!value) return null;
  return (
    <div className="group flex min-w-0 items-center gap-2 text-sm">
      <Icon size={13} className="shrink-0 text-ink-faint" />
      {href ? <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="truncate text-ink-soft hover:text-ink hover:underline">{value}</a>
            : <span className="truncate text-ink-soft">{value}</span>}
      <CopyButton value={value} label={label} />
    </div>
  );
}

const ago = (iso: string | null) => {
  if (!iso) return "";
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

export default function StakeholderContacts({ s, onUpdate }: { s: EnrichableStakeholder; onUpdate: (next: Partial<EnrichableStakeholder>) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ contact_name: s.contact_name ?? "", email: s.email ?? "", phone: s.phone ?? "" });
  const [saving, setSaving] = useState(false);

  async function findContact() {
    setBusy(true); setMsg(null);
    onUpdate({ enrichment_status: "in_progress" });
    try {
      const res = await fetch(`/api/stakeholders/${s.id}/enrich`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const j = await res.json();
      if (!res.ok) { setMsg(j.error ?? "Lookup failed"); onUpdate({ enrichment_status: j.status ?? "failed" }); return; }
      if (j.stakeholder) onUpdate(j.stakeholder);
      else onUpdate({ enrichment_status: j.status });
      if (j.status === "not_found") setMsg("No website or contacts found for this company.");
      else if (j.copiedFrom) setMsg("Reused results from the same company elsewhere: no new lookup needed.");
    } catch {
      setMsg("Network error"); onUpdate({ enrichment_status: "failed" });
    } finally { setBusy(false); }
  }

  async function save() {
    setSaving(true); setMsg(null);
    const res = await fetch(`/api/stakeholders/${s.id}`, {
      method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ contact_name: form.contact_name || null, email: form.email || "", phone: form.phone || null }),
    });
    const j = await res.json();
    setSaving(false);
    if (!res.ok) { setMsg(j.error ?? "Could not save"); return; }
    onUpdate(j.stakeholder);
    setEditing(false);
  }

  const people = (s.contacts_json ?? []).filter((c) => c.kind === "person");
  const inboxes = (s.contacts_json ?? []).filter((c) => c.kind === "inbox");
  const canFind = ["pending", "failed"].includes(s.enrichment_status) || (s.enrichment_status === "not_found" && !s.enriched_at);
  const manual = (f: string) => s.manual_fields?.includes(f);
  const input = "h-8 w-full rounded-md border border-slate-200 px-2 text-sm focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200";

  return (
    <div className="pl-[23px]">
      {/* Company-level contact details (permit, enrichment or hand-edited) */}
      {editing ? (
        <div className="mt-2 grid grid-cols-3 gap-2">
          <input className={input} placeholder="Contact name" value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} />
          <input className={input} placeholder="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <input className={input} placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <div className="col-span-3 flex items-center gap-2">
            <button onClick={save} disabled={saving} className="inline-flex h-7 items-center gap-1 rounded-md bg-slate-900 px-2.5 text-xs font-semibold text-white disabled:opacity-60">
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save
            </button>
            <button onClick={() => { setEditing(false); setForm({ contact_name: s.contact_name ?? "", email: s.email ?? "", phone: s.phone ?? "" }); }}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-ink-soft hover:bg-slate-100"><X size={12} /> Cancel</button>
            <span className="text-[11px] text-ink-faint">Edited fields are kept even if the company is enriched again.</span>
          </div>
        </div>
      ) : (
        <div className="group/edit relative mt-2 grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-x-4 gap-y-1 pr-6">
          <Line icon={User} value={s.contact_name} label="contact name" />
          <Line icon={Phone} value={s.phone} href={s.phone ? `tel:${s.phone.replace(/[^\d+]/g, "")}` : undefined} label="phone" />
          <Line icon={Mail} value={s.email} href={s.email ? `mailto:${s.email}` : undefined} label="email" />
          <Line icon={Globe} value={s.website ? s.website.replace(/^https?:\/\//, "").replace(/\/$/, "") : null} href={s.website ? `https://${s.website.replace(/^https?:\/\//, "")}` : undefined} label="website" />
          <Line icon={MapPin} value={s.business_address} label="address" />
          {s.linkedin_url && (
            <a href={s.linkedin_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm text-ink-soft hover:text-ink hover:underline"><Linkedin size={13} className="text-ink-faint" />Company page</a>
          )}
          <button onClick={() => setEditing(true)} title="Edit contact details" className="absolute right-0 top-0 rounded p-1 text-ink-faint opacity-0 transition hover:bg-slate-100 hover:text-ink group-hover/edit:opacity-100 focus:opacity-100">
            <Pencil size={12} />
          </button>
          {(manual("contact_name") || manual("email") || manual("phone")) && (
            <span className="col-span-2 text-[10px] font-medium uppercase tracking-wide text-ink-faint">Edited by hand</span>
          )}
        </div>
      )}

      {/* Decision-makers found by enrichment */}
      {people.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-slate-100 pt-3">
          {people.map((c, i) => (
            <li key={`${c.email}-${i}`} className="rounded-lg bg-slate-50 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-ink">{c.full_name}</span>
                  {c.title && <span className="ml-1.5 text-xs text-ink-soft">{c.title}</span>}
                </div>
                {c.linkedin_url && <a href={c.linkedin_url} target="_blank" rel="noreferrer" title="LinkedIn profile" className="shrink-0 rounded p-1 text-[#0a66c2] hover:bg-white"><Linkedin size={14} /></a>}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                {c.email && (
                  <span className="group inline-flex min-w-0 items-center gap-1.5 text-xs text-ink-soft">
                    <Mail size={12} className="text-ink-faint" /><a href={`mailto:${c.email}`} className="truncate hover:underline">{c.email}</a>
                    {c.email_verified && <BadgeCheck size={13} className="text-emerald-600" aria-label="Verified email" />}
                    <CopyButton value={c.email} label="email" />
                  </span>
                )}
                {c.phone && (
                  <span className="group inline-flex items-center gap-1.5 text-xs text-ink-soft">
                    <Phone size={12} className="text-ink-faint" />{c.phone}<CopyButton value={c.phone} label="phone" />
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {inboxes.length > 0 && (
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${people.length ? "mt-2" : "mt-3 border-t border-slate-100 pt-3"}`}>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-faint">Company inboxes</span>
          {inboxes.map((c) => (
            <span key={c.email} className="group inline-flex items-center gap-1.5 text-xs text-ink-soft">
              <Mail size={12} className="text-ink-faint" /><a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a><CopyButton value={c.email!} label="email" />
            </span>
          ))}
        </div>
      )}

      {/* Action / status line */}
      <div className="mt-2.5 flex items-center gap-3">
        {canFind && (
          <button onClick={findContact} disabled={busy || s.enrichment_status === "in_progress"}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-ink shadow-sm transition hover:border-slate-400 disabled:opacity-60">
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            {busy ? "Finding contacts…" : s.enrichment_status === "failed" ? "Try again" : "Find Contact"}
          </button>
        )}
        {s.enriched_at && !busy && (
          <span className="text-[11px] text-ink-faint">
            Looked up {ago(s.enriched_at)}{s.enrichment_source && s.enrichment_source !== "manual" ? ` via ${s.enrichment_source.replace(/\+/g, ", ").replace(/_/g, " ")}` : ""}
            {s.confidence_score != null ? ` · confidence ${s.confidence_score}` : ""}
          </span>
        )}
        {msg && <span className="text-[11px] text-ink-soft">{msg}</span>}
      </div>
    </div>
  );
}
