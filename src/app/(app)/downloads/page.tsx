import { Banner } from "@/components/ui/status";

export default function DownloadsPage() {
  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-5 px-4 py-10">
      <h1 className="text-xl font-semibold">다운로드</h1>
      <Banner title="준비 중입니다">사용 안내서와 보조 도구를 여기서 받게 됩니다.</Banner>
    </main>
  );
}
