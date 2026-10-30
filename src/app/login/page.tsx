"use client";
import { Building2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { signIn } from "@/lib/data";

// 개인용이라 평소에는 자동 로그인된다. 이 화면은 다른 계정(자동 테스트 등)으로 들어갈 때만 쓴다.
export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      await signIn(String(f.get("email")).trim(), String(f.get("password") ?? ""));
      router.replace("/");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-lg border border-border bg-surface p-8 shadow-card" noValidate>
        <div>
          <p className="flex items-center gap-2 text-lg font-bold"><Building2 className="size-5 text-accent" aria-hidden />MASSLAB</p>
          <h1 className="mt-4 text-xl font-semibold">다른 계정으로 로그인</h1>
          <p className="mt-1 text-sm text-muted">평소에는 로그인 없이 바로 시작됩니다. <Link href="/" className="text-accent underline">홈으로</Link></p>
        </div>
        <TextField label="이메일" name="email" type="email" autoComplete="email" required />
        <TextField label="비밀번호" name="password" type="password" autoComplete="current-password" required error={error} />
        <Button type="submit" className="w-full" loading={busy}>로그인</Button>
      </form>
    </main>
  );
}
