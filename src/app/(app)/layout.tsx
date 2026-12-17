import { LogOut } from "lucide-react";
import Link from "next/link";
import { logout } from "@/app/actions";
import { Nav } from "@/components/nav";
import { requireUser } from "@/lib/supabase/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[224px_1fr]">
      <aside className="flex items-center justify-between px-[22px] pt-4 md:sticky md:top-0 md:h-dvh md:flex-col md:items-stretch md:justify-start md:border-r md:px-5 md:py-7">
        <Link href="/dashboard" className="font-heading text-lg font-semibold md:mb-12 md:px-3">
          Transferly
        </Link>
        <Nav />
        <div className="md:mt-auto">
          <form action={logout}>
            <button className="flex min-h-11 items-center gap-3 rounded-md px-3 text-muted-foreground transition-colors hover:text-foreground">
              <LogOut className="size-[18px]" strokeWidth={1.75} aria-hidden />
              Sign out
            </button>
          </form>
          <p className="hidden px-3 pt-3 text-xs text-muted-foreground md:block">Simulated bank. No real money.</p>
        </div>
      </aside>
      <main className="min-w-0 px-[22px] pt-6 pb-28 md:px-10 md:py-14 lg:px-16">
        <div className="max-w-5xl">{children}</div>
      </main>
    </div>
  );
}
