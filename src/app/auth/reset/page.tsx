"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { updatePassword } from "@/lib/data";

// 메일의 재설정 링크로 들어오면 세션이 잡힌 상태다. 새 비밀번호만 받는다.
export default function ResetPage() {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const pw = String(new FormData(e.currentTarget).get("password") ?? "");
    if (pw.length < 8) return setError("비밀번호는 8자 이상이어야 합니다.");
    setBusy(true);
    try {
      await updatePassword(pw);
      router.replace("/");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-lg border border-border bg-surface p-8" noValidate>
        <h1 className="text-xl font-semibold">새 비밀번호</h1>
        <TextField label="새 비밀번호" name="password" type="password" autoComplete="new-password" hint="8자 이상" error={error} />
        <Button type="submit" className="w-full" loading={busy}>저장</Button>
      </form>
    </main>
  );
}
