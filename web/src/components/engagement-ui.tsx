import type { EngagementTask } from "@/lib/api";
import { HEALTH, initials, type Health } from "@/lib/engagements";

// PQP's client portal look: a 270° gauge, a status pill with its dot, a segmented milestone track and
// initial avatars. Colours come from the app's own status tokens.

// The gauge: an open ring from bottom left round to bottom right, filled to `value` percent.
export function Gauge({ value, health, size = 200, stroke = 14, children }: {
  value: number; health: Health; size?: number; stroke?: number; children?: React.ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const arc = c * 0.75;
  const filled = arc * Math.min(100, Math.max(0, value)) / 100;
  return (
    <div className="relative flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="rotate-[135deg]" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-sunken)" strokeWidth={stroke}
          strokeDasharray={`${arc} ${c}`} strokeLinecap="round" />
        {filled > 0 && (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={HEALTH[health].color} strokeWidth={stroke}
            strokeDasharray={`${filled} ${c}`} strokeLinecap="round" className="motion-safe:transition-[stroke-dasharray] motion-safe:duration-700" />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

export function HealthPill({ health, label }: { health: Health; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold"
      style={{ background: HEALTH[health].soft, color: HEALTH[health].color }}>
      <span aria-hidden="true" className="size-1.5 rounded-full" style={{ background: HEALTH[health].color }} />
      {label}
    </span>
  );
}

// One segment per task: done in green, under way in amber, still to come in grey.
export function MilestoneTrack({ tasks }: { tasks: Pick<EngagementTask, "id" | "status">[] }) {
  return (
    <div className="flex gap-1" aria-hidden="true">
      {tasks.map((t) => (
        <span key={t.id} className={`h-1.5 flex-1 rounded-sm ${t.status === "done" ? "bg-ok" : t.status === "in_progress" ? "bg-wait" : "bg-sunken"}`} />
      ))}
    </div>
  );
}

// Initials scale with the circle, so two letters never touch its edge in a small avatar.
const initialsSize = (size: number) => Math.min(12, Math.round(size * 0.38));

export function Avatar({ name, size = 36 }: { name: string | null; size?: number }) {
  return name ? (
    <span aria-hidden="true" className="flex shrink-0 items-center justify-center rounded-full bg-ink font-bold text-white"
      style={{ width: size, height: size, fontSize: initialsSize(size) }}>{initials(name)}</span>
  ) : (
    <span aria-hidden="true" className="flex shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong font-bold text-faint"
      style={{ width: size, height: size, fontSize: initialsSize(size) }}>?</span>
  );
}

// The dark hero band of the portal: navy with two soft glows.
export const HERO_BACKGROUND = "radial-gradient(115% 85% at 84% -14%, #173d63 0%, rgba(23,61,99,0) 55%), "
  + "radial-gradient(85% 70% at -12% 112%, #0d2b45 0%, rgba(13,43,69,0) 58%), var(--color-nav)";

// A client's mark: its initials on a tile whose colour is fixed by its name, so each client keeps its colour.
const MONOGRAM = [
  ["#e0ecff", "#1d4ed8"], ["#ede7fe", "#6d28d9"], ["#dcf5ee", "#0f766e"], ["#ffe8d9", "#c2410c"],
  ["#fde4f1", "#be185d"], ["#e5f3d7", "#4d7c0f"], ["#e4e9f2", "#334155"], ["#dff3fb", "#0369a1"],
] as const;

export function Monogram({ name, size = 40 }: { name: string; size?: number }) {
  const hue = [...name].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % MONOGRAM.length;
  const [bg, fg] = MONOGRAM[hue];
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center justify-center rounded-xl font-semibold tracking-tight"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: size * 0.36 }}>
      {initials(name)}
    </span>
  );
}

// Overlapping initials for a team, with a count for those beyond the first few.
export function AvatarStack({ names, max = 4, size = 28 }: { names: string[]; max?: number; size?: number }) {
  if (!names.length) return <span className="text-xs text-faint">No one yet</span>;
  return (
    <span className="flex -space-x-1" title={names.join(", ")}>
      {names.slice(0, max).map((n) => <span key={n} className="rounded-full ring-2 ring-card"><Avatar name={n} size={size} /></span>)}
      {names.length > max && (
        <span className="flex items-center justify-center rounded-full bg-sunken font-bold text-muted ring-2 ring-card"
          style={{ width: size, height: size, fontSize: initialsSize(size) }}>+{names.length - max}</span>
      )}
    </span>
  );
}
