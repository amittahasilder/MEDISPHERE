"use client";

import { useState } from "react";
import { getAuthDictionary, type UiLocale } from "@/lib/i18n/auth-messages";

interface PasswordFieldProps {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (nextValue: string) => void;
  readonly autoComplete: "current-password" | "new-password";
  readonly locale: UiLocale;
  readonly showRequirements?: boolean;
  readonly required?: boolean;
  readonly disabled?: boolean;
}

export function PasswordField({
  id,
  name,
  label,
  value,
  onChange,
  autoComplete,
  locale,
  showRequirements = false,
  required = true,
  disabled = false,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const dict = getAuthDictionary(locale);

  const checks = [
    { met: value.length >= 10, label: dict.passwordRuleLength },
    { met: /[A-Z]/.test(value), label: dict.passwordRuleUpper },
    { met: /[a-z]/.test(value), label: dict.passwordRuleLower },
    { met: /\d/.test(value), label: dict.passwordRuleDigit },
    { met: /[^A-Za-z0-9]/.test(value), label: dict.passwordRuleSymbol },
  ];

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          disabled={disabled}
          className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 pr-16 text-sm text-slate-900 shadow-xs focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none disabled:bg-slate-100"
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-pressed={visible}
          aria-label={visible ? dict.hidePassword : dict.showPassword}
          className="absolute inset-y-1 right-1 rounded px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          {visible ? dict.hidePassword : dict.showPassword}
        </button>
      </div>

      {showRequirements ? (
        <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-medium text-slate-700">
            {dict.passwordRulesTitle}
          </p>
          <ul className="mt-1.5 space-y-1 text-xs">
            {checks.map((check) => (
              <li
                key={check.label}
                className={check.met ? "text-emerald-700" : "text-slate-500"}
              >
                {check.met ? "✓ " : "• "}
                {check.label}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
