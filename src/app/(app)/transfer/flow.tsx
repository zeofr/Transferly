"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Clock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { abandonTransfer, previewRecipient, sendMoney } from "@/app/actions";
import { Field, FormError } from "@/components/field";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/lib/errors";
import { formatAccountNumber, formatINR, fromPaise, parseAmount, toPaise } from "@/lib/money";
import type { Account } from "@/lib/types";
import { transferSchema } from "@/lib/validations";

type Draft = z.output<typeof transferSchema> & { key: string; recipientName: string };
type Props = { userId: string; accounts: Account[] };

const primary = "h-12 w-full font-semibold md:h-11";
const secondary = "h-12 w-full border-input bg-transparent dark:bg-transparent md:h-11";

// A transfer that was sent but never got an answer. It survives reloads and navigation,
// so the way forward is a retry with the same idempotency key or an explicit dismissal.
const storageKey = (userId: string) => `transferly:unconfirmed:${userId}`;
function readUnconfirmed(userId: string): Draft | null {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey(userId)) ?? "null");
    return stored as Draft | null;
  } catch {
    return null;
  }
}

const noSubscribe = () => () => {};

export function TransferFlow(props: Props) {
  // sessionStorage only exists in the browser.
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return hydrated ? <Flow {...props} /> : null;
}

function Flow({ userId, accounts }: Props) {
  const router = useRouter();
  const [unconfirmed, setUnconfirmed] = useState(() => readUnconfirmed(userId));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();

  const form = useForm<z.input<typeof transferSchema>, unknown, z.output<typeof transferSchema>>({
    resolver: zodResolver(transferSchema),
    defaultValues: { sourceId: accounts[0].id, recipient: "", amount: "", note: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const [sourceId, amountInput] = useWatch({ control: form.control, name: ["sourceId", "amount"] });

  const source = accounts.find((a) => a.id === sourceId) ?? accounts[0];
  const typed = parseAmount(amountInput);
  // A hint only. The database re-checks the balance under a row lock.
  const shortBy = typed && toPaise(typed) > toPaise(source.balance) ? fromPaise(toPaise(typed) - toPaise(source.balance)) : null;

  const review = form.handleSubmit(async (values) => {
    setError(undefined);
    if (values.recipient === accounts.find((a) => a.id === values.sourceId)?.account_number) {
      return form.setError("recipient", { message: errorMessage("SAME_ACCOUNT") });
    }
    try {
      const result = await previewRecipient(values.recipient);
      if ("code" in result) {
        if (result.code === "UNAUTHENTICATED") return setError(errorMessage(result.code));
        return form.setError("recipient", { message: errorMessage(result.code) });
      }
      // New review, new payment intent, new key.
      setDraft({ ...values, key: crypto.randomUUID(), recipientName: result.name });
      setReviewing(true);
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    }
  });

  function forget() {
    sessionStorage.removeItem(storageKey(userId));
    setUnconfirmed(null);
    setReviewing(false);
  }

  async function startOver(pending: Draft) {
    setSending(true);
    setError(undefined);
    try {
      // Cancels the key on the server first, so the old request can't complete behind a new one.
      const result = await abandonTransfer(pending.key);
      if ("code" in result) {
        setError(errorMessage(result.code));
      } else if (result.reference) {
        sessionStorage.removeItem(storageKey(userId));
        router.replace(`/transfer/receipt/${result.reference}`);
        return;
      } else {
        forget();
      }
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    }
    setSending(false);
  }

  const sessionEnded = error === errorMessage("UNAUTHENTICATED");
  const problem = (
    <>
      <FormError message={error} />
      {sessionEnded && <Link href="/login?expired=1" className="inline-flex min-h-11 items-center text-[15px] text-primary">Sign in</Link>}
    </>
  );

  async function send(pending: Draft) {
    const isRetry = unconfirmed !== null;
    setSending(true);
    setError(undefined);
    // Stored before the request leaves, in case the page dies before the answer arrives.
    sessionStorage.setItem(storageKey(userId), JSON.stringify(pending));
    try {
      const { key, sourceId, recipient, amount, note } = pending;
      const result = await sendMoney({ key, sourceId, recipient, amount, note });
      if ("reference" in result) {
        sessionStorage.removeItem(storageKey(userId));
        router.replace(`/transfer/receipt/${result.reference}`);
        return;
      }
      if (result.code === "UNKNOWN" || (result.code === "UNAUTHENTICATED" && isRetry)) {
        setUnconfirmed(pending);
        if (result.code === "UNAUTHENTICATED") setError(errorMessage(result.code));
      } else {
        // A definite refusal: the database rolled everything back.
        forget();
        setError(errorMessage(result.code));
        // A refresh without a session would jump to the login page and hide the message.
        if (result.code !== "UNAUTHENTICATED") router.refresh();
      }
    } catch {
      setUnconfirmed(pending);
    }
    setSending(false);
  }

  if (unconfirmed) {
    return (
      <div className="max-w-md">
        <Clock className="size-12 text-primary" strokeWidth={1.5} aria-hidden />
        <div role="status">
          <h1 className="mt-5 font-heading text-[26px] leading-tight font-medium text-balance">{sending ? "Sending your transfer…" : "We couldn't confirm this transfer"}</h1>
          {!sending && <p className="mt-2.5 text-muted-foreground">We didn&apos;t hear back, so it may or may not have gone through. Trying again is safe: the money can&apos;t move twice.</p>}
        </div>
        <dl className="mt-7">
          <Line label="Amount">{formatINR(unconfirmed.amount)}</Line>
          <Line label="To">{formatAccountNumber(unconfirmed.recipient)}</Line>
        </dl>
        <div className="mt-6 space-y-3">
          {problem}
          <Button className={primary} disabled={sending} onClick={() => send(unconfirmed)}>Try again</Button>
          <Link href="/transactions" className={cn(buttonVariants({ variant: "outline" }), secondary)}>Check transactions</Link>
          <Button variant="ghost" className="h-12 w-full text-muted-foreground md:h-11" disabled={sending} onClick={() => startOver(unconfirmed)}>I&apos;ve checked, start a new transfer</Button>
        </div>
      </div>
    );
  }

  if (reviewing && draft) {
    const from = accounts.find((a) => a.id === draft.sourceId) ?? source;
    const after = toPaise(from.balance) - toPaise(draft.amount);
    return (
      <div className="max-w-md">
        <h1 className="font-heading text-2xl font-medium">Review transfer</h1>
        <p className="mt-8 text-[13px] text-muted-foreground">You&apos;re sending</p>
        <p className="mt-1 font-heading text-[40px] leading-tight font-medium tracking-tight break-words">{formatINR(draft.amount)}</p>
        <dl className="mt-6">
          <Line label="To">{draft.recipientName}<br />{formatAccountNumber(draft.recipient)}</Line>
          <Line label="From">{from.account_name} ·· {from.account_number.slice(-4)}</Line>
          {after >= BigInt(0) && <Line label="Balance after">{formatINR(fromPaise(after))}</Line>}
          {draft.note && <Line label="Note">{draft.note}</Line>}
        </dl>
        <p className="mt-5 text-[13px] text-muted-foreground">This is simulated money. Transfers can&apos;t be reversed.</p>
        <div className="mt-6 space-y-3">
          <Button className={primary} disabled={sending} onClick={() => send(draft)}>{sending ? "Sending…" : `Send ${formatINR(draft.amount)}`}</Button>
          <Button variant="outline" className={secondary} disabled={sending} onClick={() => setReviewing(false)}><ArrowLeft aria-hidden />Edit details</Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={review} noValidate className="max-w-md space-y-6">
      <h1 className="font-heading text-2xl font-medium">Send money</h1>
      <SelectField label="From" {...form.register("sourceId")}>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>{a.account_name} ·· {a.account_number.slice(-4)} · {formatINR(a.balance)}</option>
        ))}
      </SelectField>
      <div className="space-y-3">
        <Field label="To account number" inputMode="numeric" autoComplete="off" placeholder="1234 5678 9012" error={errors.recipient?.message} {...form.register("recipient")} />
        {accounts.length > 1 && (
          <SelectField label="Or pick one of your accounts" value="" onChange={(e) => form.setValue("recipient", e.target.value, { shouldValidate: true })}>
            <option value="">Choose…</option>
            {accounts.filter((a) => a.id !== sourceId).map((a) => (
              <option key={a.id} value={a.account_number}>{a.account_name} ·· {a.account_number.slice(-4)}</option>
            ))}
          </SelectField>
        )}
      </div>
      <Field label="Amount (₹)" inputMode="decimal" autoComplete="off" placeholder="0.00" error={shortBy ? `${source.account_name} has ${formatINR(source.balance)}. Lower the amount by ${formatINR(shortBy)} or send from another account.` : errors.amount?.message} {...form.register("amount")} />
      <Field label="Note (optional, visible to the recipient)" maxLength={140} error={errors.note?.message} {...form.register("note")} />
      {problem}
      <Button type="submit" className={primary} disabled={isSubmitting || !!shortBy}>{isSubmitting ? "Checking recipient…" : "Review transfer"}</Button>
    </form>
  );
}

function SelectField({ label, ...props }: React.ComponentProps<"select"> & { label: string }) {
  return (
    <label className="block space-y-2">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <select {...props} className="h-12 w-full rounded-md border border-input bg-background px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50" />
    </label>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-5 border-b py-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right break-words">{children}</dd>
    </div>
  );
}
