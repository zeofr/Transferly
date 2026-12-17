import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { NewAccountForm } from "./form";

export const metadata = { title: "New account" };

export default async function NewAccountPage({ searchParams }: PageProps<"/accounts/new">) {
  // The idempotency key lives in the URL, so a reload after a lost response reuses it.
  const { key } = await searchParams;
  const parsed = z.uuid().safeParse(key);
  if (!parsed.success) redirect(`/accounts/new?key=${randomUUID()}`);
  return <NewAccountForm idempotencyKey={parsed.data} />;
}
