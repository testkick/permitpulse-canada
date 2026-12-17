"use client";
import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet.markercluster";
import { SCALE_COLOR, SCALE_LABEL, type ProjectListItem } from "@/lib/types";
import { money, titleAddress } from "@/lib/format";

const CANADA: L.LatLngBoundsExpression = [[43.3, -124.5], [53.9, -73.2]];
const INITIALS = { single_family: "SF", multi_family: "MF", big_building: "BB" } as const;

function pinIcon(p: ProjectListItem, active: boolean, hot = false) {
  const color = p.scale_category ? SCALE_COLOR[p.scale_category] : "#64748b";
  return L.divIcon({
    className: "",
    html: `<div class="pp-pin${active ? " is-active" : ""}${hot ? " is-hot" : ""}" style="background:${color}">${p.scale_category ? INITIALS[p.scale_category] : "?"}</div>`,
    iconSize: [26, 26], iconAnchor: [13, 13],
  });
}

export default function MapView({ projects, activeId, hoverId, hotIds, onSelect, fitKey }: {
  projects: ProjectListItem[]; activeId: number | null; hoverId: number | null; hotIds: Set<number>;
  onSelect: (id: number) => void; fitKey: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const cluster = useRef<L.MarkerClusterGroup | null>(null);
  const markers = useRef(new Map<number, { m: L.Marker; p: ProjectListItem }>());
  const lastFit = useRef<string>("");
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: false, preferCanvas: false }).fitBounds(CANADA);
    L.control.zoom({ position: "bottomright" }).addTo(m);
    L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      maxZoom: 19, subdomains: "abcd",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
    }).addTo(m);
    cluster.current = L.markerClusterGroup({
      showCoverageOnHover: false, maxClusterRadius: 48, spiderfyOnMaxZoom: true,
      iconCreateFunction: (c) => {
        const n = c.getChildCount();
        const size = n < 10 ? 34 : n < 50 ? 40 : 48;
        return L.divIcon({ className: "", html: `<div class="pp-cluster" style="width:${size}px;height:${size}px">${n}</div>`, iconSize: [size, size] });
      },
    }).addTo(m);
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  // Rebuild markers whenever the filtered set changes
  useEffect(() => {
    const c = cluster.current, m = map.current;
    if (!c || !m) return;
    c.clearLayers();
    markers.current.clear();
    const pts: L.LatLng[] = [];
    for (const p of projects) {
      if (p.lat == null || p.lng == null) continue;
      const mk = L.marker([p.lat, p.lng], { icon: pinIcon(p, p.id === activeId, hotIds.has(p.id)), riseOnHover: true });
      mk.bindTooltip(
        `<div style="font-weight:600">${titleAddress(p.normalized_address)}</div><div style="color:#475569">${p.scale_category ? SCALE_LABEL[p.scale_category] : ""} · ${money(p.declared_value_cad)}</div>`,
        { direction: "top", offset: [0, -14], className: "pp-tip" },
      );
      mk.on("click", () => onSelectRef.current(p.id));
      markers.current.set(p.id, { m: mk, p });
      pts.push(mk.getLatLng());
    }
    c.addLayers([...markers.current.values()].map((x) => x.m));
    if (lastFit.current !== fitKey) {
      lastFit.current = fitKey;
      if (pts.length) m.fitBounds(L.latLngBounds(pts).pad(0.15), { maxZoom: 15, animate: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, fitKey, hotIds]);

  // Highlight active / hovered pin without rebuilding
  useEffect(() => {
    markers.current.forEach(({ m, p }, id) => {
      const on = id === activeId || id === hoverId;
      m.setIcon(pinIcon(p, on, hotIds.has(id)));
      m.setZIndexOffset(on ? 1000 : 0);
    });
  }, [activeId, hoverId]);

  // Bring the selected project into view (unclustering if needed)
  useEffect(() => {
    if (activeId == null) return;
    const entry = markers.current.get(activeId);
    if (entry && cluster.current && map.current) {
      cluster.current.zoomToShowLayer(entry.m, () => map.current!.panTo(entry.m.getLatLng(), { animate: true }));
    }
  }, [activeId]);

  return <div ref={el} className="h-full w-full" />;
}
