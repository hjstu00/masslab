import { withLog } from "@/lib/eventlog";
import { spawn } from "node:child_process";
import path from "node:path";
import { requireUser } from "@/lib/supabase/server";

export const runtime = "nodejs";

// 바로 계산(M2-32): 배치안(동 외곽선·층수)을 저장하지 않고 엔진 evaluate() 로 평가해 돌려준다.
// 입력 검증은 엔진의 from_app 이 한다(계산 큐의 워커와 같은 검증). DB 에는 쓰지 않는다.
async function post(req: Request) {
  if (!(await requireUser())) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const body = await req.text();
  if (body.length > 5_000_000) return Response.json({ error: "요청이 너무 큽니다." }, { status: 413 });
  let snap: { layout?: unknown };
  try {
    snap = JSON.parse(body);
  } catch {
    return Response.json({ error: "JSON 이 아닙니다." }, { status: 400 });
  }
  if (!Array.isArray(snap?.layout) || !snap.layout.length) return Response.json({ error: "평가할 배치안이 없습니다." }, { status: 400 });
  const py = process.env.MASSLAB_PYTHON;
  if (!py) return Response.json({ error: "엔진 Python 위치(MASSLAB_PYTHON)를 모릅니다. 실행기(runtime.mjs)로 띄우세요." }, { status: 503 });

  const out = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const p = spawn(py, ["-X", "utf8", "masslab_engine.py", "--app"], { cwd: path.join(process.cwd(), "engine"), timeout: 60_000 });
    let stdout = "", stderr = "";
    p.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    p.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    p.on("close", (code) => resolve({ code, stdout, stderr }));
    p.on("error", (e) => resolve({ code: -1, stdout: "", stderr: String(e) }));
    p.stdin.end(body);
  });
  if (out.code === 2) return Response.json(JSON.parse(out.stdout), { status: 400 }); // 입력 검증 실패: 엔진의 한국어 문구
  if (out.code !== 0) {
    console.error("[evaluate]", out.code, out.stderr.slice(-2000));
    return Response.json({ error: "엔진 계산에 실패했습니다." }, { status: 500 });
  }
  const res = JSON.parse(out.stdout);
  const r = res.results?.[0];
  if (!r) return Response.json({ error: res.reason ?? "평가 결과가 없습니다." }, { status: 422 });
  delete r.metrics.sun_units; // 세대별 일조는 크고 화면에 쓰지 않는다
  return Response.json(r);
}

export const POST = withLog("evaluate", post);
