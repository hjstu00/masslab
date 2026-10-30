"use client";
import { Dialog as D } from "radix-ui";
import { Button } from "./button";

export function ConfirmDialog({ trigger, title, description, confirmLabel, danger, onConfirm }: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}) {
  return (
    <D.Root>
      <D.Trigger asChild>{trigger}</D.Trigger>
      <D.Portal>
        <D.Overlay className="fixed inset-0 bg-black/60" />
        <D.Content className="fixed left-1/2 top-1/2 w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-surface p-6 shadow-pop">
          <D.Title className="text-lg font-semibold text-fg">{title}</D.Title>
          <D.Description className="mt-2 text-sm text-muted">{description}</D.Description>
          <div className="mt-6 flex justify-end gap-2">
            <D.Close asChild><Button variant="secondary">취소</Button></D.Close>
            <D.Close asChild>
              <Button variant={danger ? "danger" : "primary"} onClick={onConfirm}>{confirmLabel}</Button>
            </D.Close>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
