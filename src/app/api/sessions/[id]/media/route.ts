import { readMedia } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const url = new URL(request.url);
  const type = url.searchParams.get("type") === "poster" ? "poster" : "video";
  const media = await readMedia(id, type);
  if (!media) {
    return new Response("Media not found", { status: 404 });
  }
  const range = request.headers.get("range");
  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Number(match[2]) : media.data.length - 1;
      const safeEnd = Math.min(end, media.data.length - 1);
      const chunk = media.data.subarray(start, safeEnd + 1);
      return new Response(new Uint8Array(chunk), {
        status: 206,
        headers: {
          "Content-Type": media.contentType,
          "Content-Range": `bytes ${start}-${safeEnd}/${media.data.length}`,
          "Accept-Ranges": "bytes",
          "Content-Length": String(chunk.length),
          "Cache-Control": "private, max-age=60",
        },
      });
    }
  }
  return new Response(new Uint8Array(media.data), {
    headers: {
      "Content-Type": media.contentType,
      "Content-Length": String(media.data.length),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=60",
    },
  });
}
