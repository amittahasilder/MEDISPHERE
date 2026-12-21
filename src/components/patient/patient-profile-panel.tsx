"use client";

import { ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  createMyPatientProfile,
  fetchMyPatientProfile,
  isAbortError,
  submitIdentityCorrection,
  updateMyPatientProfile,
  type MyPatientProfilePayload,
} from "@/lib/api/patient-client";
import { ErrorBanner, PageSkeleton, usePatientShell } from "./patient-shell";

const BLOOD_GROUPS = [
  "UNKNOWN",
  "A_POS",
  "A_NEG",
  "B_POS",
  "B_NEG",
  "AB_POS",
  "AB_NEG",
  "O_POS",
  "O_NEG",
] as const;

export function PatientProfilePanel() {
  const { messages, pushToast, formatApiError } = usePatientShell();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [record, setRecord] = useState<MyPatientProfilePayload | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Create/edit form fields
  const [fullName, setFullName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [biologicalSex, setBiologicalSex] = useState<
    "FEMALE" | "MALE" | "INTERSEX" | "PREFER_NOT_TO_SAY"
  >("PREFER_NOT_TO_SAY");
  const [bloodGroup, setBloodGroup] = useState("UNKNOWN");
  const [preferredLocale, setPreferredLocale] = useState<"EN_BD" | "BN_BD">(
    "EN_BD",
  );
  const [phone, setPhone] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [district, setDistrict] = useState("");
  const [division, setDivision] = useState("");

  // Sensitive identity correction state
  const [corrFullName, setCorrFullName] = useState("");
  const [corrDob, setCorrDob] = useState("");
  const [corrReason, setCorrReason] = useState("");
  const [corrSaving, setCorrSaving] = useState(false);

  const hydrate = useCallback((payload: MyPatientProfilePayload | null) => {
    setRecord(payload);
    if (!payload) return;
    const p = payload.profile;
    setFullName(p.fullName);
    setDisplayName(p.displayName ?? "");
    setDateOfBirth(p.dateOfBirth.slice(0, 10));
    setBiologicalSex(p.biologicalSex);
    setBloodGroup(p.bloodGroup);
    setPreferredLocale(p.preferredLocale);
    setPhone(p.phone ?? "");
    setAddressLine(p.addressLine ?? "");
    setDistrict(p.district ?? "");
    setDivision(p.division ?? "");
    setCorrFullName(p.fullName);
    setCorrDob(p.dateOfBirth.slice(0, 10));
    setDirty(false);
  }, []);

  const load = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await fetchMyPatientProfile(signal);
        hydrate(res);
        setError(null);
      } catch (err) {
        if (isAbortError(err)) return;
        setError(formatApiError(err));
      } finally {
        setLoading(false);
      }
    },
    [formatApiError, hydrate],
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        void load(controller.signal, false);
      }
    });
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (!dirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirty]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      if (!record) {
        const created = await createMyPatientProfile({
          fullName: fullName.trim(),
          ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
          dateOfBirth,
          biologicalSex,
          bloodGroup,
          preferredLocale,
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          ...(addressLine.trim() ? { addressLine: addressLine.trim() } : {}),
          ...(district.trim() ? { district: district.trim() } : {}),
          ...(division.trim() ? { division: division.trim() } : {}),
        });
        hydrate(created);
        pushToast("success", messages.profile.createdToast);
      } else {
        const updated = await updateMyPatientProfile({
          displayName: displayName.trim() || null,
          biologicalSex,
          bloodGroup,
          preferredLocale,
          phone: phone.trim() || null,
          addressLine: addressLine.trim() || null,
          district: district.trim() || null,
          division: division.trim() || null,
        });
        hydrate(updated);
        pushToast("success", messages.profile.savedToast);
      }
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSensitiveCorrection = async (e: FormEvent) => {
    e.preventDefault();
    if (corrSaving || !record) return;
    setCorrSaving(true);
    setError(null);
    try {
      const payload: {
        fullName?: string;
        dateOfBirth?: string;
        correctionReason: string;
      } = {
        correctionReason: corrReason.trim(),
      };
      if (corrFullName.trim() && corrFullName.trim() !== record.profile.fullName) {
        payload.fullName = corrFullName.trim();
      }
      if (corrDob && corrDob !== record.profile.dateOfBirth.slice(0, 10)) {
        payload.dateOfBirth = corrDob;
      }
      const updated = await submitIdentityCorrection(payload);
      hydrate(updated);
      setCorrReason("");
      pushToast("success", messages.profile.correctionToast);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setCorrSaving(false);
    }
  };

  if (loading) return <PageSkeleton />;

  const m = messages.profile;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ms-ink)]">
            {record ? m.title : m.createTitle}
          </h1>
          <p className="mt-1 text-sm text-[var(--ms-muted)]">
            {record ? m.editSubtitle : m.createSubtitle}
          </p>
        </div>
        {record && (
          <div className="rounded-xl border border-[var(--ms-border)] bg-[var(--ms-surface)] px-3.5 py-2 text-xs">
            <span className="text-[var(--ms-muted)]">
              {messages.dashboard.completionTitle}:{" "}
            </span>
            <span className="font-bold text-[#0D9488]">
              {record.completion.percent}%
            </span>
          </div>
        )}
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void load()}
          retryLabel={messages.common.retry}
        />
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="patient-full-name"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.fullName}
            </label>
            <input
              id="patient-full-name"
              type="text"
              required
              disabled={Boolean(record)}
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                setDirty(true);
              }}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)] disabled:opacity-65"
            />
          </div>

          <div>
            <label
              htmlFor="patient-display-name"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.displayName}
            </label>
            <input
              id="patient-display-name"
              type="text"
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                setDirty(true);
              }}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
            />
          </div>

          <div>
            <label
              htmlFor="patient-dob"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.dateOfBirth}
            </label>
            <input
              id="patient-dob"
              type="date"
              required
              disabled={Boolean(record)}
              value={dateOfBirth}
              onChange={(e) => {
                setDateOfBirth(e.target.value);
                setDirty(true);
              }}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)] disabled:opacity-65"
            />
          </div>

          <div>
            <label
              htmlFor="patient-sex"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.biologicalSex}
            </label>
            <select
              id="patient-sex"
              value={biologicalSex}
              onChange={(e) => {
                setBiologicalSex(
                  e.target.value as
                    | "FEMALE"
                    | "MALE"
                    | "INTERSEX"
                    | "PREFER_NOT_TO_SAY",
                );
                setDirty(true);
              }}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
            >
              {Object.entries(m.sexOptions).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="patient-blood-group"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.bloodGroup}
            </label>
            <select
              id="patient-blood-group"
              value={bloodGroup}
              onChange={(e) => {
                setBloodGroup(e.target.value);
                setDirty(true);
              }}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
            >
              {BLOOD_GROUPS.map((bg) => (
                <option key={bg} value={bg}>
                  {bg.replace("_", " ")}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="patient-locale"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.preferredLocale}
            </label>
            <select
              id="patient-locale"
              value={preferredLocale}
              onChange={(e) => {
                setPreferredLocale(e.target.value as "EN_BD" | "BN_BD");
                setDirty(true);
              }}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
            >
              {Object.entries(m.localeOptions).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="patient-phone"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.phone}
            </label>
            <input
              id="patient-phone"
              type="tel"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setDirty(true);
              }}
              placeholder="+8801XXXXXXXXX"
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
            />
          </div>

          <div>
            <label
              htmlFor="patient-district"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.district}
            </label>
            <input
              id="patient-district"
              type="text"
              value={district}
              onChange={(e) => {
                setDistrict(e.target.value);
                setDirty(true);
              }}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
            />
          </div>

          <div>
            <label
              htmlFor="patient-division"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.division}
            </label>
            <input
              id="patient-division"
              type="text"
              value={division}
              onChange={(e) => {
                setDivision(e.target.value);
                setDirty(true);
              }}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
            />
          </div>

          <div>
            <label
              htmlFor="patient-address"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.addressLine}
            </label>
            <input
              id="patient-address"
              type="text"
              value={addressLine}
              onChange={(e) => {
                setAddressLine(e.target.value);
                setDirty(true);
              }}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
            />
          </div>
        </div>

        <p className="text-xs text-[var(--ms-muted)]">{m.readOnlyNotice}</p>

        <div className="flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#0D9488] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
          >
            {saving
              ? messages.common.saving
              : record
                ? m.updateButton
                : m.createButton}
          </button>
        </div>
      </form>

      {record && (
        <form
          onSubmit={handleSensitiveCorrection}
          className="space-y-4 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                {m.sensitiveTitle}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ms-muted)]">
                {m.sensitiveSubtitle}
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="corr-full-name"
                className="block text-sm font-medium text-[var(--ms-ink)]"
              >
                {m.fullName}
              </label>
              <input
                id="corr-full-name"
                type="text"
                value={corrFullName}
                onChange={(e) => setCorrFullName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
              />
            </div>
            <div>
              <label
                htmlFor="corr-dob"
                className="block text-sm font-medium text-[var(--ms-ink)]"
              >
                {m.dateOfBirth}
              </label>
              <input
                id="corr-dob"
                type="date"
                value={corrDob}
                onChange={(e) => setCorrDob(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="corr-reason"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.correctionReason}
            </label>
            <input
              id="corr-reason"
              type="text"
              required
              minLength={8}
              value={corrReason}
              onChange={(e) => setCorrReason(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={corrSaving || corrReason.trim().length < 8}
              className="rounded-xl border border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] px-4 py-2 text-sm font-semibold text-[var(--ms-ink)] hover:bg-[var(--ms-border)] disabled:opacity-50"
            >
              {corrSaving ? messages.common.saving : m.correctionButton}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
