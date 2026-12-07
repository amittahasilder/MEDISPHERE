import "server-only";
import crypto from "node:crypto";
import type {
  EmailDeliveryAdapter,
  EmailDeliveryResult,
  EmailMessage,
} from "./types";

export interface CapturedTestEmail {
  readonly id: string;
  readonly kind: EmailMessage["kind"];
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly testMeta?: Readonly<Record<string, string>>;
  readonly capturedAt: string;
}

const MAX_LOCAL_MAILBOX_ITEMS = 200;

interface GlobalMailboxContainer {
  __medisphereTestMailbox?: CapturedTestEmail[];
}

const globalMailbox = globalThis as unknown as GlobalMailboxContainer;

function getStore(): CapturedTestEmail[] {
  if (!globalMailbox.__medisphereTestMailbox) {
    globalMailbox.__medisphereTestMailbox = [];
  }
  return globalMailbox.__medisphereTestMailbox;
}

/**
 * Isolated local/test-only email transport.
 * Never logs verification links, reset tokens, or OTP codes to stdout/Pino,
 * and never exposes captured messages through any public HTTP endpoint.
 */
export class LocalTestMailboxAdapter implements EmailDeliveryAdapter {
  public readonly mode = "local_test" as const;

  public async send(message: EmailMessage): Promise<EmailDeliveryResult> {
    const id = `local-test-${crypto.randomUUID()}`;
    const store = getStore();
    store.push({
      id,
      kind: message.kind,
      to: message.to.toLowerCase(),
      subject: message.subject,
      text: message.text,
      html: message.html,
      ...(message.testMeta !== undefined ? { testMeta: message.testMeta } : {}),
      capturedAt: new Date().toISOString(),
    });
    if (store.length > MAX_LOCAL_MAILBOX_ITEMS) {
      store.splice(0, store.length - MAX_LOCAL_MAILBOX_ITEMS);
    }
    return {
      delivered: true,
      mode: this.mode,
      messageId: id,
    };
  }
}

/**
 * In-process test inspector strictly restricted to `NODE_ENV === "test"`.
 */
export function getTestMailboxMessages(
  filterToEmail?: string,
): readonly CapturedTestEmail[] {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Test mailbox inspection is strictly prohibited outside NODE_ENV=test");
  }
  const items = getStore();
  if (!filterToEmail) return [...items];
  const normalized = filterToEmail.trim().toLowerCase();
  return items.filter((item) => item.to === normalized);
}

export function clearTestMailbox(): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Test mailbox reset is strictly prohibited outside NODE_ENV=test");
  }
  getStore().length = 0;
}
