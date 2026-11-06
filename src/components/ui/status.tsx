import { AlertTriangle, CheckCircle2, Hourglass, PencilLine, XCircle, Info } from "lucide-react";

export type ProjectStatus = "draft" | "analyzing" | "done" | "needs_check" | "failed";

const STATUS = {
  draft: { label: "작성중", cls: "text-muted", Icon: PencilLine },
  analyzing: { label: "분석중", cls: "text-warning", Icon: Hourglass },
  done: { label: "완료", cls: "text-success", Icon: CheckCircle2 },
  needs_check: { label: "확인필요", cls: "text-danger", Icon: AlertTriangle },
  failed: { label: "실패", cls: "text-danger", Icon: XCircle },
} as const;

// 색만으로 구분하지 않도록 항상 아이콘과 글자를 함께 쓴다.
export function StatusChip({ status }: { status: ProjectStatus }) {
  const { label, cls, Icon } = STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${cls}`}>
      <Icon className={`size-3.5 ${status === "analyzing" ? "animate-pulse motion-reduce:animate-none" : ""}`} aria-hidden />
      {label}
    </span>
  );
}

export function TypeBadge({ type }: { type: "AI" | "DESIGNER" | "PLANNING" }) {
  return <span className="inline-flex h-5 items-center rounded-full border border-accent px-2.5 text-xs font-semibold text-accent">{type}</span>;
}

const BANNER = {
  info: { cls: "border-border bg-surface", Icon: Info, role: undefined },
  progress: { cls: "border-dashed border-warning/60 bg-bg-alt", Icon: Hourglass, role: "status" },
  warning: { cls: "border-warning/60 bg-surface", Icon: AlertTriangle, role: undefined },
} as const;

export function Banner({ kind = "info", title, children }: { kind?: keyof typeof BANNER; title: string; children?: React.ReactNode }) {
  const { cls, Icon, role } = BANNER[kind];
  return (
    <div role={role} data-log-show="banner" className={`flex gap-3 rounded-lg border p-4 ${cls}`}>
      <Icon className={`mt-0.5 size-5 shrink-0 ${kind === "info" ? "text-accent" : "text-warning"}`} aria-hidden />
      <div>
        <p className="text-sm font-semibold text-fg">{title}</p>
        {children && <div className="mt-1 text-sm text-muted">{children}</div>}
      </div>
    </div>
  );
}
