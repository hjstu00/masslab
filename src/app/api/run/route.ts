import { spawn } from "node:child_process";
import path from "node:path";
import type { Settings } from "@/lib/types";

export const runtime = "nodejs";

const ENGINE_DIR = path.join(process.cwd(), "engine");
const PYTHON = path.join(ENGINE_DIR, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

// shortcut: 요청 안에서 엔진을 직접 실행한다(로컬 개발용). Supabase 연결 후에는 runs 큐 + 상시 워커로 옮긴다.
export async function POST(req: Request) {
  let body: { local: [number, number][]; zone: string; settings: Settings };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  const { local, zone, settings: s } = body ?? {};
  const okNum = (v: unknown, lo: number, hi: number) => typeof v === "number" && v >= lo && v <= hi;
  if (!Array.isArray(local) || local.length < 3 || local.length > 2000 || !local.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
      || !s || !okNum(s.bcr, 1, 100) || !okNum(s.far, 1, 2000) || !okNum(s.maxFloors, 1, 80) || !okNum(s.minFloors, 1, s.maxFloors)
      || !okNum(s.floorHeight, 2.4, 6) || !okNum(s.setback, 0, 30) || !okNum(s.spacingRatio, 0, 2) || !okNum(s.sideGap, 0, 50)
      || !okNum(s.unitArea, 15, 149) || !okNum(s.unitsPerFloor, 2, 8)) {
    return Response.json({ error: "입력값이 허용 범위를 벗어났습니다." }, { status: 400 });
  }

  const input = JSON.stringify({
    site: local, zone: String(zone ?? ""),
    settings: {
      bcr: s.bcr, far: s.far, min_floors: s.minFloors, max_floors: s.maxFloors, floor_height: s.floorHeight,
      setback: s.setback, spacing_ratio: s.spacingRatio, side_gap: s.sideGap, unit_area: s.unitArea,
      units_per_floor: s.unitsPerFloor, north_sunlight: !!s.northSunlight,
    },
  });

  try {
    const out = await new Promise<string>((resolve, reject) => {
      const p = spawn(PYTHON, ["-X", "utf8", "masslab_engine.py"], { cwd: ENGINE_DIR, timeout: 120_000 });
      let so = "", se = "";
      p.stdout.on("data", (d) => (so += d));
      p.stderr.on("data", (d) => (se += d));
      p.on("error", reject);
      p.on("close", (code) => (code === 0 ? resolve(so) : reject(new Error(se.slice(-500) || `engine exit ${code}`))));
      p.stdin.end(input);
    });
    return new Response(out, { headers: { "content-type": "application/json" } });
  } catch (e) {
    console.error("engine failed", e);
    return Response.json({ error: "배치 계산 중 오류가 났습니다." }, { status: 500 });
  }
}
