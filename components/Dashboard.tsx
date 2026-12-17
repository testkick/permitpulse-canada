"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Activity } from "lucide-react";
import FilterBar from "./FilterBar";
import ProjectCard from "./ProjectCard";
import ProjectDrawer from "./ProjectDrawer";
import { money } from "@/lib/format";
import type { Filters, LeadStage, ProjectListItem, Scale, Status } from "@/lib/types";

const MapView = dynamic(() => import("./MapView"), { ssr: false, loading: () => <div className="h-full w-full animate-pulse bg-slate-100" /> });

function filtersFromParams(sp: URLSearchParams): Filters {
  return {
    scales: (sp.get("scale") ?? "").split(",").filter(Boolean) as Scale[],
    city: sp.get("city") ?? "",
    stage: (sp.get("stage") ?? "") as Status | "",
    minValue: Number(sp.get("minValue") ?? 0),
    recent: sp.get("recent") === "1",
  };
}
function filtersToQuery(f: Filters) {
  const q = new URLSearchParams();
  if (f.scales.length) q.set("scale", f.scales.join(","));
  if (f.city) q.set("city", f.city);
  if (f.stage) q.set("stage", f.stage);
  if (f.minValue) q.set("minValue", String(f.minValue));
  if (f.recent) q.set("recent", "1");
  return q;
}

export default function Dashboard() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [filters, setFilters] = useState<Filters>(() => filtersFromParams(new URLSearchParams(sp.toString())));
  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [cities, setCities] = useState<{ city: string; n: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<number | null>(sp.get("p") ? Number(sp.get("p")) : null);
  const [hoverId, setHoverId] = useState<number | null>(null);
  const cardRefs = useRef(new Map<number, HTMLButtonElement>());

  const query = useMemo(() => filtersToQuery(filters), [filters]);

  useEffect(() => {
    const q = new URLSearchParams(query);
    if (activeId != null) q.set("p", String(activeId));
    router.replace(`${pathname}${q.toString() ? `?${q}` : ""}`, { scroll: false });
  }, [query, activeId, pathname, router]);

  useEffect(() => {
    const ctl = new AbortController();
    setLoading(true);
    const api = new URLSearchParams(query);
    api.delete("recent");
    if (filters.recent) api.set("recentDays", "7");
    fetch(`/api/projects?${api}`, { signal: ctl.signal })
      .then((r) => r.json())
      .then((j) => { setProjects(j.projects); setCities(j.cities); setLoading(false); })
      .catch((e) => { if (e.name !== "AbortError") setLoading(false); });
    return () => ctl.abort();
  }, [query, filters.recent]);

  const select = useCallback((id: number) => {
    setActiveId(id);
    cardRefs.current.get(id)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  const onLeadChange = useCallback((id: number, stage: LeadStage) => {
    setProjects((ps) => ps.map((p) => (p.id === id ? { ...p, lead_stage: stage } : p)));
  }, []);

  const totalValue = projects.reduce((s, p) => s + (p.declared_value_cad ?? 0), 0);
  const fresh = projects.filter((p) => p.days_since_update <= 7).length;
  const unmapped = projects.filter((p) => p.lat == null).length;

  return (
    <div className="flex h-screen flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-white"><Activity size={17} strokeWidth={2.5} /></div>
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-tight">PermitPulse <span className="font-normal text-ink-soft">Canada</span></div>
            <div className="text-[11px] text-ink-faint">Active construction projects from municipal open data</div>
          </div>
        </div>
        <div className="flex items-center gap-6 text-sm">
          <Stat label="Projects" value={loading ? "…" : projects.length.toLocaleString()} />
          <Stat label="Declared value" value={loading ? "…" : money(totalValue)} />
          <Stat label="Updated ≤ 7 days" value={loading ? "…" : String(fresh)} accent />
        </div>
      </header>

      <FilterBar filters={filters} cities={cities} onChange={setFilters} />

      <main className="flex min-h-0 flex-1">
        <section className="flex w-[44%] min-w-[420px] max-w-[620px] flex-col border-r border-slate-200 bg-slate-50">
          <div className="flex items-center justify-between px-5 py-2.5 text-xs text-ink-soft">
            <span>{loading ? "Loading…" : `${projects.length} project${projects.length === 1 ? "" : "s"} · sorted by most recent activity`}</span>
            {unmapped > 0 && <span className="text-ink-faint">{unmapped} not yet geocoded</span>}
          </div>
          <div className="scrollbar-thin flex-1 space-y-2.5 overflow-y-auto px-5 pb-5">
            {!loading && projects.length === 0 && (
              <div className="mt-16 text-center text-sm text-ink-faint">No projects match these filters.</div>
            )}
            {projects.map((p) => (
              <ProjectCard key={p.id} p={p} active={p.id === activeId || p.id === hoverId}
                ref={(el) => { if (el) cardRefs.current.set(p.id, el); else cardRefs.current.delete(p.id); }}
                onClick={() => setActiveId(p.id)} onHover={setHoverId} />
            ))}
          </div>
        </section>
        <section className="relative flex-1">
          <MapView projects={projects} activeId={activeId} hoverId={hoverId} onSelect={select} fitKey={query.toString()} />
          <Legend />
        </section>
      </main>

      <ProjectDrawer id={activeId} onClose={() => setActiveId(null)} onLeadChange={onLeadChange} />
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="text-right leading-tight">
      <div className={`font-semibold tabular-nums ${accent ? "text-emerald-700" : "text-ink"}`}>{value}</div>
      <div className="text-[11px] text-ink-faint">{label}</div>
    </div>
  );
}

function Legend() {
  const items: [string, string][] = [["#0d9488", "Single-Family"], ["#7c3aed", "Multi-Family"], ["#ea580c", "Big Building"]];
  return (
    <div className="pointer-events-none absolute left-4 top-4 z-[500] rounded-lg bg-white/95 px-3 py-2 text-xs shadow-md ring-1 ring-slate-200">
      {items.map(([c, l]) => (
        <div key={l} className="flex items-center gap-2 py-0.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />{l}</div>
      ))}
    </div>
  );
}
