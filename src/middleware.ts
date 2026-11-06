import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// 매 요청마다 Supabase 세션 쿠키를 갱신한다.
export async function middleware(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const t0 = Date.now();
  await supabase.auth.getUser();
  if (req.nextUrl.pathname.startsWith("/api/")) {
    // API 로그(withLog)에 이 세션 확인 시간을 넘긴다(로그 분석 4번: 지도 클릭 → 요청 시작 0.9초의 원인 확인용)
    const headers = new Headers(req.headers);
    headers.set("x-ml-mw-ms", String(Date.now() - t0));
    const out = NextResponse.next({ request: { headers } });
    res.cookies.getAll().forEach((c) => out.cookies.set(c));
    res = out;
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/geo/tile|api/log).*)"],
};
