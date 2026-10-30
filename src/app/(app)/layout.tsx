"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { AppHeader } from "@/components/app-header";
import { getUser } from "@/lib/data";
import { useData, useLiveUpdates } from "@/lib/use-store";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const user = useData(getUser);
  useLiveUpdates();
  useEffect(() => {
    if (user === null) router.replace("/login");
  }, [user, router]);
  if (!user) return <div className="min-h-dvh bg-bg" aria-busy="true" />;
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader email={user.email} />
      <div className="flex-1">{children}</div>
      <footer className="border-t border-border px-4 py-6 text-center text-xs text-muted">
        MASSLAB 결과는 공공데이터와 일반 법규로 계산한 참고자료이며 인허가를 보장하지 않습니다.
      </footer>
    </div>
  );
}
