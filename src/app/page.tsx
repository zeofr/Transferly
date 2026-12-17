import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const FEATURES = [
  ["Open accounts", "Up to ten, each with its own 12-digit number and any simulated opening balance."],
  ["Send by account number", "Check the recipient, review the amount, then confirm. An overdraft is refused by the database itself."],
  ["Retry safely", "If your connection drops mid-transfer, sending again can't move the money twice."],
  ["See every entry", "Each rupee in or out is a ledger line with a reference, a time and a note."],
];

export default function LandingPage() {
  return (
    <div className="mx-auto max-w-6xl px-6">
      <header className="flex h-20 items-center justify-between">
        <span className="font-heading text-lg font-semibold">Transferly</span>
        <Link href="/login" className="flex min-h-11 items-center px-2 text-[15px] text-muted-foreground hover:text-foreground">Sign in</Link>
      </header>
      <main className="grid gap-16 py-16 md:py-28 lg:grid-cols-[1.15fr_1fr] lg:gap-24">
        <div>
          <h1 className="font-heading text-5xl leading-[1.05] font-medium tracking-tight text-balance md:text-7xl">
            Move money that <span className="text-primary">isn&apos;t real</span>, the way real banks do.
          </h1>
          <p className="mt-7 max-w-xl text-lg text-muted-foreground">
            Transferly is a simulated bank. Open accounts, send virtual rupees to other people and follow every transaction down to the ledger entry.
          </p>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Link href="/register" className={buttonVariants({ className: "h-12 px-7 font-semibold" })}>Create a profile</Link>
            <Link href="/login" className={cn(buttonVariants({ variant: "outline" }), "h-12 border-input bg-transparent px-7 dark:bg-transparent")}>Sign in</Link>
          </div>
        </div>
        <ul className="self-end">
          {FEATURES.map(([title, body]) => (
            <li key={title} className="border-t py-5">
              <h2 className="font-heading text-xl font-medium">{title}</h2>
              <p className="mt-1.5 text-[15px] text-muted-foreground">{body}</p>
            </li>
          ))}
        </ul>
      </main>
      <footer className="border-t py-8 text-xs text-muted-foreground">
        Simulated banking only. No bank connections, no payments, no deposits or withdrawals of real money.
      </footer>
    </div>
  );
}
