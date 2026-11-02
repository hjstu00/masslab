"use client";
import { useEffect, useId, useRef, type InputHTMLAttributes } from "react";

const inputCls = `h-10 w-full rounded-md border bg-sunken px-3 text-sm text-fg placeholder:text-muted
  focus:border-accent focus:outline-2 focus:outline-accent/40 disabled:cursor-not-allowed disabled:text-disabled`;

type FieldProps = { label: string; hint?: string; error?: string };

function Frame({ id, label, hint, error, children }: FieldProps & { id: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted">{label}</label>
      {children}
      {(error || hint) && (
        <p id={`${id}-msg`} className={`text-xs ${error ? "text-danger" : "text-muted"}`}>{error ?? hint}</p>
      )}
    </div>
  );
}

export function TextField({ label, hint, error, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <Frame id={id} label={label} hint={hint} error={error}>
      <input
        id={id}
        aria-invalid={!!error || undefined}
        aria-describedby={error || hint ? `${id}-msg` : undefined}
        className={`${inputCls} ${error ? "border-danger" : "border-border-input"}`}
        {...rest}
      />
    </Frame>
  );
}

type NumberProps = FieldProps & {
  value: number;
  onChange: (v: number) => void;
  unit: string;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
};

// 원본처럼 초점이 있을 때 마우스 휠로 값을 바꾼다. React 의 onWheel 은 passive 라 기본 동작을 못 막아서 직접 등록한다.
export function NumberField({ label, hint, error, value, onChange, unit, min, max, step = 1, disabled }: NumberProps) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const out = (min !== undefined && value < min) || (max !== undefined && value > max);
  const msg = error ?? (out ? `${min ?? "-∞"} ~ ${max ?? "∞"} 범위로 입력하세요` : undefined);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (document.activeElement !== el) return;
      e.preventDefault();
      const next = +(value + (e.deltaY < 0 ? step : -step)).toFixed(6);
      onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [value, step, min, max, onChange]);

  return (
    <Frame id={id} label={label} hint={hint} error={msg}>
      <div className="relative">
        <input
          ref={ref}
          id={id}
          type="number"
          inputMode="decimal"
          value={Number.isNaN(value) ? "" : value}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          aria-invalid={!!msg || undefined}
          aria-describedby={msg || hint ? `${id}-msg` : undefined}
          onChange={(e) => onChange(e.target.valueAsNumber)}
          className={`${inputCls} ${unit.length > 3 ? "pr-20" : "pr-10"} tabular-nums ${msg ? "border-danger" : "border-border-input"}`}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">{unit}</span>
      </div>
    </Frame>
  );
}
