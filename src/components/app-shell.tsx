"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ChevronRight,
  FileBarChart2,
  LayoutDashboard,
  Menu,
  ScanLine,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Video,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { TryDemoButton } from "@/components/demo-button";
import { cn } from "@/components/ui";

const NAV = [
  { href: "/", label: "Live Detector", icon: Video },
  { href: "/dashboard", label: "Sessions", icon: LayoutDashboard },
  { href: "/live", label: "CCTV / Camera", icon: Activity },
  { href: "/settings", label: "Settings", icon: Settings },
];

function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-2.5">
      <span className="relative grid h-8 w-8 place-items-center rounded-lg border border-white/15 bg-white/[0.04] text-white">
        <ShieldCheck className="h-4 w-4" />
        <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-neutral-300" />
      </span>
      <span className="leading-tight">
        <span className="block text-xs font-semibold tracking-tight text-white">
          ExamHall <span className="font-normal text-neutral-400">Proctor</span>
        </span>
        <span className="micro block text-[9px] tracking-[0.14em] text-neutral-500">Autonomous Monitoring</span>
      </span>
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const isAnalysis = pathname.startsWith("/analysis");

  return (
    <div className="relative flex min-h-screen flex-col bg-[#07090e]">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[#07090e]">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_40%_at_50%_0%,rgba(255,255,255,0.03),transparent)]" />
      </div>

      <header className="no-print sticky top-0 z-50 border-b border-white/[0.07] bg-[#07090e]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-14 w-full max-w-[1500px] items-center gap-4 px-4 sm:px-6">
          <Logo />
          <nav className="ml-6 hidden items-center gap-1 lg:flex">
            {NAV.map((item) => {
              const active =
                pathname === item.href ||
                (item.href !== "/" && pathname.startsWith(`${item.href}/`));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "bg-white/[0.08] text-white"
                      : "text-neutral-400 hover:bg-white/[0.03] hover:text-neutral-200",
                  )}
                >
                  <item.icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden items-center gap-2 rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1.5 md:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-neutral-300" />
              <span className="font-mono text-[10px] tracking-[0.1em] text-neutral-400">
                Local inference
              </span>
            </div>
            <TryDemoButton size="sm" className="hidden sm:inline-flex">
              Try demo
            </TryDemoButton>
            <button
              type="button"
              className="rounded-md border border-white/10 p-2 text-neutral-300 lg:hidden"
              onClick={() => setOpen((value) => !value)}
              aria-label="Toggle navigation"
            >
              {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <AnimatePresence>
          {open ? (
            <motion.nav
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden border-t border-white/[0.07] bg-[#07090e] lg:hidden"
            >
              <div className="flex flex-col gap-1 px-4 py-3">
                {NAV.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="flex items-center justify-between rounded-md px-3 py-2.5 text-sm text-neutral-300 hover:bg-white/[0.05]"
                  >
                    <span className="flex items-center gap-2">
                      <item.icon className="h-4 w-4 text-neutral-500" />
                      {item.label}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-neutral-600" />
                  </Link>
                ))}
              </div>
            </motion.nav>
          ) : null}
        </AnimatePresence>
      </header>

      <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>

      {!isAnalysis ? (
        <footer className="no-print border-t border-white/[0.06] bg-[#05070a]">
          <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-4 px-4 py-6 sm:px-6 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-3">
              <ScanLine className="mt-0.5 h-4 w-4 shrink-0 text-neutral-500" />
              <p className="max-w-xl text-[11px] leading-relaxed text-neutral-500">
                ExamHall Proctor assists invigilators by flagging observable behaviours for human review. It never determines
                misconduct, never performs emotion recognition, and must not be the sole basis for
                any disciplinary action. Footage stays on this device.
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-neutral-500">
              <Link href="/limitations" className="hover:text-white">
                Limitations
              </Link>
              <Link href="/report" className="inline-flex items-center gap-1 hover:text-white">
                <FileBarChart2 className="h-3.5 w-3.5" /> Reports
              </Link>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-600">
                v1.0 · human-in-the-loop
              </span>
            </div>
          </div>
        </footer>
      ) : null}
    </div>
  );
}
