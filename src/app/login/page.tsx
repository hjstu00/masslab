"use client";
import { Building2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Banner } from "@/components/ui/status";
import { requestPasswordReset, signIn, signUp } from "@/lib/data";

type Mode = "signin" | "signup" | "reset";
const TITLE: Record<Mode, string> = { signin: "로그인", signup: "계정 만들기", reset: "비밀번호 재설정" };

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email")).trim(), pw = String(f.get("password") ?? "");
    setError(undefined);
    if (!email.includes("@")) return setError("이메일 주소를 확인하세요.");
    if (mode !== "reset" && pw.length < 8) return setError("비밀번호는 8자 이상이어야 합니다.");
    setBusy(true);
    try {
      if (mode === "signin") {
        await signIn(email, pw);
        return router.replace("/");
      }
      if (mode === "signup") await signUp(email, pw);
      else await requestPasswordReset(email);
      setDone(mode === "signup" ? "확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인하세요." : "재설정 링크를 메일로 보냈습니다.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const switchTo = (m: Mode) => { setMode(m); setError(undefined); setDone(undefined); };

  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-lg border border-border bg-surface p-8 shadow-card" noValidate>
        <div>
          <p className="flex items-center gap-2 text-lg font-bold"><Building2 className="size-5 text-accent" aria-hidden />MASSLAB</p>
          <h1 className="mt-4 text-xl font-semibold">{TITLE[mode]}</h1>
          <p className="mt-1 text-sm text-muted">필지를 고르면 법규 범위 안의 배치안을 계산해 드립니다.</p>
        </div>
        {done ? <Banner title={done} /> : (
          <>
            <TextField label="이메일" name="email" type="email" autoComplete="email" required error={mode === "reset" ? error : undefined} />
            {mode !== "reset" && (
              <TextField label="비밀번호" name="password" type="password" required hint="8자 이상" error={error}
                         autoComplete={mode === "signup" ? "new-password" : "current-password"} />
            )}
            <Button type="submit" className="w-full" loading={busy}>{mode === "reset" ? "링크 보내기" : TITLE[mode]}</Button>
          </>
        )}
        <div className="flex justify-between text-sm">
          {mode === "signin"
            ? <><button type="button" className="text-muted hover:text-fg" onClick={() => switchTo("reset")}>비밀번호를 잊었어요</button>
                <button type="button" className="text-accent hover:underline" onClick={() => switchTo("signup")}>계정 만들기</button></>
            : <button type="button" className="text-accent hover:underline" onClick={() => switchTo("signin")}>로그인으로 돌아가기</button>}
        </div>
      </form>
    </main>
  );
}
