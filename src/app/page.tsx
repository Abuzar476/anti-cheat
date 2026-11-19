import { ExamHallDetector } from "@/components/detector/exam-hall-detector";

export const metadata = {
  title: "Live Proctor & Vision AI — ExamHall",
  description: "Real-time candidate body language, head pose, and movement detector for examination monitoring.",
};

export default function HomePage() {
  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-1.5 md:flex-row md:items-end md:justify-between border-b border-white/[0.06] pb-5">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-neutral-300" />
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-neutral-400">
              Live Vision Intelligence
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Proctor &amp; Movement Monitor
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-neutral-400">
            Real-time candidate tracking, head orientation analysis, and behavioural signal review.
            Supports webcam, uploaded footage, or network streams with private local processing.
          </p>
        </div>
      </header>

      <ExamHallDetector />
    </div>
  );
}

