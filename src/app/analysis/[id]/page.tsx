import { notFound } from "next/navigation";
import { AnalysisView } from "@/components/analysis/analysis-view";
import { ProcessingView } from "@/components/analysis/processing-view";
import { getSessionBundle } from "@/lib/store";
import type { SessionBundleDto } from "@/lib/api-types";

export const dynamic = "force-dynamic";

export default async function AnalysisPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const bundle = await getSessionBundle(id);
  if (!bundle) notFound();

  if (bundle.session.status === "processing") {
    return <ProcessingView session={bundle.session} />;
  }

  return (
    <AnalysisView
      bundle={bundle as unknown as SessionBundleDto}
      aiConfigured={Boolean(process.env.ANTHROPIC_API_KEY)}
    />
  );
}
