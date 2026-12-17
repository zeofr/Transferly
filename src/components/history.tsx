import Link from "next/link";
import { logError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { formatSigned } from "@/lib/money";
import type { createClient } from "@/lib/supabase/server";
import type { HistoryRow } from "@/lib/types";
import { cn } from "@/lib/utils";

function describe(row: HistoryRow) {
  if (!row.reference) return { title: "Opening balance", type: "Simulated opening deposit" };
  if (row.entry_type === "DEBIT") return { title: `To ${row.to_account_number}`, type: "Sent" };
  return { title: `From ${row.from_account_number}`, type: "Received" };
}

export function History({ rows, empty }: { rows: HistoryRow[]; empty: string }) {
  if (rows.length === 0) return <p className="border-t py-8 text-muted-foreground">{empty}</p>;
  return (
    <ul>
      {rows.map((row) => {
        const { title, type } = describe(row);
        return (
          <li key={row.id} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t py-4 lg:grid-cols-[1fr_190px_170px]">
            <div className="min-w-0">
              <p>{title}</p>
              <p className="text-[13px] break-words text-muted-foreground">
                {type} · {row.account_name}
                {row.description ? ` · ${row.description}` : ""}
              </p>
              <p className="text-[13px] text-muted-foreground lg:hidden">{formatDateTime(row.created_at)}</p>
              {row.reference && <p className="text-[13px] break-all text-muted-foreground lg:hidden">{row.reference} · Completed</p>}
            </div>
            <div className="hidden text-[13px] text-muted-foreground lg:block">
              <p>{formatDateTime(row.created_at)}</p>
              {row.reference && <p className="break-all">{row.reference}<br />Completed</p>}
            </div>
            <p className={cn("text-right whitespace-nowrap", row.entry_type === "CREDIT" && "text-credit")}>
              {formatSigned(row.entry_type, row.amount)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

const PAGE_SIZE = 25;

/** One page of history, newest first. `before` is the seq of the last row already shown. */
export async function PaginatedHistory({
  supabase, path, before, accountId, empty,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  path: string;
  before?: string;
  accountId?: string;
  empty: string;
}) {
  let query = supabase.from("history").select("*").order("seq", { ascending: false }).limit(PAGE_SIZE + 1);
  if (accountId) query = query.eq("account_id", accountId);
  if (before && /^\d{1,18}$/.test(before)) query = query.lt("seq", before);
  const { data, error } = await query.overrideTypes<HistoryRow[], { merge: false }>();
  if (error) {
    logError("load history", error);
    throw new Error("Could not load history");
  }
  const rows = data.slice(0, PAGE_SIZE);
  return (
    <>
      <History rows={rows} empty={empty} />
      <div className="flex gap-6 pt-4 text-[15px]">
        {before && <Link className="py-2 text-primary" href={path}>Back to newest</Link>}
        {data.length > PAGE_SIZE && <Link className="py-2 text-primary" href={`${path}?before=${rows[rows.length - 1].seq}`}>Older transactions</Link>}
      </div>
    </>
  );
}
