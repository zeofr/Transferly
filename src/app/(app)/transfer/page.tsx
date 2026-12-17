import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { logError } from "@/lib/errors";
import { requireUser } from "@/lib/supabase/server";
import type { Account } from "@/lib/types";
import { TransferFlow } from "./flow";

export const metadata = { title: "Send money" };

export default async function TransferPage() {
  const { supabase, userId } = await requireUser();
  const { data, error } = await supabase.from("account_list").select("*").order("created_at").overrideTypes<Account[], { merge: false }>();
  if (error) {
    logError("load transfer accounts", error);
    throw new Error("Could not load accounts");
  }
  if (data.length === 0) {
    return (
      <div className="max-w-md space-y-5 py-10">
        <h1 className="font-heading text-2xl font-medium">You need an account first</h1>
        <p className="text-muted-foreground">Create an account to send money from.</p>
        <Link href="/accounts/new" className={buttonVariants({ className: "h-12 px-6 md:h-11" })}>Create an account</Link>
      </div>
    );
  }
  return <TransferFlow userId={userId} accounts={data} />;
}
