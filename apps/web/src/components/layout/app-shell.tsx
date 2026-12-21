"use client";

import {
  ArrowLeftRight,
  FileBarChart2,
  History,
  LayoutDashboard,
  Menu,
  Scale,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { FinCoreAssistant } from "@/components/assistant/fincore-assistant";
import { useFinCore } from "@/lib/fincore-context";
import type { UserRole } from "@/lib/types";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/transfers", label: "Transfers", icon: ArrowLeftRight },
  { href: "/beneficiaries", label: "Beneficiaries", icon: Users },
  { href: "/transactions", label: "Transactions", icon: History },
  { href: "/disputes", label: "Disputes", icon: Scale },
  { href: "/statements", label: "Statements", icon: FileBarChart2 },
  { href: "/operations", label: "Operations", icon: ShieldAlert },
];

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "customer", label: "Customer" },
  { value: "support_agent", label: "Support Agent" },
  { value: "ops_analyst", label: "Operations Analyst" },
  { value: "finance_admin", label: "Finance Admin" },
  { value: "platform_admin", label: "Platform Admin" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { role, setRole, setAssistantOpen, aiEnabled } = useFinCore();

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav aria-label="Main navigation" className="space-y-1">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active =
          href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
              active
                ? "bg-indigo-50 text-indigo-700"
                : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-indigo-600 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white p-4 lg:flex lg:flex-col">
          <div className="mb-6 flex items-center gap-2.5 px-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
              FC
            </div>
            <p className="text-sm font-bold leading-tight text-slate-900">
              FinCore
            </p>
          </div>

          {renderNavLinks()}

          <div className="mt-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
            <p className="font-semibold text-slate-800">Client Preview Mode</p>
            <p className="mt-1 leading-relaxed">
              Validation and role switching run locally here for Assessment 01.
              Server enforcement moves to{" "}
              <code className="rounded bg-slate-200 px-1">apps/api</code> in
              Assessments 02 &amp; 04.
            </p>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen ? (
          <div
            className="fixed inset-0 z-40 flex bg-slate-900/40 lg:hidden"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileMenuOpen(false);
            }}
          >
            <div className="flex w-64 flex-col bg-white p-4 shadow-xl">
              <div className="mb-5 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">FinCore</span>
                <button
                  type="button"
                  aria-label="Close navigation menu"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              {renderNavLinks(() => setMobileMenuOpen(false))}
            </div>
          </div>
        ) : null}

        {/* Content Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 lg:hidden"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
              <div>
                <p className="text-xs font-medium text-slate-500">
                  Simulated Workspace
                </p>
                <p className="text-sm font-semibold text-slate-900">
                  {NAV_ITEMS.find((n) =>
                    n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)
                  )?.label ?? "FinCore"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="simulated-role-select"
                  className="hidden text-xs font-medium text-slate-500 sm:inline"
                >
                  Simulated role
                </label>
                <select
                  id="simulated-role-select"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => setAssistantOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{aiEnabled ? "AI Assistant" : "AI Assistant (Off)"}</span>
              </button>
            </div>
          </header>

          <main
            id="main-content"
            className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6"
          >
            {children}
          </main>
        </div>
      </div>

      <FinCoreAssistant />
    </div>
  );
}

