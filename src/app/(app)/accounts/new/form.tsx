"use client";

import { useActionState } from "react";
import { createAccount } from "@/app/actions";
import { Field, FormError } from "@/components/field";
import { Button } from "@/components/ui/button";

export function NewAccountForm({ idempotencyKey }: { idempotencyKey: string }) {
  const [state, action, pending] = useActionState(createAccount, {});
  return (
    <form action={action} className="max-w-md space-y-6">
      <h1 className="font-heading text-2xl font-medium">Create an account</h1>
      <input type="hidden" name="key" value={idempotencyKey} />
      <Field label="Account name" name="name" placeholder="Savings" maxLength={60} required defaultValue={state.values?.name} />
      <Field label="Simulated opening balance (₹)" name="opening" inputMode="decimal" placeholder="0" defaultValue={state.values?.opening} hint="Virtual money to start with. Leave empty for ₹0." />
      <FormError message={state.error} />
      <Button type="submit" disabled={pending} className="h-12 w-full font-semibold md:h-11">
        {pending ? "Creating account…" : "Create account"}
      </Button>
    </form>
  );
}
