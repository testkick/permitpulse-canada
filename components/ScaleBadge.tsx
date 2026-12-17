import { SCALE_LABEL, type Scale } from "@/lib/types";

const STYLES: Record<Scale, string> = {
  single_family: "bg-teal-50 text-teal-700 ring-teal-600/20",
  multi_family: "bg-violet-50 text-violet-700 ring-violet-600/20",
  big_building: "bg-orange-50 text-orange-700 ring-orange-600/20",
};

export default function ScaleBadge({ scale, size = "sm" }: { scale: Scale | null; size?: "sm" | "md" }) {
  if (!scale) return null;
  return (
    <span className={`inline-flex items-center rounded-full font-medium ring-1 ring-inset ${STYLES[scale]} ${size === "md" ? "px-2.5 py-1 text-xs" : "px-2 py-0.5 text-[11px]"}`}>
      {SCALE_LABEL[scale]}
    </span>
  );
}
