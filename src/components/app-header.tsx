"use client";
import { Bell, Building2, LogOut, Menu, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { createProject, signOut } from "@/lib/data";
import type { ProjectType } from "@/lib/types";
import { Button } from "./ui/button";

const TYPES: { type: ProjectType; title: string; body: string; ready: boolean }[] = [
  { type: "AI", title: "자동 배치", body: "필지만 고르면 법규 안에서 배치안 여러 개를 계산합니다.", ready: true },
  { type: "DESIGNER", title: "직접 설계", body: "동을 직접 놓고 법규 검토를 받습니다.", ready: false },
  { type: "PLANNING", title: "배치안 검토", body: "CAD 배치안을 올려 3D로 확인합니다.", ready: false },
];

export function NewProjectButton({ label = "새 프로젝트" }: { label?: string }) {
  const router = useRouter();
  const start = async (t: ProjectType) => router.push(`/projects/${(await createProject(t)).id}/setup`);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button size="sm" aria-label={label}><Plus className="size-4" aria-hidden /><span className="hidden sm:inline">{label}</span></Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className="z-50 w-[min(640px,calc(100vw-32px))] rounded-lg border border-border bg-surface p-4 shadow-pop">
          <p className="mb-3 text-sm font-semibold">어떤 방식으로 시작할까요?</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {TYPES.map((t) => (
              <div key={t.type} className="flex flex-col gap-2 rounded-md border border-border bg-bg p-3">
                <p className="text-sm font-semibold text-accent">{t.title}</p>
                <p className="flex-1 text-xs text-muted">{t.body}</p>
                <Button size="sm" variant="secondary" disabled={!t.ready} onClick={() => start(t.type)}>
                  {t.ready ? "시작" : "준비 중"}
                </Button>
              </div>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const NAV = [
  { href: "/projects", label: "프로젝트" },
  { href: "/files", label: "파일" },
  { href: "/downloads", label: "다운로드" },
];

export function AppHeader({ email }: { email: string }) {
  const path = usePathname();
  const router = useRouter();
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface">
      <div className="mx-auto flex h-[var(--ml-header-h)] max-w-[1440px] items-center gap-3 px-4 sm:gap-6">
        <Link href="/" className="flex items-center gap-2 font-bold tracking-wide focus-visible:outline-2 focus-visible:outline-accent">
          <Building2 className="size-5 text-accent" aria-hidden />MASSLAB
        </Link>
        <nav aria-label="주 메뉴" className="hidden flex-1 gap-5 text-sm md:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={path.startsWith(n.href) ? "page" : undefined}
                  className={`hover:text-fg ${path.startsWith(n.href) ? "text-fg" : "text-muted"}`}>{n.label}</Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Popover.Root>
            <Popover.Trigger asChild>
              <Button size="icon" variant="ghost" aria-label="메뉴" className="md:hidden"><Menu className="size-5" aria-hidden /></Button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content align="end" sideOffset={8} className="z-50 w-56 rounded-lg border border-border bg-surface p-2 shadow-pop">
                <nav aria-label="주 메뉴">
                  {NAV.map((n) => (
                    <Popover.Close asChild key={n.href}>
                      <Link href={n.href} aria-current={path.startsWith(n.href) ? "page" : undefined}
                            className="block rounded px-3 py-2.5 text-sm text-fg hover:bg-bg-alt focus-visible:outline-2 focus-visible:outline-accent">{n.label}</Link>
                    </Popover.Close>
                  ))}
                  <p className="mt-1 truncate border-t border-border px-3 pt-2 text-xs text-muted">{email}</p>
                </nav>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          <span className="hidden max-w-48 truncate text-sm text-muted sm:inline">{email}</span>
          <Button size="sm" variant="ghost" aria-label="로그아웃" onClick={async () => { await signOut(); router.replace("/login"); }}>
            <LogOut className="size-4 sm:hidden" aria-hidden /><span className="hidden sm:inline">로그아웃</span>
          </Button>
          <Button size="icon" variant="ghost" aria-label="알림 0건"><Bell className="size-4" aria-hidden /></Button>
          <NewProjectButton />
        </div>
      </div>
    </header>
  );
}
