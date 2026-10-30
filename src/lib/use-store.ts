"use client";
import { useEffect, useState } from "react";

// 가짜 데이터 계층이 바뀔 때마다 다시 읽는다. undefined = 로딩 중.
export function useData<T>(load: () => Promise<T>, deps: unknown[] = []): T | undefined {
  const [v, setV] = useState<T>();
  useEffect(() => {
    let alive = true;
    const run = () => load().then((x) => alive && setV(x));
    run();
    window.addEventListener("masslab:change", run);
    window.addEventListener("storage", run);
    return () => {
      alive = false;
      window.removeEventListener("masslab:change", run);
      window.removeEventListener("storage", run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return v;
}
