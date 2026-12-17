"use client";

import { ArrowUpRight, House, List, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/dashboard", label: "Overview", icon: House },
  { href: "/accounts", label: "Accounts", icon: Wallet },
  { href: "/transfer", label: "Transfer", icon: ArrowUpRight },
  { href: "/transactions", label: "Transactions", icon: List },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 border-t bg-background px-1.5 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] md:static md:flex md:flex-col md:gap-1 md:border-0 md:p-0"
    >
      {LINKS.map(({ href, label, icon: Icon }) => {
        const active = path === href || path.startsWith(href + "/");
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-12 flex-col items-center justify-center gap-1 rounded-md text-[11px] text-muted-foreground transition-colors hover:text-foreground md:min-h-11 md:flex-row md:justify-start md:gap-3 md:px-3 md:text-[15px]",
              active && "text-primary hover:text-primary md:bg-secondary",
            )}
          >
            <Icon className="size-[22px] md:size-[18px]" strokeWidth={1.75} aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
