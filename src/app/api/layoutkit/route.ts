import { withLog } from "@/lib/eventlog";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parseLayoutKit } from "@/lib/layoutkit";
import { requireUser } from "@/lib/supabase/server";

export const runtime = "nodejs";

// 배치 키트(M2-48): 앱 폴더 layoutkit/ 에서 이름이 가장 뒤인 layoutkit_*.json 을 쓴다(디자인키트와 같은 규칙).
// 실행기(runtime.mjs)가 넘기는 OneDrive 소스 폴더(MASSLAB_SOURCE)에서 읽는다. 올리기(POST)는 아직 없다
const DIR = path.join(process.env.MASSLAB_SOURCE ?? process.cwd(), "layoutkit");
const NAME = /^layoutkit_\d{8,12}(_\d{4})?\.json$/;

async function get() {
  if (!(await requireUser())) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const file = (await readdir(DIR).catch(() => [] as string[])).filter((n) => NAME.test(n)).sort().at(-1);
  if (!file) return Response.json({ error: "배치 키트 파일이 없습니다." }, { status: 404 });
  try {
    return Response.json({ file, ...parseLayoutKit(JSON.parse(await readFile(path.join(DIR, file), "utf8"))) });
  } catch (e) {
    return Response.json({ error: `${file}: ${e instanceof Error ? e.message : "읽지 못했습니다."}` }, { status: 500 });
  }
}

export const GET = withLog("layoutkit", get);
