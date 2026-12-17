import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { buttonVariants } from "@/components/ui/button";
import { logError } from "@/lib/errors";
import { formatAccountNumber, formatINR } from "@/lib/money";
import { requireUser } from "@/lib/supabase/server";
import type { Account } from "@/lib/types";

export const metadata = { title: "Accounts" };

export default async function AccountsPage() {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("account_list").select("*").order("created_at").overrideTypes<Account[], { merge: false }>();
  if (error) {
    logError("load accounts", error);
    throw new Error("Could not load accounts");
  }
  return (
    <>
      <div className="flex items-center justify-between gap-4 pb-6">
        <h1 className="font-heading text-2xl font-medium">Accounts</h1>
        <Link href="/accounts/new" className={buttonVariants({ className: "h-11 px-5 font-semibold" })}>New account</Link>
      </div>
      {data.length === 0 && <p className="border-t py-8 text-muted-foreground">You don&apos;t have any accounts yet. Create one to get an account number.</p>}
      <ul>
        {data.map((a) => (
          <li key={a.id} className="border-t py-4">
            <Link href={`/accounts/${a.id}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-md py-1 hover:text-primary">
              <span>{a.account_name}<span className="ml-2 text-[13px] text-muted-foreground">{a.holder_name}{a.status !== "active" ? ` · ${a.status}` : ""}</span></span>
              <span className="font-heading text-xl">{formatINR(a.balance)}</span>
            </Link>
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-muted-foreground">{formatAccountNumber(a.account_number)}</span>
              <CopyButton value={a.account_number} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
