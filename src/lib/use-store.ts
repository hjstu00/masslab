"use client";
import { useEffect, useState } from "react";
import { supabase } from "./supabase/client";

// 데이터가 바뀔 때마다(이 탭의 저장, 다른 탭·워커의 변경, 로그인 상태 변화) 다시 읽는다. undefined = 로딩 중.
export function useData<T>(load: () => Promise<T>, deps: unknown[] = []): T | undefined {
  const [v, setV] = useState<T>();
  useEffect(() => {
    let alive = true;
    const run = () => load().then((x) => alive && setV(x)).catch((e) => console.error(e));
    run();
    window.addEventListener("masslab:change", run);
    return () => {
      alive = false;
      window.removeEventListener("masslab:change", run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return v;
}

// 앱 셸에서 한 번 켠다: 워커가 프로젝트 상태를 바꾸면 화면을 다시 읽게 한다.
export function useLiveUpdates() {
  useEffect(() => {
    const fire = () => window.dispatchEvent(new Event("masslab:change"));
    const ch = supabase.channel("projects").on("postgres_changes", { event: "*", schema: "public", table: "projects" }, fire).subscribe();
    const { data } = supabase.auth.onAuthStateChange(fire);
    return () => {
      supabase.removeChannel(ch);
      data.subscription.unsubscribe();
    };
  }, []);
}
