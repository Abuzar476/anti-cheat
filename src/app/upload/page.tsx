import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { UploadForm } from "@/components/upload/upload-form";
import { Micro } from "@/components/ui";

export const metadata = { title: "Upload recording · ExamGuard AI" };

export default function UploadPage() {
  return (
    <div className="space-y-5">
      <div>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-cyan-300"
        >
          <ArrowLeft className="h-3 w-3" /> Dashboard
        </Link>
        <Micro className="mt-2 block">Video source</Micro>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
          Analyse a recording
        </h1>
        <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-400">
          Upload an exam-hall recording. The detection pipeline runs in a background worker and reports
          progress; flagged moments then open in the human review console with a timeline.
        </p>
      </div>
      <UploadForm />
    </div>
  );
}
