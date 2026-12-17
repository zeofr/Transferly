import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CopyButton } from "@/components/copy-button";
import { PaginatedHistory } from "@/components/history";
import { buttonVariants } from "@/components/ui/button";
import { logError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { formatAccountNumber, formatINR } from "@/lib/money";
import { requireUser } from "@/lib/supabase/server";
import type { Account } from "@/lib/types";

export const metadata = { title: "Account" };

export default async function AccountPage({ params, searchParams }: PageProps<"/accounts/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("account_list").select("*").eq("id", id).maybeSingle<Account>();
  if (error) {
    logError("load account", error);
    throw new Error("Could not load the account");
  }
  if (!data) notFound();
  const { before } = await searchParams;

  return (
    <>
      <h1 className="text-[13px] text-muted-foreground">{data.account_name} · {data.holder_name}</h1>
      <p className="mt-2 font-heading text-4xl font-medium tracking-tight break-words lg:text-5xl">{formatINR(data.balance)}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 text-[15px]">
        <span>{formatAccountNumber(data.account_number)}</span>
        <CopyButton value={data.account_number} />
      </div>
      <p className="text-[13px] text-muted-foreground"><span className="capitalize">{data.status}</span> · INR · Opened {formatDateTime(data.created_at)}</p>
      <Link href="/transfer" className={buttonVariants({ className: "mt-6 h-12 w-full px-6 font-semibold md:h-11 md:w-auto" })}>Send money</Link>
      <h2 className="mt-12 pb-2 text-[13px] text-muted-foreground">History</h2>
      <PaginatedHistory supabase={supabase} path={`/accounts/${id}`} accountId={id} before={typeof before === "string" ? before : undefined} empty="No transactions on this account yet." />
    </>
  );
}
