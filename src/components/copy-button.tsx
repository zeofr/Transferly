"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

export function CopyButton({ value }: { value: string }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Copied");
    } catch {
      setMessage("Couldn't copy");
    }
    setTimeout(() => setMessage(""), 2000);
  }
  const Icon = message === "Copied" ? Check : Copy;
  return (
    <button type="button" onClick={copy} className="inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground transition-colors hover:text-foreground">
      <Icon className="size-4" strokeWidth={1.75} aria-hidden />
      <span aria-live="polite">{message || "Copy number"}</span>
    </button>
  );
}
