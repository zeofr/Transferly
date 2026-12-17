import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { logError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { formatAccountNumber, formatINR } from "@/lib/money";
import { requireUser } from "@/lib/supabase/server";
import type { Account, HistoryRow } from "@/lib/types";

export const metadata = { title: "Transfer sent" };

export default async function ReceiptPage({ params }: PageProps<"/transfer/receipt/[reference]">) {
  const { reference } = await params;
  const { supabase } = await requireUser();
  const { data: row, error } = await supabase.from("history").select("*").eq("reference", reference).eq("entry_type", "DEBIT").maybeSingle<HistoryRow>();
  if (error) {
    logError("load receipt", error);
    throw new Error("Could not load the receipt");
  }
  if (!row) notFound();
  const account = await supabase.from("account_list").select("*").eq("id", row.account_id).maybeSingle<Account>();
  if (account.error) logError("load receipt balance", account.error);

  const lines: [string, string][] = [
    ["Reference", reference],
    ["Status", "Completed"],
    ["Date", formatDateTime(row.created_at)],
    ["From", `${row.account_name} ·· ${row.account_number.slice(-4)}`],
    ["To", formatAccountNumber(row.to_account_number ?? "")],
  ];
  if (row.description) lines.push(["Note", row.description]);
  if (account.data) lines.push(["Current balance", formatINR(account.data.balance)]);

  return (
    <div className="max-w-md">
      <CircleCheck className="size-12 text-primary" strokeWidth={1.5} aria-hidden />
      <h1 className="mt-5 font-heading text-[26px] leading-tight font-medium text-balance">{formatINR(row.amount)} sent to ·· {row.to_account_number?.slice(-4)}</h1>
      <dl className="mt-7">
        {lines.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-5 border-b py-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-right break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 space-y-3">
        <Link href="/dashboard" className={buttonVariants({ className: "h-12 w-full font-semibold md:h-11" })}>Done</Link>
        <Link href="/transactions" className={cn(buttonVariants({ variant: "outline" }), "h-12 w-full border-input bg-transparent md:h-11 dark:bg-transparent")}>View in transactions</Link>
      </div>
    </div>
  );
}
