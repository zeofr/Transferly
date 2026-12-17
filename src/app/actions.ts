"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import { toErrorCode, errorMessage, logError, type ErrorCode } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { accountSchema, loginSchema, registerSchema, transferSchema } from "@/lib/validations";

export type FormState = { error?: string; notice?: string; values?: Record<string, string> };

/** The client, or null when there is no valid session. */
async function signedInClient() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims ? supabase : null;
}

export async function login(_prev: FormState, form: FormData): Promise<FormState> {
  const values = { email: String(form.get("email") ?? "") };
  const parsed = loginSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message, values };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    const messages: Record<string, string> = {
      invalid_credentials: "That email and password don't match.",
      email_not_confirmed: "Confirm your email address first, using the link we sent you.",
      over_request_rate_limit: "Too many attempts. Wait a minute and try again.",
    };
    if (!messages[error.code ?? ""]) logError("sign in", error);
    return { error: messages[error.code ?? ""] ?? "We couldn't sign you in. Try again in a moment.", values };
  }
  redirect("/dashboard");
}

export async function register(_prev: FormState, form: FormData): Promise<FormState> {
  const values = { fullName: String(form.get("fullName") ?? ""), email: String(form.get("email") ?? "") };
  const parsed = registerSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message, values };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${(await headers()).get("origin") ?? ""}/auth/callback`,
    },
  });
  if (error) {
    const messages: Record<string, string> = {
      user_already_exists: "That email already has an account. Sign in instead.",
      weak_password: "That password is too easy to guess. Try a longer one.",
      over_request_rate_limit: "Too many attempts. Wait a minute and try again.",
      over_email_send_rate_limit: "Too many sign-ups right now. Try again later.",
    };
    if (!messages[error.code ?? ""]) logError("sign up", error);
    return { error: messages[error.code ?? ""] ?? "We couldn't create your account. Try again in a moment.", values };
  }
  if (!data.session) return { notice: "Check your inbox for a link to confirm your email address." };
  redirect("/dashboard");
}

export async function logout() {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  if (error) logError("sign out", error);
  redirect("/login");
}

export async function createAccount(_prev: FormState, form: FormData): Promise<FormState> {
  const values = { name: String(form.get("name") ?? ""), opening: String(form.get("opening") ?? "") };
  const parsed = accountSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message, values };

  const supabase = await signedInClient();
  if (!supabase) return { error: errorMessage("UNAUTHENTICATED"), values };
  const { data, error } = await supabase.rpc("create_account", {
    p_name: parsed.data.name,
    p_opening: parsed.data.opening,
    p_key: parsed.data.key,
  });
  if (error) {
    const code = toErrorCode(error);
    if (code === "UNKNOWN") {
      logError("create_account", error);
      return { error: "We couldn't confirm that the account was created. Trying again is safe: you won't get two.", values };
    }
    return { error: errorMessage(code), values };
  }
  revalidatePath("/", "layout");
  // Replace, so Back doesn't return to a form whose idempotency key is already used.
  redirect(`/accounts/${z.uuid().parse(data)}`, RedirectType.replace);
}

export async function previewRecipient(accountNumber: string): Promise<{ name: string } | { code: ErrorCode }> {
  const supabase = await signedInClient();
  if (!supabase) return { code: "UNAUTHENTICATED" };
  const { data, error } = await supabase.rpc("preview_recipient", { p_account_number: accountNumber });
  if (error) {
    const code = toErrorCode(error);
    if (code === "UNKNOWN") logError("preview_recipient", error);
    return { code };
  }
  if (data === null) return { code: "RECIPIENT_NOT_FOUND" };
  return { name: z.string().parse(data) };
}

/** Gives up on a transfer that never got an answer. Returns its reference if it had in fact gone through. */
export async function abandonTransfer(key: string): Promise<{ reference: string | null } | { code: ErrorCode }> {
  if (!z.uuid().safeParse(key).success) return { code: "INVALID_REQUEST" };
  const supabase = await signedInClient();
  if (!supabase) return { code: "UNAUTHENTICATED" };
  const { data, error } = await supabase.rpc("abandon_transfer", { p_key: key });
  if (error) {
    logError("abandon_transfer", error);
    return { code: toErrorCode(error) };
  }
  return { reference: z.string().nullable().parse(data) };
}

export async function sendMoney(input: {
  sourceId: string;
  recipient: string;
  amount: string;
  note: string;
  key: string;
}): Promise<{ reference: string } | { code: ErrorCode }> {
  const parsed = transferSchema.extend({ key: z.uuid() }).safeParse(input);
  if (!parsed.success) return { code: "INVALID_REQUEST" };

  const supabase = await signedInClient();
  if (!supabase) return { code: "UNAUTHENTICATED" };
  const { data, error } = await supabase.rpc("transfer_funds", {
    p_source_id: parsed.data.sourceId,
    p_recipient_number: parsed.data.recipient,
    p_amount: parsed.data.amount,
    p_description: parsed.data.note || null,
    p_key: parsed.data.key,
  });
  if (error) {
    const code = toErrorCode(error);
    if (code === "UNKNOWN") logError("transfer_funds", error);
    return { code };
  }
  revalidatePath("/", "layout");
  return { reference: z.object({ reference: z.string() }).parse(data).reference };
}
