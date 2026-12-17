"use client";

import Link from "next/link";
import { useActionState } from "react";
import { register } from "@/app/actions";
import { Field, FormError } from "@/components/field";
import { Button } from "@/components/ui/button";

export function RegisterForm() {
  const [state, action, pending] = useActionState(register, {});
  if (state.notice) return <p role="status" className="text-lg">{state.notice}</p>;
  return (
    <form action={action} className="space-y-6">
      <h1 className="font-heading text-3xl font-medium">Create your profile</h1>
      <Field label="Full name" name="fullName" autoComplete="name" maxLength={100} required defaultValue={state.values?.fullName} />
      <Field label="Email" name="email" type="email" autoComplete="email" required defaultValue={state.values?.email} />
      <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={8} required hint="At least 8 characters." />
      <Field label="Confirm password" name="confirmPassword" type="password" autoComplete="new-password" required />
      <FormError message={state.error} />
      <Button type="submit" disabled={pending} className="h-12 w-full font-semibold">{pending ? "Creating profile…" : "Create profile"}</Button>
      <p className="text-[15px] text-muted-foreground">Already registered? <Link href="/login" className="text-primary">Sign in</Link></p>
    </form>
  );
}
