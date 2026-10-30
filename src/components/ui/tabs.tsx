"use client";
import { Tabs as T } from "radix-ui";

export const Tabs = T.Root;
export const TabsContent = T.Content;

export function TabsList({ items, variant = "underline", label }: {
  items: { value: string; label: string; disabled?: boolean }[];
  variant?: "underline" | "segmented";
  label: string;
}) {
  const seg = variant === "segmented";
  return (
    <T.List aria-label={label} className={seg ? "inline-flex rounded-md bg-sunken p-1" : "flex gap-6 border-b border-border"}>
      {items.map((it) => (
        <T.Trigger
          key={it.value}
          value={it.value}
          disabled={it.disabled}
          className={
            seg
              ? `h-8 rounded px-3 text-sm text-muted data-[state=active]:bg-surface data-[state=active]:text-fg
                 focus-visible:outline-2 focus-visible:outline-accent disabled:text-disabled`
              : `-mb-px border-b-2 border-transparent pb-2.5 text-sm font-medium text-muted hover:text-fg
                 data-[state=active]:border-accent data-[state=active]:text-fg
                 focus-visible:outline-2 focus-visible:outline-accent disabled:text-disabled`
          }
        >
          {it.label}
        </T.Trigger>
      ))}
    </T.List>
  );
}
