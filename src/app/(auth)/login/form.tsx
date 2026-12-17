"use client";

import Link from "next/link";
import { useActionState } from "react";
import { login } from "@/app/actions";
import { Field, FormError } from "@/components/field";
import { Button } from "@/components/ui/button";

export function LoginForm({ expired }: { expired: boolean }) {
  const [state, action, pending] = useActionState(login, {});
  return (
    <form action={action} className="space-y-6">
      <div>
        <h1 className="font-heading text-3xl font-medium">Sign in</h1>
        {expired && !state.error && <p role="status" className="mt-2 text-[15px] text-muted-foreground">Your session ended. Sign in again to continue.</p>}
      </div>
      <Field label="Email" name="email" type="email" autoComplete="email" required defaultValue={state.values?.email} />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      <FormError message={state.error} />
      <Button type="submit" disabled={pending} className="h-12 w-full font-semibold">{pending ? "Signing in…" : "Sign in"}</Button>
      <p className="text-[15px] text-muted-foreground">New here? <Link href="/register" className="text-primary">Create a profile</Link></p>
    </form>
  );
}
