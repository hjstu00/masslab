import { withLog } from "@/lib/eventlog";
import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseDesignKit } from "@/lib/designkit";
import { requireUser } from "@/lib/supabase/server";

export const runtime = "nodejs";

// 디자인키트(M2-33): 앱 폴더 designkit/ 에서 이름이 가장 뒤인 designkit_*.json 을 쓴다.
// 업데이트는 검사를 통과한 파일만 designkit_YYYYMMDD.json(같은 날이면 _HHMM)으로 새로 저장한다. 예전 파일은 지우지 않는다.
// 실행기(runtime.mjs)는 소스를 기기 로컬 런타임으로 복사해 띄우고 소스에 없는 파일은 지운다. 그래서 OneDrive 소스 폴더(MASSLAB_SOURCE)에 읽고 쓴다
const DIR = path.join(process.env.MASSLAB_SOURCE ?? process.cwd(), "designkit");
const NAME = /^designkit_\d{8,12}(_\d{4})?\.json$/;

async function get() {
  if (!(await requireUser())) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const file = (await readdir(DIR).catch(() => [] as string[])).filter((n) => NAME.test(n)).sort().at(-1);
  if (!file) return Response.json({ error: "디자인키트 파일이 없습니다." }, { status: 404 });
  try {
    return Response.json({ file, ...parseDesignKit(JSON.parse(await readFile(path.join(DIR, file), "utf8"))) });
  } catch (e) {
    return Response.json({ error: `${file}: ${e instanceof Error ? e.message : "읽지 못했습니다."}` }, { status: 500 });
  }
}

async function post(req: Request) {
  if (!(await requireUser())) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const text = await req.text();
  if (text.length > 5_000_000) return Response.json({ error: "파일이 너무 큽니다(5MB 까지)." }, { status: 413 });
  let kit;
  try {
    kit = parseDesignKit(JSON.parse(text));
  } catch (e) {
    return Response.json({ error: e instanceof SyntaxError ? "JSON 파일이 아닙니다." : (e as Error).message }, { status: 400 });
  }
  const kst = new Date(Date.now() + 9 * 3600_000).toISOString(); // 파일 이름은 한국 시간 날짜
  const day = `designkit_${kst.slice(0, 10).replaceAll("-", "")}`;
  const taken = await access(path.join(DIR, `${day}.json`)).then(() => true, () => false);
  const file = taken ? `${day}_${kst.slice(11, 16).replace(":", "")}.json` : `${day}.json`;
  await mkdir(DIR, { recursive: true });
  await writeFile(path.join(DIR, file), text, "utf8"); // 올린 내용 그대로
  return Response.json({ file, ...kit });
}

export const GET = withLog("designkit", get);
export const POST = withLog("designkit", post);
