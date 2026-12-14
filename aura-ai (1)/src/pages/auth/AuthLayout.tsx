import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { BrandMark } from '../../components/ui/Components';

export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { resolvedTheme, applyTheme } = useAuth();

  return (
    <div className="min-h-dvh grid desktop:grid-cols-12 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-x-clip">
      {/* Left Architectural Panel (Desktop 1200px+) */}
      <div className="hidden desktop:flex desktop:col-span-5 relative overflow-hidden bg-slate-900 border-r border-slate-800 flex-col justify-between p-10">
        <img
          src="/src/assets/images/auth_aura_editorial_1797238648271.jpg"
          alt="AURA AI architectural glass geometry"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/70" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-indigo-500 flex items-center justify-center border border-indigo-400/30">
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2">
              <circle cx="12" cy="12" r="7" />
              <circle cx="12" cy="12" r="2.2" fill="currentColor" />
            </svg>
          </div>
          <span className="font-display text-xl font-bold tracking-tight text-white">AURA AI</span>
        </div>

        <div className="relative z-10 space-y-4 max-w-md">
          <p className="font-display text-3xl font-semibold leading-tight text-white text-balance">
            Your Personal AI. Your Everyday Automation.
          </p>
          <p className="text-sm leading-relaxed text-slate-300">
            Meet AURA—your private workspace assistant for persistent memory, structured tasks,
            scheduled reminders, calendar planning, and personal notes.
          </p>
          <div className="pt-4 border-t border-white/15 flex items-center gap-3 text-xs text-slate-300">
            <span>Isolated per-user data</span>
            <span aria-hidden="true">·</span>
            <span>Real-time streaming chat</span>
            <span aria-hidden="true">·</span>
            <span>Automated workflows</span>
          </div>
        </div>
      </div>

      {/* Right Auth Form Panel */}
      <div className="desktop:col-span-7 flex flex-col min-h-dvh pt-safe pb-safe">
        <header className="h-14 sm:h-16 px-4 sm:px-6 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 desktop:border-b-0">
          <div className="desktop:hidden">
            <BrandMark />
          </div>
          <div className="hidden desktop:block" />
          <button
            type="button"
            onClick={() => applyTheme(resolvedTheme === 'dark' ? 'light' : 'dark', false)}
            aria-label={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <div className="flex-1 flex items-center justify-center px-4 sm:px-6 py-6 sm:py-10">
          <div className="w-full max-w-md space-y-6">
            <div className="space-y-2">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                {title}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{subtitle}</p>
            </div>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
