import Link from "next/link";
import { History } from "@/components/history";
import { buttonVariants } from "@/components/ui/button";
import { logError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { formatAccountNumber, formatINR, toPaise } from "@/lib/money";
import { requireUser } from "@/lib/supabase/server";
import type { Account, HistoryRow } from "@/lib/types";

export const metadata = { title: "Overview" };

const COLORS = ["#d7b36a", "#8e9c91", "#58635e"];

export default async function DashboardPage() {
  const { supabase } = await requireUser();
  const [accounts, total, recent] = await Promise.all([
    supabase.from("account_list").select("*").order("created_at").overrideTypes<Account[], { merge: false }>(),
    supabase.from("account_total").select("total").single<{ total: string }>(),
    supabase.from("history").select("*").order("seq", { ascending: false }).limit(5).overrideTypes<HistoryRow[], { merge: false }>(),
  ]);
  const failed = accounts.error ?? total.error ?? recent.error;
  if (failed) logError("load dashboard", failed);
  if (accounts.error || total.error || recent.error) throw new Error("Could not load the dashboard");

  if (accounts.data.length === 0) {
    return (
      <div className="max-w-md space-y-5 py-10">
        <h1 className="font-heading text-3xl font-medium">Open your first account</h1>
        <p className="text-muted-foreground">Give it a name and any simulated opening balance. You&apos;ll get a 12-digit account number you can send money from and to.</p>
        <Link href="/accounts/new" className={buttonVariants({ className: "h-12 px-6 md:h-11" })}>Create an account</Link>
      </div>
    );
  }

  return (
    <>
      <div className="md:flex md:items-end md:justify-between md:gap-6">
        <div>
          <h1 className="text-[13px] text-muted-foreground">Total simulated balance</h1>
          <p className="mt-2 font-heading text-4xl font-medium tracking-tight break-words lg:text-6xl">{formatINR(total.data.total)}</p>
        </div>
        <Link href="/transfer" className={buttonVariants({ className: "mt-6 h-12 w-full px-6 font-semibold md:mt-0 md:h-11 md:w-auto" })}>Send money</Link>
      </div>

      {/* Bar widths are presentation only, so converting to a float is fine here. */}
      {toPaise(total.data.total) > BigInt(0) && (
        <div aria-hidden className="mt-8 flex h-1.5 gap-0.5">
          {accounts.data.filter((a) => toPaise(a.balance) > BigInt(0)).map((a) => (
            <span key={a.id} style={{ flex: `${Number(a.balance)} 1 2px`, background: COLORS[accounts.data.indexOf(a) % 3] }} />
          ))}
        </div>
      )}
      <ul className="mt-2">
        {accounts.data.map((a, i) => (
          <li key={a.id} className="border-b">
            <Link href={`/accounts/${a.id}`} className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md py-2.5 transition-colors hover:bg-secondary/50">
              <span className="min-w-0">
                <span className="flex items-center gap-2.5">
                  <span aria-hidden className="size-2 shrink-0" style={{ background: COLORS[i % 3] }} />
                  <span className="truncate">{a.account_name}</span>
                </span>
                <span className="block pl-[18px] text-xs text-muted-foreground">{formatAccountNumber(a.account_number)} · {a.holder_name}</span>
                <span className="block pl-[18px] text-xs text-muted-foreground">Opened {formatDateTime(a.created_at)}</span>
              </span>
              <span className="whitespace-nowrap">{formatINR(a.balance)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/accounts/new" className="inline-flex min-h-11 items-center text-[15px] text-primary">Create another account</Link>

      <div className="mt-12 flex items-baseline justify-between pb-2">
        <h2 className="text-[13px] text-muted-foreground">Recent activity</h2>
        <Link href="/transactions" className="py-2 text-[13px] text-primary">View all</Link>
      </div>
      <History rows={recent.data} empty="No transactions yet. Your first transfer will show up here." />
    </>
  );
}
