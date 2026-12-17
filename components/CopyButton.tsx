"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";

export default function CopyButton({ value, label }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" title={`Copy ${label ?? value}`}
      onClick={async (e) => { e.stopPropagation(); await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1200); }}
      className="rounded p-1 text-ink-faint opacity-0 transition hover:bg-slate-100 hover:text-ink group-hover:opacity-100 focus:opacity-100">
      {done ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
    </button>
  );
}
