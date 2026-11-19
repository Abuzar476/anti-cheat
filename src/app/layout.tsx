import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { AppShell } from "@/components/app-shell";
import { ToastProvider } from "@/components/toast";

export const metadata: Metadata = {
  title: "ExamGuard AI — Invigilator Assistant",
  description:
    "AI-powered invigilator assistant that flags observable behaviour in exam halls for human review. Never an accusation — always a human decision.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#04070d] text-slate-200 antialiased">
        <ToastProvider>
          <AppShell>{children}</AppShell>
        </ToastProvider>
      </body>
    </html>
  );
}
