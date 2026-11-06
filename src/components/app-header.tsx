"use client";
import { Bell, Building2, Menu, Plus, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { createProject, listNotifications, markNotificationsRead } from "@/lib/data";
import { AUTH, NOTICE as NOTICE_SIGNAL, useData } from "@/lib/use-store";
import type { ProjectType } from "@/lib/types";
import { Button } from "./ui/button";

const TYPES: { type: ProjectType; title: string; body: string; ready: boolean; wait?: string }[] = [
  { type: "AI", title: "자동 배치", body: "필지만 고르면 법규 안에서 배치안 여러 개를 계산합니다.", ready: true },
  { type: "DESIGNER", title: "직접 설계", body: "동을 직접 놓고 법규 검토를 받습니다.", ready: false },
  // 배치안 검토는 대지·조건이 있어야 하므로 자동 배치 프로젝트 화면의 '배치안 DXF 검토'에서 시작한다.
  { type: "PLANNING", title: "배치안 검토", body: "자동 배치 프로젝트를 만든 뒤 그 화면의 ‘배치안 DXF 검토’로 CAD 배치안을 올립니다.", ready: false, wait: "프로젝트 화면에서" },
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
                  {t.ready ? "시작" : t.wait ?? "준비 중"}
                </Button>
              </div>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const NOTICE = { run_done: "계산 완료", run_needs_check: "조건 확인 필요", run_failed: "계산 실패" } as const;

// 알림: 계산이 끝나면 워커가 남긴다. 열면 모두 읽음으로 바꾼다.
function Notifications() {
  const list = useData(listNotifications, [], [NOTICE_SIGNAL, AUTH]) ?? []; // 내 저장으로는 알림이 생기지 않는다
  const unread = list.filter((n) => !n.read).length;
  return (
    <Popover.Root onOpenChange={(open) => { if (!open && unread) markNotificationsRead(); }}>
      <Popover.Trigger asChild>
        <Button size="icon" variant="ghost" aria-label={`알림 ${unread}`} className="relative">
          <Bell className="size-4" aria-hidden />
          {unread > 0 && <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-on-accent" aria-hidden>{unread}</span>}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content aria-label="알림" align="end" sideOffset={8} className="z-50 w-80 rounded-lg border border-border bg-surface p-2 shadow-pop">
          <p className="px-2 py-1.5 text-sm font-semibold">알림</p>
          {list.length === 0 ? <p className="px-2 py-4 text-sm text-muted">새 알림이 없습니다.</p> : (
            <ul aria-label="알림 목록" className="max-h-96 overflow-y-auto">
              {list.map((n) => (
                <li key={n.id}>
                  <Popover.Close asChild>
                    <Link href={`/projects/${n.projectId}`} className={`block rounded px-2 py-2 text-sm hover:bg-bg-alt focus-visible:outline-2 focus-visible:outline-accent ${n.read ? "text-muted" : "text-fg"}`}>
                      <span className={n.kind === "run_done" ? "text-success" : "text-warning"}>{NOTICE[n.kind]}</span> · #{n.no} {n.name}
                      <span className="block text-xs text-muted">{new Date(n.createdAt).toLocaleString("ko-KR")}</span>
                    </Link>
                  </Popover.Close>
                </li>
              ))}
            </ul>
          )}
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

export function AppHeader() {
  const path = usePathname();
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
                </nav>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          <Notifications />
          <Link href="/preferences" aria-label="환경설정" title="환경설정(Preference)" aria-current={path.startsWith("/preferences") ? "page" : undefined}
                className="inline-flex size-10 items-center justify-center rounded-md text-fg hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <Settings className="size-4" aria-hidden />
          </Link>
          <NewProjectButton />
        </div>
      </div>
    </header>
  );
}
