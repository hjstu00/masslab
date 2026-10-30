import { wmtsUrl } from "@/lib/vworld";

const INT = /^\d{1,7}$/;

export async function GET(_: Request, { params }: { params: Promise<{ z: string; y: string; x: string }> }) {
  const { z, y, x } = await params;
  if (![z, y, x].every((v) => INT.test(v))) return new Response("bad tile", { status: 400 });
  const res = await fetch(wmtsUrl(z, y, x));
  if (!res.ok) return new Response(null, { status: res.status });
  return new Response(res.body, {
    headers: { "content-type": res.headers.get("content-type") ?? "image/png", "cache-control": "public, max-age=86400" },
  });
}
