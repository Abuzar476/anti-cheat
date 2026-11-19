import QRCode from "qrcode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const target = url.searchParams.get("url") ?? "";
  if (!/^https?:\/\//.test(target)) {
    return new Response("A valid http(s) URL is required", { status: 400 });
  }
  try {
    const svg = await QRCode.toString(target, {
      type: "svg",
      margin: 1,
      width: 240,
      color: { dark: "#e2e8f0", light: "#00000000" },
    });
    return new Response(svg, {
      headers: {
        "Content-Type": "image/svg+xml",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response("Could not render QR code", { status: 500 });
  }
}
