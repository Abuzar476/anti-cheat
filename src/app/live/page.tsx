import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { LiveConsole } from "@/components/live/live-console";
import { Micro } from "@/components/ui";

export const metadata = { title: "Live monitoring · ExamGuard AI" };

export default async function LivePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  return (
    <div className="space-y-5">
      <div>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-[11px] text-neutral-400 hover:text-white transition"
        >
          <ArrowLeft className="h-3 w-3" /> Dashboard
        </Link>
        <Micro className="mt-2 block">Live sources</Micro>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
          Phone camera &amp; CCTV monitoring
        </h1>
        <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-slate-400">
          Pair a phone on the same Wi-Fi, or point the backend at an RTSP stream. The rule engine
          evaluates sampled frames and raises review flags in real time; nothing is ever decided
          automatically. Frames stay inside your network.
        </p>
      </div>
      <LiveConsole initialTab={tab === "rtsp" ? "rtsp" : "camera"} />
    </div>
  );
}
