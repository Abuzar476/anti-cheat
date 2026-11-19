"use client";

import { clsx, type ClassValue } from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import { STATUS_THEME, type StatusColor } from "@/lib/config";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "success";
type ButtonSize = "sm" | "md" | "lg";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-white text-neutral-950 hover:bg-neutral-100 active:bg-neutral-200 shadow-sm border border-transparent font-medium",
  secondary:
    "border border-white/12 bg-white/[0.04] text-neutral-200 hover:border-white/25 hover:bg-white/[0.08]",
  ghost: "text-neutral-400 hover:text-white hover:bg-white/[0.06]",
  danger:
    "border border-rose-500/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20",
  success:
    "border border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs gap-1.5",
  md: "h-9 px-4 text-xs gap-2",
  lg: "h-11 px-5 text-sm gap-2.5",
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  loading,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={cn(
        "inline-flex items-center justify-center rounded-lg font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/50 disabled:cursor-not-allowed disabled:opacity-40",
        variants[variant],
        sizes[size],
        className,
      )}
    >
      {loading ? (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : null}
      {children}
    </button>
  );
}

export function Panel({
  children,
  className,
  as: Tag = "section",
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "div" | "article" | "aside";
}) {
  return <Tag className={cn("panel", className)}>{children}</Tag>;
}

export function Micro({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("micro", className)}>{children}</span>;
}

export function StatusPill({
  status,
  className,
  showDot = true,
  label,
}: {
  status: StatusColor;
  className?: string;
  showDot?: boolean;
  label?: string;
}) {
  const theme = STATUS_THEME[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]",
        theme.border,
        theme.bg,
        theme.text,
        className,
      )}
    >
      {showDot ? <span className={cn("h-1.5 w-1.5 rounded-full", theme.dot)} /> : null}
      {label ?? theme.label}
    </span>
  );
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "cyan" | "amber" | "rose" | "emerald" | "violet";
  className?: string;
}) {
  const tones = {
    neutral: "border-white/10 bg-white/[0.04] text-neutral-300",
    cyan: "border-white/15 bg-white/[0.06] text-neutral-200",
    amber: "border-amber-400/20 bg-amber-400/[0.06] text-amber-200/90",
    rose: "border-rose-400/20 bg-rose-400/[0.06] text-rose-200/90",
    emerald: "border-emerald-400/20 bg-emerald-400/[0.06] text-emerald-200/90",
    violet: "border-violet-400/20 bg-violet-400/[0.06] text-violet-200/90",
  } as const;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium tracking-[0.06em]",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Progress({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn("h-1 w-full overflow-hidden rounded-full bg-white/10", className)}>
      <div
        className="h-full rounded-full bg-neutral-300 transition-[width] duration-300"
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/10 bg-white/[0.01] px-6 py-10 text-center",
        className,
      )}
    >
      {icon ? <div className="text-neutral-500">{icon}</div> : null}
      <p className="text-xs font-medium text-neutral-300">{title}</p>
      <p className="max-w-sm text-[11px] leading-relaxed text-neutral-500">{description}</p>
      {action}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-white/[0.05]", className)} />;
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <p className="text-xs font-medium text-neutral-200">{label}</p>
        {description ? <p className="mt-0.5 text-[11px] text-neutral-500">{description}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative mt-0.5 h-5 w-9 shrink-0 rounded-full border transition-colors",
          checked ? "border-white/40 bg-white/20" : "border-white/10 bg-white/[0.05]",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 rounded-full transition-transform",
            checked ? "left-[18px] bg-white" : "left-0.5 bg-neutral-400",
          )}
          style={{ height: 14, width: 14 }}
        />
      </button>
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="flex items-center justify-between text-xs font-medium text-neutral-300">
        {label}
        {hint ? <span className="font-mono text-[10px] text-neutral-400">{hint}</span> : null}
      </span>
      <span className="mt-1.5 block">{children}</span>
    </label>
  );
}

export function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function formatDateTime(value: string): string {
  const date = new Date(value);
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
