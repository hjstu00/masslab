"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { installLogger, logEvent } from "@/lib/log";

/** 루트 레이아웃에 하나: 이벤트 로그를 켜고 화면 이동을 남긴다 */
export function EventLogger() {
  const path = usePathname();
  useEffect(() => installLogger(), []);
  useEffect(() => logEvent("view", "view.enter", { data: { path, w: innerWidth, h: innerHeight } }), [path]);
  return null;
}
