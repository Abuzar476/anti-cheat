"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui";
import { useToast } from "@/components/toast";

export function TryDemoButton({
  children = "Try demo",
  size = "lg",
  variant = "primary",
  className,
}: {
  children?: ReactNode;
  size?: "sm" | "md" | "lg";
  variant?: "primary" | "secondary";
  className?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  async function startDemo() {
    setLoading(true);
    try {
      const response = await fetch("/api/demo", { method: "POST" });
      const payload = (await response.json()) as { ok?: boolean; analysisUrl?: string; error?: string };
      if (!response.ok || !payload.ok || !payload.analysisUrl) {
        throw new Error(payload.error ?? "Could not prepare the demo session.");
      }
      toast({
        title: "Demo session ready",
        description: "Pre-computed detections loaded. Review flags and record your decisions.",
        tone: "success",
      });
      router.push(payload.analysisUrl);
    } catch (error) {
      toast({
        title: "Demo unavailable",
        description: error instanceof Error ? error.message : "Unexpected error.",
        tone: "error",
      });
      setLoading(false);
    }
  }

  return (
    <Button onClick={startDemo} loading={loading} size={size} variant={variant} className={className}>
      {!loading ? <Sparkles className="h-4 w-4" /> : null}
      {loading ? "Preparing demo…" : children}
    </Button>
  );
}
