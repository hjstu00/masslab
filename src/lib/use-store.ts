"use client";
import { useEffect, useState } from "react";
import { supabase } from "./supabase/client";

// 다시 읽기 신호(M2-40에서 나눔). 데이터 = 이 탭의 저장·워커의 변경, 로그인 = 사용자가 바뀜, 디자인키트 = 키트 파일 교체.
// 예전에는 하나뿐이라 저장마다 사용자 정보·디자인키트까지 다시 읽었다(로그 분석 6번: 전체 테스트에서 쓰기 330번에 읽기 1,637번).
// 알림 = 서버 쪽 변경(워커가 계산을 끝내면 알림이 생긴다)·읽음 표시, 자료함 = CAD 파일 저장·이름 바꾸기·삭제.
export const DATA = "masslab:change", AUTH = "masslab:auth", KIT = "masslab:designkit", NOTICE = "masslab:notice", CAD = "masslab:cad";
export type Signal = typeof DATA | typeof AUTH | typeof KIT | typeof NOTICE | typeof CAD;

// 신호가 올 때마다 다시 읽는다. undefined = 로딩 중.
// 한 화면 조각에서 읽기는 한 번에 하나만: 읽는 동안 온 신호는 끝난 뒤 한 번으로 합친다(쓰기 + 실시간 알림이 겹쳐도 한 번 더).
// 덕분에 늦게 도착한 옛 응답이 새 값을 덮지도 않는다.
export function useData<T>(load: () => Promise<T>, deps: unknown[] = [], on: Signal[] = [DATA, AUTH]): T | undefined {
  const [v, setV] = useState<T>();
  useEffect(() => {
    let alive = true, busy = false, again = false;
    const run = async () => {
      if (busy) { again = true; return; }
      busy = true;
      try {
        do {
          again = false;
          try {
            const x = await load();
            if (alive) setV(x);
          } catch (e) {
            console.error(e);
          }
        } while (again && alive);
      } finally {
        busy = false;
      }
    };
    run();
    on.forEach((s) => window.addEventListener(s, run));
    return () => {
      alive = false;
      on.forEach((s) => window.removeEventListener(s, run));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return v;
}

// 앱 셸에서 한 번 켠다: 워커가 프로젝트 상태를 바꾸면 화면을 다시 읽게 한다.
export function useLiveUpdates() {
  useEffect(() => {
    const fire = (s: Signal) => window.dispatchEvent(new Event(s));
    const ch = supabase.channel("projects").on("postgres_changes", { event: "*", schema: "public", table: "projects" }, (p) => {
      fire(DATA);
      // 알림은 계산이 끝날 때(finish_run 이 상태를 바꿀 때)만 생긴다. 작성 중 이름·메모 저장으로는 다시 읽지 않는다
      if (["done", "needs_check", "failed"].includes((p.new as { status?: string } | undefined)?.status ?? "")) fire(NOTICE);
    }).subscribe();
    // 페이지를 열 때의 INITIAL_SESSION, 토큰 갱신(TOKEN_REFRESHED)은 사용자가 바뀐 게 아니라 다시 읽지 않는다
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") fire(AUTH);
    });
    return () => {
      supabase.removeChannel(ch);
      data.subscription.unsubscribe();
    };
  }, []);
}
