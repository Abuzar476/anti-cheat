import { notFound } from "next/navigation";
import { ReportView } from "@/components/report/report-view";
import { getReport, getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [report, settings] = await Promise.all([getReport(id), getSettings()]);
  if (!report) notFound();
  return <ReportView report={report} blurFaces={settings.blurFaces} />;
}
