"use client";

import Link from "next/link";
import {
  PhoneCall,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  Pencil,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  createEmergencyContactApi,
  deleteEmergencyContactApi,
  fetchEmergencyContacts,
  fetchMyPatientProfile,
  isAbortError,
  setPrimaryEmergencyContactApi,
  updateEmergencyContactApi,
  type EmergencyContactDto,
} from "@/lib/api/patient-client";
import {
  ConfirmDialog,
  EmptyStateCard,
  ErrorBanner,
  PageSkeleton,
  usePatientShell,
} from "./patient-shell";

export function EmergencyContactsPanel() {
  const { messages, pushToast, formatApiError } = usePatientShell();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [contacts, setContacts] = useState<readonly EmergencyContactDto[]>([]);
  const [maxContacts, setMaxContacts] = useState(5);

  // Add / Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [contactName, setContactName] = useState("");
  const [relationship, setRelationship] = useState("");
  const [phone, setPhone] = useState("");
  const [alternatePhone, setAlternatePhone] = useState("");
  const [notes, setNotes] = useState("");
  const [isPrimary, setIsPrimary] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Delete dialog
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const resetForm = () => {
    setEditingId(null);
    setContactName("");
    setRelationship("");
    setPhone("");
    setAlternatePhone("");
    setNotes("");
    setIsPrimary(false);
    setShowForm(false);
  };

  const load = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const me = await fetchMyPatientProfile(signal);
        if (!me) {
          setPatientId(null);
          setError(null);
          return;
        }
        const id = me.profile.id;
        setPatientId(id);
        const res = await fetchEmergencyContacts(id, signal);
        setContacts(res.contacts);
        setMaxContacts(res.maxContacts);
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
        void load(controller.signal, false);
      }
    });
    return () => controller.abort();
  }, [load]);

  const startEdit = (c: EmergencyContactDto) => {
    setEditingId(c.id);
    setContactName(c.contactName);
    setRelationship(c.relationship);
    setPhone(c.phone);
    setAlternatePhone(c.alternatePhone ?? "");
    setNotes(c.notes ?? "");
    setIsPrimary(c.isPrimary);
    setShowForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!patientId || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      if (editingId) {
        await updateEmergencyContactApi(patientId, editingId, {
          contactName: contactName.trim(),
          relationship: relationship.trim(),
          phone: phone.trim(),
          alternatePhone: alternatePhone.trim() || null,
          notes: notes.trim() || null,
          isPrimary,
        });
        pushToast("success", messages.emergencyContacts.updatedToast);
      } else {
        await createEmergencyContactApi(patientId, {
          contactName: contactName.trim(),
          relationship: relationship.trim(),
          phone: phone.trim(),
          ...(alternatePhone.trim()
            ? { alternatePhone: alternatePhone.trim() }
            : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          isPrimary,
        });
        pushToast("success", messages.emergencyContacts.addedToast);
      }
      resetForm();
      const refreshed = await fetchEmergencyContacts(patientId);
      setContacts(refreshed.contacts);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetPrimary = async (contactId: string) => {
    if (!patientId) return;
    setError(null);
    try {
      await setPrimaryEmergencyContactApi(patientId, contactId);
      const refreshed = await fetchEmergencyContacts(patientId);
      setContacts(refreshed.contacts);
      pushToast("success", messages.emergencyContacts.primaryToast);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    }
  };

  const handleConfirmedDelete = async () => {
    if (!patientId || !deleteTargetId || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteEmergencyContactApi(patientId, deleteTargetId);
      setDeleteTargetId(null);
      const refreshed = await fetchEmergencyContacts(patientId);
      setContacts(refreshed.contacts);
      pushToast("success", messages.emergencyContacts.removedToast);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <PageSkeleton />;

  const m = messages.emergencyContacts;

  if (!patientId) {
    return (
      <EmptyStateCard
        title={messages.common.noProfileTitle}
        body={messages.common.noProfileBody}
        action={
          <Link
            href="/patient/profile"
            className="rounded-xl bg-[#0D9488] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E]"
          >
            {messages.common.createProfileCta}
          </Link>
        }
      />
    );
  }

  const limitReached = contacts.length >= maxContacts;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ms-ink)]">
            {m.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--ms-muted)]">{m.subtitle}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-xl border border-[var(--ms-border)] bg-[var(--ms-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ms-ink)]">
            {m.limitLabel}: {contacts.length} / {maxContacts}
          </span>
          {!showForm && !limitReached && (
            <button
              type="button"
              onClick={() => {
                resetForm();
                setShowForm(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0F766E]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{m.addContact}</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] p-4 text-xs text-[var(--ms-muted)]">
        <ShieldCheck
          className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]"
          aria-hidden="true"
        />
        <div className="space-y-0.5">
          <p>{m.safetyFloorNotice}</p>
          <p>{m.noMedicalAccessNotice}</p>
        </div>
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void load()}
          retryLabel={messages.common.retry}
        />
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6"
        >
          <h2 className="text-base font-semibold text-[var(--ms-ink)]">
            {editingId ? m.editContact : m.addContact}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="ec-name"
                className="block text-sm font-medium text-[var(--ms-ink)]"
              >
                {m.contactName}
              </label>
              <input
                id="ec-name"
                type="text"
                required
                minLength={2}
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="ec-relationship"
                className="block text-sm font-medium text-[var(--ms-ink)]"
              >
                {m.relationship}
              </label>
              <input
                id="ec-relationship"
                type="text"
                required
                minLength={2}
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="ec-phone"
                className="block text-sm font-medium text-[var(--ms-ink)]"
              >
                {m.phone}
              </label>
              <input
                id="ec-phone"
                type="tel"
                required
                minLength={6}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+8801XXXXXXXXX"
                className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="ec-alt-phone"
                className="block text-sm font-medium text-[var(--ms-ink)]"
              >
                {m.alternatePhone}
              </label>
              <input
                id="ec-alt-phone"
                type="tel"
                value={alternatePhone}
                onChange={(e) => setAlternatePhone(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="ec-notes"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.notes}
            </label>
            <input
              id="ec-notes"
              type="text"
              maxLength={200}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-[var(--ms-ink)]">
            <input
              type="checkbox"
              checked={isPrimary}
              onChange={(e) => setIsPrimary(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--ms-border)] accent-[#0D9488]"
            />
            <span>{m.setPrimary}</span>
          </label>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={resetForm}
              className="rounded-xl border border-[var(--ms-border)] px-4 py-2 text-sm font-medium text-[var(--ms-ink)]"
            >
              {messages.common.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-[#0D9488] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
            >
              {submitting ? messages.common.saving : messages.common.save}
            </button>
          </div>
        </form>
      )}

      {limitReached && !showForm && (
        <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
          {m.limitReached}
        </p>
      )}

      {contacts.length === 0 ? (
        <EmptyStateCard title={m.emptyTitle} body={m.emptyBody} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {contacts.map((contact) => (
            <article
              key={contact.id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-semibold text-[var(--ms-ink)]">
                      {contact.contactName}
                    </h2>
                    <p className="text-xs text-[var(--ms-muted)]">
                      {contact.relationship}
                    </p>
                  </div>
                  {contact.isPrimary && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-teal-600/15 px-2.5 py-0.5 text-xs font-semibold text-teal-700 dark:text-teal-300">
                      <Star className="h-3 w-3" aria-hidden="true" />
                      <span>{m.primaryBadge}</span>
                    </span>
                  )}
                </div>

                <div className="mt-3 space-y-1 text-sm">
                  <p className="font-medium text-[var(--ms-ink)]">
                    {contact.phone}
                  </p>
                  {contact.alternatePhone && (
                    <p className="text-xs text-[var(--ms-muted)]">
                      {contact.alternatePhone}
                    </p>
                  )}
                  {contact.notes && (
                    <p className="text-xs text-[var(--ms-muted)]">
                      {contact.notes}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--ms-border)] pt-3">
                <a
                  href={`tel:${contact.phone}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F766E]"
                >
                  <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{m.callNow}</span>
                </a>
                {!contact.isPrimary && (
                  <button
                    type="button"
                    onClick={() => void handleSetPrimary(contact.id)}
                    className="rounded-lg border border-[var(--ms-border)] px-3 py-1.5 text-xs font-medium text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
                  >
                    {m.setPrimary}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => startEdit(contact)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--ms-border)] px-3 py-1.5 text-xs font-medium text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{messages.common.edit}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTargetId(contact.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{messages.common.delete}</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        title={m.deleteConfirmTitle}
        body={m.deleteConfirmBody}
        confirmLabel={messages.common.delete}
        cancelLabel={messages.common.cancel}
        tone="danger"
        busy={deleting}
        onConfirm={() => void handleConfirmedDelete()}
        onCancel={() => setDeleteTargetId(null)}
      />
    </div>
  );
}
