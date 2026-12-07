import "server-only";
import { cookies } from "next/headers";
import {
  LOCALE_COOKIE_NAME,
  normalizeUiLocale,
  type UiLocale,
} from "./auth-messages";

export async function getServerUiLocale(): Promise<UiLocale> {
  const cookieStore = await cookies();
  return normalizeUiLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
}
