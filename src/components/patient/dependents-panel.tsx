"use client";

import { Baby, Lock, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  fetchMinorDetail,
  fetchMyDependents,
  isAbortError,
  type DependentSummaryDto,
  type MinorDetailPayload,
} from "@/lib/api/patient-client";
import {
  createMinorApi,
  updateMinorProfileApi,
} from "@/lib/api/patient-portal-client";
import { getPatientPortalMessages } from "@/lib/i18n/patient-portal-messages";
import {
  EmptyStateCard,
  ErrorBanner,
  PageSkeleton,
  usePatientShell,
} from "./patient-shell";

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

export function DependentsPanel() {
  const { locale, messages, pushToast, formatApiError } = usePatientShell();
  const pm = getPatientPortalMessages(locale);
  const m = pm.dependents;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dependents, setDependents] = useState<readonly DependentSummaryDto[]>(
    [],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<MinorDetailPayload | null>(null);
  const [restrictedMsg, setRestrictedMsg] = useState<string | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Create minor form
  const [fullName, setFullName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [dob, setDob] = useState("");
  const [sex, setSex] = useState("PREFER_NOT_TO_SAY");
  const [bloodGroup, setBloodGroup] = useState("UNKNOWN");
  const [relType, setRelType] = useState("FATHER");
  const [scope, setScope] = useState("FULL_PARENTAL");
  const [evidenceNote, setEvidenceNote] = useState("");
  const [creating, setCreating] = useState(false);

  // Edit verified minor permitted fields
  const [editDisplay, setEditDisplay] = useState("");
  const [editBlood, setEditBlood] = useState("UNKNOWN");
  const [updating, setUpdating] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  const loadList = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const list = await fetchMyDependents(signal);
        setDependents(list);
        setSelectedId((prev) =>
          prev && list.some((d) => d.minorPatientId === prev)
            ? prev
            : (list[0]?.minorPatientId ?? null),
        );
        setError(null);
      } catch (err) {
        if (isAbortError(err)) return;
        setError(formatApiError(err));
      } finally {
        setLoading(false);
      }
    },
    [formatApiError],
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        void loadList(controller.signal, false);
      }
    });
    return () => controller.abort();
  }, [loadList]);

  const selectedDep =
    dependents.find((d) => d.minorPatientId === selectedId) ?? null;

  const handleSelectDependent = useCallback((minorId: string) => {
    // Immediately clear previous dependent state & abort stale request
    abortRef.current?.abort();
    seqRef.current += 1;
    setDetail(null);
    setRestrictedMsg(null);
    setSelectedId(minorId);
  }, []);

  useEffect(() => {
    abortRef.current?.abort();
    const seq = ++seqRef.current;
    if (!selectedDep) return;

    if (
      !selectedDep.canViewPrivateProfile ||
      selectedDep.verificationStatus !== "VERIFIED" ||
      selectedDep.isDisputed
    ) {
      void Promise.resolve().then(() => {
        if (seqRef.current !== seq) return;
        setLoadingDetail(false);
        setDetail(null);
        setRestrictedMsg(
          selectedDep.isDisputed ||
            selectedDep.verificationStatus === "SUSPENDED" ||
            selectedDep.verificationStatus === "REVOKED" ||
            selectedDep.verificationStatus === "EXPIRED"
            ? m.restrictedNotice
            : m.pendingNotice,
        );
      });
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    void (async () => {
      setLoadingDetail(true);
      try {
        const d = await fetchMinorDetail(
          selectedDep.minorPatientId,
          controller.signal,
        );
        if (seqRef.current !== seq) return;
        setDetail(d);
        setEditDisplay(d.displayName ?? "");
        setEditBlood(d.bloodGroup);
        setRestrictedMsg(null);
      } catch (err) {
        if (isAbortError(err) || seqRef.current !== seq) return;
        setDetail(null);
        setRestrictedMsg(formatApiError(err));
      } finally {
        if (seqRef.current === seq) setLoadingDetail(false);
      }
    })();

    return () => controller.abort();
  }, [selectedDep, formatApiError, m.pendingNotice, m.restrictedNotice]);

  const handleCreateMinor = async (e: FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      await createMinorApi({
        fullName: fullName.trim(),
        ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
        dateOfBirth: dob,
        biologicalSex: sex,
        bloodGroup,
        relationshipType: relType,
        authorityScope: scope,
        verificationEvidenceNote: evidenceNote.trim(),
      });
      setFullName("");
      setDisplayName("");
      setDob("");
      setEvidenceNote("");
      pushToast("success", m.createdToast);
      await loadList(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateMinor = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || updating) return;
    setUpdating(true);
    setError(null);
    try {
      await updateMinorProfileApi(detail.id, {
        displayName: editDisplay.trim() || null,
        bloodGroup: editBlood,
      });
      pushToast("success", m.updatedToast);
      const refreshed = await fetchMinorDetail(detail.id);
      setDetail(refreshed);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setUpdating(false);
    }
  };

  if (loading) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--ms-ink)]">
          {m.title}
        </h1>
        <p className="mt-1 text-sm text-[var(--ms-muted)]">{m.subtitle}</p>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] p-4 text-xs text-[var(--ms-muted)]">
        <Baby
          className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]"
          aria-hidden="true"
        />
        <p>{m.minorIdentityNotice}</p>
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void loadList(undefined, true)}
          retryLabel={messages.common.retry}
        />
      )}

      {/* Dependent switcher & active detail */}
      {dependents.length === 0 ? (
        <EmptyStateCard title={m.emptyTitle} body={m.emptyBody} />
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
            <p className="text-sm font-semibold text-[var(--ms-ink)]">
              {m.selectLabel}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {dependents.map((dep) => {
                const selected = dep.minorPatientId === selectedId;
                const verified =
                  dep.verificationStatus === "VERIFIED" && !dep.isDisputed;
                return (
                  <button
                    key={dep.guardianRelationshipId}
                    type="button"
                    onClick={() => handleSelectDependent(dep.minorPatientId)}
                    aria-pressed={selected}
                    className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium ${
                      selected
                        ? "border-[#0D9488] bg-teal-600/10 text-teal-800 dark:text-teal-200"
                        : "border-[var(--ms-border)] bg-[var(--ms-bg)] text-[var(--ms-ink)]"
                    }`}
                  >
                    {verified ? (
                      <ShieldCheck
                        className="h-4 w-4 text-emerald-600"
                        aria-hidden="true"
                      />
                    ) : (
                      <Lock
                        className="h-4 w-4 text-amber-600"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {dep.minorSummary.displayName ||
                        dep.minorSummary.fullName ||
                        messages.ageZones.KIDS}
                    </span>
                    <span className="rounded-full bg-[var(--ms-surface-subtle)] px-2 py-0.5 text-[11px]">
                      {pm.labels.guardianStatuses[dep.verificationStatus] ??
                        dep.verificationStatus}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {loadingDetail ? (
            <PageSkeleton />
          ) : restrictedMsg ? (
            <div
              role="status"
              className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <Lock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <p>{restrictedMsg}</p>
            </div>
          ) : detail ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
                <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                  {detail.fullName}
                </h2>
                <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-[var(--ms-muted)]">
                      {messages.profile.dateOfBirth}
                    </dt>
                    <dd className="font-semibold text-[var(--ms-ink)]">
                      {detail.dateOfBirth.slice(0, 10)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[var(--ms-muted)]">
                      {messages.profile.bloodGroup}
                    </dt>
                    <dd className="font-semibold text-[var(--ms-ink)]">
                      {detail.bloodGroup.replace("_", " ")}
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-[var(--ms-muted)]">
                  {m.adulthoodNotice}
                </p>
              </section>

              <form
                onSubmit={handleUpdateMinor}
                className="space-y-3 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5"
              >
                <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                  {m.editPermittedTitle}
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="minor-edit-display"
                      className="block text-xs font-medium text-[var(--ms-ink)]"
                    >
                      {messages.profile.displayName}
                    </label>
                    <input
                      id="minor-edit-display"
                      type="text"
                      value={editDisplay}
                      onChange={(e) => setEditDisplay(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="minor-edit-blood"
                      className="block text-xs font-medium text-[var(--ms-ink)]"
                    >
                      {messages.profile.bloodGroup}
                    </label>
                    <select
                      id="minor-edit-blood"
                      value={editBlood}
                      onChange={(e) => setEditBlood(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3 py-2 text-sm"
                    >
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg.replace("_", " ")}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={updating}
                    className="rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
                  >
                    {updating ? messages.common.saving : messages.common.save}
                  </button>
                </div>
              </form>
            </div>
          ) : null}
        </div>
      )}

      {/* Register guardian-managed minor */}
      <form
        onSubmit={handleCreateMinor}
        className="space-y-4 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6"
      >
        <h2 className="text-base font-semibold text-[var(--ms-ink)]">
          {m.addMinorTitle}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="minor-full-name"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {messages.profile.fullName}
            </label>
            <input
              id="minor-full-name"
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="minor-display-name"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {messages.profile.displayName}
            </label>
            <input
              id="minor-display-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="minor-dob"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {messages.profile.dateOfBirth}
            </label>
            <input
              id="minor-dob"
              type="date"
              required
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="minor-sex"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {messages.profile.biologicalSex}
            </label>
            <select
              id="minor-sex"
              value={sex}
              onChange={(e) => setSex(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            >
              {Object.entries(messages.profile.sexOptions).map(([val, lbl]) => (
                <option key={val} value={val}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="minor-rel-type"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.relationshipLabel}
            </label>
            <select
              id="minor-rel-type"
              value={relType}
              onChange={(e) => setRelType(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            >
              {Object.entries(pm.labels.guardianTypes).map(([val, lbl]) => (
                <option key={val} value={val}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="minor-scope"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.scopeLabel}
            </label>
            <select
              id="minor-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            >
              {Object.entries(pm.labels.guardianScopes).map(([val, lbl]) => (
                <option key={val} value={val}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="minor-blood"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {messages.profile.bloodGroup}
            </label>
            <select
              id="minor-blood"
              value={bloodGroup}
              onChange={(e) => setBloodGroup(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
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
              htmlFor="minor-evidence"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.evidenceLabel}
            </label>
            <input
              id="minor-evidence"
              type="text"
              required
              minLength={5}
              maxLength={500}
              value={evidenceNote}
              onChange={(e) => setEvidenceNote(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="rounded-xl bg-[#0D9488] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
          >
            {creating ? messages.common.saving : m.addMinorButton}
          </button>
        </div>
      </form>
    </div>
  );
}
