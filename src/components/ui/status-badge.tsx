import { cn } from "@/lib/cn";

export type BadgeTone = "ok" | "warning" | "locked" | "neutral";

interface StatusBadgeProps {
  readonly label: string;
  readonly tone?: BadgeTone;
}

const TONE_STYLES: Readonly<Record<BadgeTone, string>> = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  locked: "border-slate-300 bg-slate-100 text-slate-700",
  neutral: "border-sky-200 bg-sky-50 text-sky-800",
};

export function StatusBadge({
  label,
  tone = "neutral",
}: StatusBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-tight",
        TONE_STYLES[tone],
      )}
    >
      {label}
    </span>
  );
}
