"use client";

import { RotateCcw, Save, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/toast";
import { Badge, Button, Field, Micro, Panel, Toggle, cn } from "@/components/ui";
import { DEFAULT_SETTINGS, REASON_LABELS, type RuleSettings } from "@/lib/config";

function Slider({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-200">{label}</span>
        <span className="rounded border border-white/15 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-neutral-300">
          {value}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-2"
      />
      <p className="mt-1 text-[10px] leading-relaxed text-slate-500">{hint}</p>
    </div>
  );
}

export function SettingsForm({
  initial,
  aiConfigured,
}: {
  initial: RuleSettings;
  aiConfigured: boolean;
}) {
  const { toast } = useToast();
  const [settings, setSettings] = useState<RuleSettings>(initial);
  const [saving, setSaving] = useState(false);

  function update<K extends keyof RuleSettings>(key: K, value: RuleSettings[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    setSaving(true);
    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(settings),
      });
      const payload = (await response.json()) as { ok?: boolean; settings?: RuleSettings; error?: string };
      if (!response.ok || !payload.ok || !payload.settings) {
        throw new Error(payload.error ?? "Could not save settings.");
      }
      setSettings(payload.settings);
      toast({
        title: "Settings saved",
        description:
          "New analysis runs use these thresholds. Existing sessions re-evaluate flag colours against the same event data.",
        tone: "success",
      });
    } catch (error) {
      toast({
        title: "Settings not saved",
        description: error instanceof Error ? error.message : "Unexpected error.",
        tone: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  const scoreGap = settings.redScoreThreshold <= settings.yellowScoreThreshold;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="space-y-5 p-4">
          <div className="flex items-center justify-between">
            <div>
              <Micro>Head pose</Micro>
              <p className="mt-1 text-sm font-medium text-slate-100">Looking-away detection</p>
            </div>
            <Badge tone="neutral">rule group 1</Badge>
          </div>
          <Slider
            label="Head yaw threshold"
            hint="Sustained yaw beyond this angle is flagged as looking toward a neighbour."
            value={settings.headYawThreshold}
            min={20}
            max={80}
            suffix="°"
            onChange={(value) => update("headYawThreshold", value)}
          />
          <Slider
            label="Minimum turn duration"
            hint="Head must stay beyond the angle continuously for this long."
            value={settings.headTurnMinDuration}
            min={1}
            max={10}
            step={0.5}
            suffix="s"
            onChange={(value) => update("headTurnMinDuration", value)}
          />
          <Slider
            label="Downward pitch threshold"
            hint="Pitch beyond this angle counts as looking down off the desk."
            value={settings.lookingDownPitchThreshold}
            min={15}
            max={60}
            suffix="°"
            onChange={(value) => update("lookingDownPitchThreshold", value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Slider
              label="Repeat count"
              hint="Episodes needed inside the window."
              value={settings.lookingDownRepeats}
              min={2}
              max={6}
              onChange={(value) => update("lookingDownRepeats", value)}
            />
            <Slider
              label="Repeat window"
              hint="Trailing window for repeats."
              value={settings.lookingDownWindowSec}
              min={30}
              max={300}
              step={10}
              suffix="s"
              onChange={(value) => update("lookingDownWindowSec", value)}
            />
          </div>
        </Panel>

        <Panel className="space-y-5 p-4">
          <div className="flex items-center justify-between">
            <div>
              <Micro>Objects & occupancy</Micro>
              <p className="mt-1 text-sm font-medium text-slate-100">Phone, seat, contact</p>
            </div>
            <Badge tone="neutral">rule group 2</Badge>
          </div>
          <Slider
            label="Phone visible duration"
            hint="A phone-class object associated with a track for longer than this is flagged."
            value={settings.phoneMinDuration}
            min={1}
            max={10}
            step={0.5}
            suffix="s"
            onChange={(value) => update("phoneMinDuration", value)}
          />
          <Slider
            label="Out-of-seat duration"
            hint="Standing or leaving the seat region for longer than this is flagged."
            value={settings.outOfSeatMinDuration}
            min={1}
            max={10}
            step={0.5}
            suffix="s"
            onChange={(value) => update("outOfSeatMinDuration", value)}
          />
          <Slider
            label="Close-contact distance"
            hint="Normalised centre-to-centre distance that counts as possible object passing."
            value={settings.proximityDistanceRatio}
            min={0.1}
            max={0.5}
            step={0.01}
            onChange={(value) => update("proximityDistanceRatio", value)}
          />
          <Slider
            label="Close-contact duration"
            hint="Contact must persist this long before the flag is raised."
            value={settings.proximityMinDuration}
            min={1}
            max={10}
            step={0.5}
            suffix="s"
            onChange={(value) => update("proximityMinDuration", value)}
          />
        </Panel>

        <Panel className="space-y-5 p-4">
          <div className="flex items-center justify-between">
            <div>
              <Micro>Scoring</Micro>
              <p className="mt-1 text-sm font-medium text-slate-100">Colour thresholds</p>
            </div>
            <Badge tone="amber">status decay</Badge>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Slider
              label="Status window"
              hint="Trailing window for the combined score."
              value={settings.statusWindowSec}
              min={30}
              max={300}
              step={10}
              suffix="s"
              onChange={(value) => update("statusWindowSec", value)}
            />
            <Slider
              label="Cooldown"
              hint="Grace period before returning fully to normal."
              value={settings.cooldownSec}
              min={0}
              max={180}
              step={10}
              suffix="s"
              onChange={(value) => update("cooldownSec", value)}
            />
            <Slider
              label="Yellow threshold"
              hint="Score at which a track turns yellow."
              value={settings.yellowScoreThreshold}
              min={1}
              max={5}
              onChange={(value) => update("yellowScoreThreshold", value)}
            />
            <Slider
              label="Red threshold"
              hint="Score at which a track turns red."
              value={settings.redScoreThreshold}
              min={1}
              max={12}
              onChange={(value) => update("redScoreThreshold", value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Slider
              label="Minor weight"
              hint={REASON_LABELS.repeated_looking_down}
              value={settings.severityWeights.minor}
              min={1}
              max={5}
              onChange={(value) =>
                update("severityWeights", { ...settings.severityWeights, minor: value })
              }
            />
            <Slider
              label="Major weight"
              hint="Phone, head-turn, out-of-seat, object passing"
              value={settings.severityWeights.major}
              min={1}
              max={8}
              onChange={(value) =>
                update("severityWeights", { ...settings.severityWeights, major: value })
              }
            />
          </div>
          {scoreGap ? (
            <p className="rounded-md border border-amber-400/25 bg-amber-400/[0.07] p-2 text-[10px] text-amber-100">
              The red threshold should be higher than the yellow threshold.
            </p>
          ) : null}
        </Panel>

        <Panel className="space-y-5 p-4">
          <div className="flex items-center justify-between">
            <div>
              <Micro>Processing & privacy</Micro>
              <p className="mt-1 text-sm font-medium text-slate-100">Worker options</p>
            </div>
            <Badge tone="emerald">local</Badge>
          </div>
          <Slider
            label="Sampling FPS"
            hint="5–10 FPS is a good CPU trade-off. Higher FPS improves short-event recall."
            value={settings.fps}
            min={2}
            max={10}
            onChange={(value) => update("fps", value)}
          />
          <div className="space-y-4 border-t border-white/8 pt-3">
            <Toggle
              label="Blur faces"
              description="Blur faces in saved snapshots and exported reports."
              checked={settings.blurFaces}
              onChange={(value) => update("blurFaces", value)}
            />
            <Toggle
              label="Save only flagged clips"
              description="Python CV worker keeps only flagged windows instead of full annotated video. The web uploader always keeps the source file until you delete the session."
              checked={settings.saveOnlyFlaggedClips}
              onChange={(value) => update("saveOnlyFlaggedClips", value)}
            />
            <Toggle
              label="AI second opinion"
              description={
                aiConfigured
                  ? "Claude vision can add a neutral snapshot description. Never decides."
                  : "Claude vision is optional. No API key is configured, so this step is skipped."
              }
              checked={settings.enableAiSecondOpinion}
              onChange={(value) => update("enableAiSecondOpinion", value)}
            />
          </div>
          <div className="rounded-md border border-white/10 bg-black/20 p-2.5">
            <p className="flex items-center gap-1.5 text-[10px] text-slate-400">
              <ShieldCheck className="h-3 w-3 text-emerald-400" />
              {aiConfigured ? "ANTHROPIC_API_KEY detected on the server." : "No ANTHROPIC_API_KEY — AI layer disabled gracefully."}
            </p>
          </div>
        </Panel>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={save} loading={saving} disabled={scoreGap}>
          <Save className="h-4 w-4" /> Save settings
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setSettings(DEFAULT_SETTINGS);
            toast({
              title: "Defaults restored locally",
              description: "Press Save settings to persist the default thresholds.",
              tone: "info",
            });
          }}
        >
          <RotateCcw className="h-4 w-4" /> Reset defaults
        </Button>
        <span className={cn("text-[10px]", scoreGap ? "text-amber-300" : "text-slate-500")}>
          Thresholds are stored in the local database and mirrored by the Python CV service config.
        </span>
      </div>
    </div>
  );
}
