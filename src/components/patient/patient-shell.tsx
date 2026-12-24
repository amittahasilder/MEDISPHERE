"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  Baby,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileClock,
  HandHeart,
  HeartPulse,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  PhoneCall,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  UserCheck,
  Users,
  X,
  AlertTriangle,
} from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  LOCALE_COOKIE_NAME,
  type UiLocale,
} from "@/lib/i18n/auth-messages";
import {
  getPatientMessages,
  type PatientUiMessages,
} from "@/lib/i18n/patient-messages";
import { PatientApiError } from "@/lib/api/patient-client";

interface ToastItem {
  readonly id: string;
  readonly tone: "success" | "error" | "info";
  readonly message: string;
}

interface PatientShellContextValue {
  readonly locale: UiLocale;
  readonly messages: PatientUiMessages;
  readonly theme: "light" | "dark";
  readonly actorName: string;
  readonly actorEmail: string;
  readonly pushToast: (tone: ToastItem["tone"], message: string) => void;
  readonly formatApiError: (error: unknown) => string;
}

const PatientShellContext = createContext<PatientShellContextValue | null>(null);

export function usePatientShell(): PatientShellContextValue {
  const ctx = useContext(PatientShellContext);
  if (!ctx) {
    throw new Error("usePatientShell must be used inside PatientShell.");
  }
  return ctx;
}

export interface BreadcrumbItem {
  readonly label: string;
  readonly href?: string;
}

interface PatientShellProps {
  readonly initialLocale: UiLocale;
  readonly actorName: string;
  readonly actorEmail: string;
  readonly breadcrumbs?: readonly BreadcrumbItem[];
  readonly children: ReactNode;
}

export function PatientShell({
  initialLocale,
  actorName,
  actorEmail,
  breadcrumbs,
  children,
}: PatientShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [locale, setLocale] = useState<UiLocale>(initialLocale);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [toasts, setToasts] = useState<readonly ToastItem[]>([]);

  const messages = useMemo(() => getPatientMessages(locale), [locale]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      try {
        const savedTheme = window.localStorage.getItem("medisphere_ui_theme");
        if (savedTheme === "dark") {
          setTheme("dark");
          document.documentElement.classList.add("dark");
        } else {
          document.documentElement.classList.remove("dark");
        }
      } catch {
        // Ignore storage access errors in restricted environments
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale === "bn" ? "bn" : "en";
  }, [locale]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      try {
        window.localStorage.setItem("medisphere_ui_theme", next);
      } catch {
        // Non-sensitive UI preference only
      }
      return next;
    });
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale((prev) => {
      const next: UiLocale = prev === "en" ? "bn" : "en";
      document.cookie = `${LOCALE_COOKIE_NAME}=${next}; path=/; max-age=31536000; samesite=lax`;
      return next;
    });
  }, []);

  const pushToast = useCallback((tone: ToastItem["tone"], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const formatApiError = useCallback(
    (error: unknown): string => {
      if (error instanceof PatientApiError) {
        if (error.status === 401) return messages.common.errorUnauthenticated;
        if (error.status === 403) return messages.common.errorForbidden;
        if (error.status === 404) return messages.common.errorNotFound;
        if (error.status === 409) return messages.common.errorConflict;
        if (error.status === 429) return messages.common.errorRateLimited;
        return error.message || messages.common.errorGeneric;
      }
      return messages.common.errorGeneric;
    },
    [messages],
  );

  const handleSignOut = useCallback(async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }, [router, signingOut]);

  const primaryLinks = useMemo(
    () => [
      {
        href: "/patient/dashboard",
        label: messages.nav.dashboard,
        icon: LayoutDashboard,
      },
      {
        href: "/patient/profile",
        label: messages.nav.profile,
        icon: User,
      },
      {
        href: "/patient/health-summary",
        label: messages.nav.healthSummary,
        icon: HeartPulse,
      },
      {
        href: "/patient/emergency-contacts",
        label: messages.nav.emergencyContacts,
        icon: PhoneCall,
      },
    ],
    [messages],
  );

  const zoneLinks = useMemo(
    () => [
      { href: "/kids", label: messages.nav.kidsZone, icon: Baby },
      { href: "/adult", label: messages.nav.adultZone, icon: Activity },
      { href: "/senior", label: messages.nav.seniorZone, icon: UserCheck },
    ],
    [messages],
  );

  const familyPrivacyLinks = useMemo(
    () => [
      { href: "/patient/family", label: messages.nav.family, icon: Users },
      {
        href: "/patient/dependents",
        label: messages.nav.dependents,
        icon: Baby,
      },
      {
        href: "/patient/guardians",
        label: messages.nav.guardians,
        icon: ShieldCheck,
      },
      {
        href: "/patient/caregivers",
        label: messages.nav.caregivers,
        icon: HandHeart,
      },
      {
        href: "/patient/consents",
        label: messages.nav.consents,
        icon: Lock,
      },
      {
        href: "/patient/access-history",
        label: messages.nav.accessHistory,
        icon: FileClock,
      },
    ],
    [messages],
  );

  const accountLinks = useMemo(
    () => [
      {
        href: "/account/subscriptions",
        label: messages.nav.subscriptions,
        icon: CreditCard,
      },
      {
        href: "/account/security",
        label: messages.nav.accountSettings,
        icon: Shield,
      },
    ],
    [messages],
  );

  const contextValue = useMemo<PatientShellContextValue>(
    () => ({
      locale,
      messages,
      theme,
      actorName,
      actorEmail,
      pushToast,
      formatApiError,
    }),
    [locale, messages, theme, actorName, actorEmail, pushToast, formatApiError],
  );

  const renderNavItem = (
    item: {
      readonly href: string;
      readonly label: string;
      readonly icon: typeof LayoutDashboard;
    },
    isCompact: boolean,
    onNavigate?: () => void,
  ) => {
    const active =
      pathname === item.href || pathname.startsWith(`${item.href}/`);
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        {...(onNavigate ? { onClick: onNavigate } : {})}
        aria-current={active ? "page" : undefined}
        {...(isCompact ? { title: item.label } : {})}
        className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
          active
            ? "bg-teal-600/12 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300"
            : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
        } ${isCompact ? "justify-center px-2" : ""}`}
      >
        <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
        {!isCompact && <span className="truncate">{item.label}</span>}
      </Link>
    );
  };

  return (
    <PatientShellContext.Provider value={contextValue}>
      <div className="min-h-screen bg-[var(--ms-bg)] text-[var(--ms-ink)]">
        <a
          href="#patient-main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-teal-700 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
        >
          {messages.nav.skipToContent}
        </a>

        <div className="flex min-h-screen">
          {/* Desktop collapsible sidebar */}
          <aside
            aria-label={messages.nav.primaryLabel}
            className={`hidden border-r border-[var(--ms-border)] bg-[var(--ms-surface)] lg:flex lg:flex-col lg:justify-between transition-[width] duration-200 ${
              collapsed ? "w-[74px]" : "w-[252px]"
            }`}
          >
            <div className="flex flex-col gap-5 p-3">
              <div className="flex items-center justify-between px-1.5 pt-1">
                <Link
                  href="/patient/dashboard"
                  className="flex items-center gap-2.5 min-w-0"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0D9488] text-white shadow-xs">
                    <Sparkles className="h-4.5 w-4.5" aria-hidden="true" />
                  </span>
                  {!collapsed && (
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold tracking-tight text-[var(--ms-ink)]">
                        MediSphere
                      </span>
                      <span className="block truncate text-[11px] text-[var(--ms-muted)]">
                        {messages.brandTagline}
                      </span>
                    </span>
                  )}
                </Link>
                <button
                  type="button"
                  onClick={() => setCollapsed((c) => !c)}
                  aria-label={
                    collapsed
                      ? messages.nav.expandSidebar
                      : messages.nav.collapseSidebar
                  }
                  className="rounded-lg p-1.5 text-[var(--ms-muted)] hover:bg-[var(--ms-surface-subtle)]"
                >
                  {collapsed ? (
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              <nav className="space-y-1">
                {primaryLinks.map((item) => renderNavItem(item, collapsed))}
              </nav>

              <div className="border-t border-[var(--ms-border)] pt-3">
                {!collapsed && (
                  <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ms-muted)]">
                    {messages.nav.familyPrivacyHeading}
                  </p>
                )}
                <nav className="space-y-1">
                  {familyPrivacyLinks.map((item) =>
                    renderNavItem(item, collapsed),
                  )}
                </nav>
              </div>

              <div className="border-t border-[var(--ms-border)] pt-3">
                {!collapsed && (
                  <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ms-muted)]">
                    {messages.nav.zonesHeading}
                  </p>
                )}
                <nav className="space-y-1">
                  {zoneLinks.map((item) => renderNavItem(item, collapsed))}
                </nav>
              </div>

              <div className="border-t border-[var(--ms-border)] pt-3">
                {!collapsed && (
                  <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ms-muted)]">
                    {messages.nav.accountHeading}
                  </p>
                )}
                <nav className="space-y-1">
                  {accountLinks.map((item) => renderNavItem(item, collapsed))}
                </nav>
              </div>
            </div>

            <div className="border-t border-[var(--ms-border)] p-3">
              {!collapsed && (
                <div className="mb-2.5 rounded-xl bg-[var(--ms-surface-subtle)] px-3 py-2">
                  <p className="truncate text-xs font-semibold text-[var(--ms-ink)]">
                    {actorName}
                  </p>
                  <p className="truncate text-[11px] text-[var(--ms-muted)]">
                    {actorEmail}
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/50 ${
                  collapsed ? "justify-center px-2" : ""
                }`}
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!collapsed && <span>{messages.nav.signOut}</span>}
              </button>
            </div>
          </aside>

          {/* Main column */}
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-30 border-b border-[var(--ms-border)] bg-[var(--ms-surface)]/95 backdrop-blur-sm">
              <div className="mx-auto flex h-15 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(true)}
                    aria-label={messages.nav.openMenu}
                    className="rounded-lg p-2 text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)] lg:hidden"
                  >
                    <Menu className="h-5 w-5" aria-hidden="true" />
                  </button>

                  {breadcrumbs && breadcrumbs.length > 0 ? (
                    <nav
                      aria-label="Breadcrumb"
                      className="flex min-w-0 items-center gap-1.5 text-sm"
                    >
                      {breadcrumbs.map((crumb, idx) => (
                        <span
                          key={`${crumb.label}-${idx}`}
                          className="flex min-w-0 items-center gap-1.5"
                        >
                          {idx > 0 && (
                            <span
                              aria-hidden="true"
                              className="text-[var(--ms-muted)]"
                            >
                              /
                            </span>
                          )}
                          {crumb.href ? (
                            <Link
                              href={crumb.href}
                              className="truncate text-[var(--ms-muted)] hover:text-[var(--ms-ink)]"
                            >
                              {crumb.label}
                            </Link>
                          ) : (
                            <span className="truncate font-semibold text-[var(--ms-ink)]">
                              {crumb.label}
                            </span>
                          )}
                        </span>
                      ))}
                    </nav>
                  ) : (
                    <span className="truncate text-sm font-semibold text-[var(--ms-ink)] lg:hidden">
                      MediSphere
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    data-testid="locale-toggle"
                    onClick={toggleLocale}
                    aria-label={messages.nav.switchLanguage}
                    className="rounded-lg border border-[var(--ms-border)] bg-[var(--ms-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
                  >
                    {locale === "en" ? "বাংলা" : "EN"}
                  </button>
                  <button
                    type="button"
                    data-testid="theme-toggle"
                    onClick={toggleTheme}
                    aria-label={
                      theme === "dark"
                        ? messages.nav.lightMode
                        : messages.nav.darkMode
                    }
                    className="rounded-lg border border-[var(--ms-border)] bg-[var(--ms-surface)] p-2 text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
                  >
                    {theme === "dark" ? (
                      <Sun className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Moon className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </header>

            <main
              id="patient-main-content"
              className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:px-6 lg:pb-10"
            >
              {children}
            </main>
          </div>
        </div>

        {/* Mobile slide-over navigation drawer */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 flex lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label={messages.nav.primaryLabel}
          >
            <div
              className="fixed inset-0 bg-slate-950/50"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative z-10 flex w-72 max-w-[85vw] flex-col justify-between bg-[var(--ms-surface)] p-4 shadow-xl">
              <div className="space-y-4 overflow-y-auto">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-[var(--ms-ink)]">
                    MediSphere
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label={messages.nav.closeMenu}
                    className="rounded-lg p-1.5 text-[var(--ms-muted)] hover:bg-[var(--ms-surface-subtle)]"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
                <nav className="space-y-1">
                  {primaryLinks.map((item) =>
                    renderNavItem(item, false, () => setMobileMenuOpen(false)),
                  )}
                </nav>
                <div className="border-t border-[var(--ms-border)] pt-3">
                  <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ms-muted)]">
                    {messages.nav.familyPrivacyHeading}
                  </p>
                  <nav className="space-y-1">
                    {familyPrivacyLinks.map((item) =>
                      renderNavItem(item, false, () => setMobileMenuOpen(false)),
                    )}
                  </nav>
                </div>
                <div className="border-t border-[var(--ms-border)] pt-3">
                  <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ms-muted)]">
                    {messages.nav.zonesHeading}
                  </p>
                  <nav className="space-y-1">
                    {zoneLinks.map((item) =>
                      renderNavItem(item, false, () => setMobileMenuOpen(false)),
                    )}
                  </nav>
                </div>
                <div className="border-t border-[var(--ms-border)] pt-3">
                  <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ms-muted)]">
                    {messages.nav.accountHeading}
                  </p>
                  <nav className="space-y-1">
                    {accountLinks.map((item) =>
                      renderNavItem(item, false, () => setMobileMenuOpen(false)),
                    )}
                  </nav>
                </div>
              </div>
              <div className="border-t border-[var(--ms-border)] pt-3">
                <p className="truncate px-2 text-xs font-semibold text-[var(--ms-ink)]">
                  {actorName}
                </p>
                <p className="mb-2 truncate px-2 text-[11px] text-[var(--ms-muted)]">
                  {actorEmail}
                </p>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/50"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>{messages.nav.signOut}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mobile bottom navigation */}
        <nav
          aria-label={messages.nav.primaryLabel}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--ms-border)] bg-[var(--ms-surface)]/95 backdrop-blur-sm lg:hidden"
        >
          <div className="grid grid-cols-4 gap-1 px-2 py-1.5">
            {primaryLinks.map((item) => {
              const active =
                pathname === item.href || pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium ${
                    active
                      ? "text-teal-700 dark:text-teal-300"
                      : "text-[var(--ms-muted)]"
                  }`}
                >
                  <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                  <span className="max-w-full truncate px-1">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Privacy-safe toast notifications */}
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-20 right-4 z-50 flex max-w-sm flex-col gap-2 lg:bottom-6"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              className={`pointer-events-auto flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium shadow-md ${
                toast.tone === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
                  : toast.tone === "error"
                    ? "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100"
                    : "border-[var(--ms-border)] bg-[var(--ms-surface)] text-[var(--ms-ink)]"
              }`}
            >
              {toast.tone === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{toast.message}</span>
            </div>
          ))}
        </div>
      </div>
    </PatientShellContext.Provider>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true">
      <div className="h-8 w-56 rounded-lg bg-[var(--ms-surface-subtle)]" />
      <div className="h-4 w-80 max-w-full rounded bg-[var(--ms-surface-subtle)]" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-36 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)]" />
        <div className="h-36 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)]" />
        <div className="h-36 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)]" />
      </div>
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
  retryLabel,
}: {
  readonly message: string;
  readonly onRetry?: () => void;
  readonly retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-100 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden="true" />
        <p>{message}</p>
      </div>
      {onRetry && retryLabel && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100"
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}

export function EmptyStateCard({
  title,
  body,
  action,
}: {
  readonly title: string;
  readonly body: string;
  readonly action?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--ms-border)] bg-[var(--ms-surface)] p-6 text-center">
      <h2 className="text-base font-semibold text-[var(--ms-ink)]">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--ms-muted)]">
        {body}
      </p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  tone = "primary",
  busy = false,
  onConfirm,
  onCancel,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly body: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly tone?: "primary" | "danger";
  readonly busy?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/60"
        onClick={onCancel}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6 shadow-xl">
        <h2
          id="confirm-dialog-title"
          className="text-lg font-semibold text-[var(--ms-ink)]"
        >
          {title}
        </h2>
        <p className="mt-2 text-sm text-[var(--ms-muted)]">{body}</p>
        <div className="mt-6 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-xl border border-[var(--ms-border)] bg-[var(--ms-surface)] px-4 py-2 text-sm font-medium text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`rounded-xl px-4 py-2 text-sm font-semibold text-white ${
              tone === "danger"
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-[#0D9488] hover:bg-[#0F766E]"
            } disabled:opacity-60`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
