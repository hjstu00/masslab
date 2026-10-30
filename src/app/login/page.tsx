"use client";
import { Building2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { signIn } from "@/lib/data";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await signIn(String(f.get("email")), String(f.get("password")));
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
          <h1 className="mt-4 text-xl font-semibold">대지 규모검토를 시작하세요</h1>
          <p className="mt-1 text-sm text-muted">필지를 고르면 법규 범위 안의 배치안을 계산해 드립니다.</p>
        </div>
        <TextField label="이메일" name="email" type="email" autoComplete="email" required />
        <TextField label="비밀번호" name="password" type="password" autoComplete="current-password" required error={error} hint="6자 이상" />
        <Button type="submit" className="w-full" loading={busy}>로그인</Button>
        <p className="text-xs text-muted">개발 단계: 실제 계정 대신 이 브라우저에만 저장됩니다.</p>
      </form>
    </main>
  );
}
