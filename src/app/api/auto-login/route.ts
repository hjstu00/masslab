import { withLog } from "@/lib/eventlog";
import { serverClient } from "@/lib/supabase/server";

// 개인용: 소유자 계정으로 자동 로그인한다. 개발 서버는 127.0.0.1 에만 열리므로 이 PC 에서만 부를 수 있다.
// 브라우저가 보낸 Host 도 확인한다: 다른 사이트가 자기 도메인을 127.0.0.1 로 돌려 부르는 경우(DNS rebinding)를 막는다.
async function post(req: Request) {
  const host = (req.headers.get("host") ?? "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) return Response.json({ error: "이 PC 에서만 쓸 수 있습니다." }, { status: 403 });
  const email = process.env.MASSLAB_OWNER_EMAIL, password = process.env.MASSLAB_OWNER_PASSWORD;
  if (!email || !password) {
    return Response.json({ error: "소유자 계정이 설정되지 않았습니다. MASSLAB 실행 파일로 다시 실행하세요." }, { status: 500 });
  }
  const { error } = await (await serverClient()).auth.signInWithPassword({ email, password });
  if (error) return Response.json({ error: `자동 로그인 실패: ${error.message}` }, { status: 500 });
  return Response.json({ ok: true });
}

export const POST = withLog("auto-login", post);
