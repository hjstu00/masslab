"use client";
import { useEffect, useState } from "react";
import { AppHeader } from "@/components/app-header";
import { Banner } from "@/components/ui/status";
import { getUser } from "@/lib/data";
import { AUTH, useData, useLiveUpdates } from "@/lib/use-store";

const signedIn = () => window.dispatchEvent(new Event(AUTH));

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const user = useData(getUser, [], [AUTH]); // 저장할 때마다 사용자 정보까지 다시 읽지 않는다
  const [error, setError] = useState<string>();
  useLiveUpdates();

  // 세션이 없으면 소유자 계정으로 자동 로그인(개인용)
  useEffect(() => {
    if (user !== null) return;
    fetch("/api/auto-login", { method: "POST" })
      .then(async (r) => (r.ok ? signedIn() : setError((await r.json()).error)))
      .catch((e) => setError(String(e)));
  }, [user]);

  if (error) return <main className="mx-auto max-w-xl p-10"><Banner kind="warning" title="시작하지 못했습니다">{error}</Banner></main>;
  if (!user) return <div className="min-h-dvh bg-bg" aria-busy="true" />;
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <div className="flex-1">{children}</div>
      <footer className="border-t border-border px-4 py-6 text-center text-xs text-muted">
        MASSLAB 결과는 공공데이터와 일반 법규로 계산한 참고자료이며 인허가를 보장하지 않습니다.
      </footer>
    </div>
  );
}
