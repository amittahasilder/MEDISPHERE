"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import {
  getAuthDictionary,
  LOCALE_COOKIE_NAME,
  type UiLocale,
} from "@/lib/i18n/auth-messages";

interface AuthShellProps {
  readonly locale: UiLocale;
  readonly isAuthenticated?: boolean;
  readonly maxWidthClass?: string;
  readonly children: ReactNode;
}

export function AuthShell({
  locale,
  isAuthenticated = false,
  maxWidthClass = "max-w-xl",
  children,
}: AuthShellProps) {
  const router = useRouter();
  const dict = getAuthDictionary(locale);

  function toggleLocale(): void {
    const nextLocale: UiLocale = locale === "en" ? "bn" : "en";
    document.cookie = `${LOCALE_COOKIE_NAME}=${nextLocale}; Path=/; Max-Age=31536000; SameSite=Lax`;
    router.refresh();
  }

  async function handleSignOut(): Promise<void> {
    await authClient.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <Link href="/" className="flex flex-col">
            <span className="text-base font-semibold tracking-tight text-teal-800">
              MediSphere
            </span>
            <span className="text-xs text-slate-500">{dict.brandTagline}</span>
          </Link>

          <nav
            aria-label="Primary authentication navigation"
            className="flex flex-wrap items-center gap-3 text-sm"
          >
            <Link
              href="/"
              className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              {dict.navHome}
            </Link>
            <Link
              href="/pricing"
              className="rounded px-2 py-1 text-slate-700 hover:bg-teal-50 hover:text-teal-800"
            >
              {locale === "bn" ? "মূল্য তালিকা" : "Pricing"}
            </Link>

            {isAuthenticated ? (
              <>
                <Link
                  href="/account"
                  className="rounded px-2 py-1 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                >
                  {dict.navAccount}
                </Link>
                <Link
                  href="/account/subscriptions"
                  className="rounded px-2 py-1 text-slate-700 hover:bg-teal-50 hover:text-teal-800"
                >
                  {locale === "bn" ? "সাবস্ক্রিপশন" : "Subscriptions"}
                </Link>
                <Link
                  href="/account/billing"
                  className="rounded px-2 py-1 text-slate-700 hover:bg-teal-50 hover:text-teal-800"
                >
                  {locale === "bn" ? "বিলিং" : "Billing"}
                </Link>
                <Link
                  href="/account/workspaces"
                  className="rounded px-2 py-1 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                >
                  {dict.navWorkspaces}
                </Link>
                <Link
                  href="/account/security"
                  className="rounded px-2 py-1 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                >
                  {dict.navSecurity}
                </Link>
                <Link
                  href="/account/sessions"
                  className="rounded px-2 py-1 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                >
                  {dict.navSessions}
                </Link>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {dict.signOut}
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="rounded px-2 py-1 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                >
                  {dict.navLogin}
                </Link>
                <Link
                  href="/register"
                  className="rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                >
                  {dict.navRegister}
                </Link>
              </>
            )}

            <button
              type="button"
              onClick={toggleLocale}
              className="rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100"
            >
              {dict.switchLanguageLabel}
            </button>
          </nav>
        </div>
      </header>

      <main className={`mx-auto ${maxWidthClass} px-6 py-10`}>{children}</main>
    </div>
  );
}
