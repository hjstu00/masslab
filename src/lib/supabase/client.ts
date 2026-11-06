import { createBrowserClient } from "@supabase/ssr";
import { dbFetch } from "@/lib/log";

export const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { global: { fetch: dbFetch } }, // DB 쓰기를 이벤트 로그에 남긴다
);
