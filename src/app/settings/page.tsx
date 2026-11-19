import { SettingsForm } from "@/components/settings/settings-form";
import { Micro } from "@/components/ui";
import { getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings · ExamGuard AI" };

export default async function SettingsPage() {
  const settings = await getSettings();
  return (
    <div className="space-y-5">
      <div>
        <Micro>Configuration</Micro>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
          Detection sensitivity
        </h1>
        <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-slate-400">
          Every threshold the rule engine uses is explicit and editable. Lower durations and angles
          catch more observable events but increase false positives; raise them for busy halls with
          wide camera angles. Changes never alter past reviewer decisions.
        </p>
      </div>
      <SettingsForm initial={settings} aiConfigured={Boolean(process.env.ANTHROPIC_API_KEY)} />
    </div>
  );
}
