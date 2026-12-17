"use client";
// Map: MapLibre GL + OpenFreeMap vector tiles (free, no API key, no usage limits, commercial use OK).
// Pins are one clustered GeoJSON source; active/hover/hot are driven by properties + feature-state,
// so hovering a card never rebuilds the layer.
import { useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type MapLayerMouseEvent } from "maplibre-gl";
import { SCALE_COLOR, SCALE_LABEL, type ProjectListItem } from "@/lib/types";
import { money, titleAddress } from "@/lib/format";

const STYLE_URL = process.env.NEXT_PUBLIC_MAP_STYLE_URL ?? "https://tiles.openfreemap.org/styles/positron";
const CANADA: [[number, number], [number, number]] = [[-124.5, 43.3], [-73.2, 53.9]];
const SRC = "projects";

function toGeoJSON(projects: ProjectListItem[], hotIds: Set<number>): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: projects.filter((p) => p.lat != null && p.lng != null).map((p) => ({
      type: "Feature",
      id: p.id,
      geometry: { type: "Point", coordinates: [p.lng!, p.lat!] },
      properties: {
        id: p.id,
        color: p.scale_category ? SCALE_COLOR[p.scale_category] : "#64748b",
        hot: hotIds.has(p.id) ? 1 : 0,
        title: titleAddress(p.normalized_address),
        sub: `${p.scale_category ? SCALE_LABEL[p.scale_category] : ""} · ${money(p.declared_value_cad)}`,
      },
    })),
  };
}

export default function MapView({ projects, activeId, hoverId, hotIds, onSelect, fitKey }: {
  projects: ProjectListItem[]; activeId: number | null; hoverId: number | null; hotIds: Set<number>;
  onSelect: (id: number) => void; fitKey: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const lastFit = useRef("");
  const highlighted = useRef<Set<number>>(new Set());
  const data = useRef<GeoJSON.FeatureCollection>({ type: "FeatureCollection", features: [] });
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [failed, setFailed] = useState<string | null>(null);

  // ---- init once
  useEffect(() => {
    if (!el.current || map.current) return;
    // MapLibre needs WebGL; without it (locked-down machines, some VMs) the constructor throws.
    // Fail inside the map panel instead of taking the whole dashboard down.
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({ container: el.current, style: STYLE_URL, bounds: CANADA, attributionControl: { compact: false } });
    } catch (e) {
      setFailed((e as Error).message || "WebGL unavailable");
      return;
    }
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: "pp-tip" });

    m.on("load", () => {
      m.addSource(SRC, { type: "geojson", data: data.current, cluster: true, clusterRadius: 44, clusterMaxZoom: 14, promoteId: "id" });
      m.addLayer({
        id: "clusters", type: "circle", source: SRC, filter: ["has", "point_count"],
        paint: {
          "circle-color": "rgba(15,23,42,0.88)",
          "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 25, 200, 30],
          "circle-stroke-width": 3, "circle-stroke-color": "rgba(255,255,255,0.9)",
        },
      });
      m.addLayer({
        id: "cluster-count", type: "symbol", source: SRC, filter: ["has", "point_count"],
        layout: { "text-field": ["get", "point_count_abbreviated"], "text-size": 12, "text-font": ["Noto Sans Bold"] },
        paint: { "text-color": "#fff" },
      });
      // HOT buy-window halo
      m.addLayer({
        id: "pins-hot", type: "circle", source: SRC, filter: ["all", ["!", ["has", "point_count"]], ["==", ["get", "hot"], 1]],
        paint: { "circle-radius": 15, "circle-color": "rgba(251,146,60,0.25)", "circle-stroke-width": 2.5, "circle-stroke-color": "#fb923c" },
      });
      m.addLayer({
        id: "pins", type: "circle", source: SRC, filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": ["case", ["boolean", ["feature-state", "active"], false], 11, 7.5],
          "circle-stroke-width": ["case", ["boolean", ["feature-state", "active"], false], 3.5, 2],
          "circle-stroke-color": ["case", ["boolean", ["feature-state", "active"], false], "#0f172a", "#ffffff"],
        },
      });

      m.on("click", "clusters", async (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (!f) return;
        const zoom = await (m.getSource(SRC) as GeoJSONSource).getClusterExpansionZoom(f.properties!.cluster_id);
        m.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom });
      });
      m.on("click", "pins", (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id;
        if (id != null) onSelectRef.current(Number(id));
      });
      m.on("mouseenter", "pins", (e: MapLayerMouseEvent) => {
        m.getCanvas().style.cursor = "pointer";
        const f = e.features?.[0];
        if (!f) return;
        tip.setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number])
          .setHTML(`<div style="font-weight:600">${f.properties!.title}</div><div style="color:#475569">${f.properties!.sub}</div>`)
          .addTo(m);
      });
      m.on("mouseleave", "pins", () => { m.getCanvas().style.cursor = ""; tip.remove(); });
      m.on("mouseenter", "clusters", () => { m.getCanvas().style.cursor = "pointer"; });
      m.on("mouseleave", "clusters", () => { m.getCanvas().style.cursor = ""; });

      ready.current = true;
      sync();
    });
    map.current = m;
    return () => { m.remove(); map.current = null; ready.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- push data + fit when the filtered set changes
  function sync() {
    const m = map.current;
    if (!m || !ready.current) return;
    (m.getSource(SRC) as GeoJSONSource).setData(data.current);
    if (lastFit.current !== fitKey) {
      lastFit.current = fitKey;
      const pts = data.current.features.map((f) => (f.geometry as GeoJSON.Point).coordinates as [number, number]);
      if (pts.length) {
        const b = pts.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(pts[0], pts[0]));
        m.fitBounds(b, { padding: 60, maxZoom: 14, duration: 600 });
      }
    }
  }
  useEffect(() => {
    data.current = toGeoJSON(projects, hotIds);
    sync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, hotIds, fitKey]);

  // ---- active / hover highlight via feature-state
  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    const next = new Set([activeId, hoverId].filter((x): x is number => x != null));
    highlighted.current.forEach((id) => { if (!next.has(id)) m.setFeatureState({ source: SRC, id }, { active: false }); });
    next.forEach((id) => m.setFeatureState({ source: SRC, id }, { active: true }));
    highlighted.current = next;
  }, [activeId, hoverId, projects]);

  // ---- bring the selected project into view (zooms past clustering)
  useEffect(() => {
    const m = map.current;
    if (!m || activeId == null) return;
    const p = projects.find((x) => x.id === activeId);
    if (p?.lat != null && p.lng != null) m.flyTo({ center: [p.lng, p.lat], zoom: Math.max(m.getZoom(), 15), duration: 700 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  return (
    <div className="relative h-full w-full">
      <div ref={el} className="h-full w-full" />
      {failed && (
        <div className="absolute inset-0 grid place-items-center bg-slate-100 p-8 text-center">
          <div className="max-w-sm">
            <div className="text-sm font-semibold text-ink">The map can't run in this browser</div>
            <p className="mt-1.5 text-sm text-ink-soft">It needs WebGL, which is turned off or unavailable here. The project list, filters and details all still work.</p>
          </div>
        </div>
      )}
    </div>
  );
}
