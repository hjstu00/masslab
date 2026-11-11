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

  const LIMIT = 60_000;
  const t0 = Date.now();
  const out = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const p = spawn(py, ["-X", "utf8", "masslab_engine.py", "--app"], { cwd: path.join(process.cwd(), "engine"), timeout: LIMIT });
    let stdout = "", stderr = "";
    p.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    p.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    p.on("close", (code) => resolve({ code, stdout, stderr }));
    p.on("error", (e) => resolve({ code: -1, stdout: "", stderr: String(e) }));
    p.stdin.end(body);
  });
  // 엔진이 JSON 이 아닌 것을 내면(경고 글이 섞임 등) 예외 대신 '실패'로 답한다
  let res: { error?: string; reason?: string; results?: { metrics: Record<string, unknown> }[] } | undefined;
  try { res = JSON.parse(out.stdout); } catch { res = undefined; }
  if (out.code === 2 && res) return Response.json(res, { status: 400 }); // 입력 검증 실패: 엔진의 한국어 문구
  if (out.code !== 0 || !res) {
    console.error("[evaluate]", out.code, out.stderr.slice(-2000) || out.stdout.slice(0, 500));
    // 시간 제한에 걸리면 spawn 이 엔진을 끄고 code 는 null 이다
    if (out.code === null && Date.now() - t0 >= LIMIT) return Response.json({ error: "계산이 1분 안에 끝나지 않았습니다. 층수를 정한 뒤 '이 층수로 다시 평가'를 눌러 계산하세요." }, { status: 504 });
    return Response.json({ error: "엔진 계산에 실패했습니다." }, { status: 500 });
  }
  const r = res.results?.[0];
  if (!r) return Response.json({ error: res.reason ?? "평가 결과가 없습니다." }, { status: 422 });
  delete r.metrics.sun_units; // 세대별 일조는 크고 화면에 쓰지 않는다
  return Response.json(r);
}

export const POST = withLog("evaluate", post);
