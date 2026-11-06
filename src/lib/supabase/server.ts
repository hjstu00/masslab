import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function serverClient() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // 라우트 핸들러 밖(렌더 중)에서는 쿠키를 쓸 수 없다. 화면 요청은 미들웨어가 갱신한다.
          // /api/* 는 미들웨어를 거치지 않으므로(M2-39) 라우트 안의 이 setAll 이 갱신된 쿠키를 쓴다.
        }
      },
    },
  });
}

// 로그인한 사용자만 브이월드 프록시를 쓰게 한다(키 남용 방지).
export async function requireUser() {
  const { data } = await (await serverClient()).auth.getUser();
  return data.user;
}
