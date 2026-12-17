import { PaginatedHistory } from "@/components/history";
import { requireUser } from "@/lib/supabase/server";

export const metadata = { title: "Transactions" };

export default async function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  const { supabase } = await requireUser();
  const { before } = await searchParams;
  return (
    <>
      <h1 className="pb-6 font-heading text-2xl font-medium">Transactions</h1>
      <PaginatedHistory supabase={supabase} path="/transactions" before={typeof before === "string" ? before : undefined} empty="No transactions yet. Opening balances and transfers will show up here." />
    </>
  );
}
