"use client";

import { CircleAlert, Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Field({
  label, hint, error, type, ...input
}: React.ComponentProps<typeof Input> & { label: string; hint?: string; error?: string }) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const isPassword = type === "password";
  const Icon = shown ? EyeOff : Eye;
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-[13px] font-normal text-muted-foreground">{label}</Label>
      <div className="relative">
        <Input id={id} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-note` : undefined} {...input} type={isPassword && shown ? "text" : type} className={cn("h-12 bg-transparent px-3.5 text-base dark:bg-transparent md:text-base", isPassword && "pr-12")} />
        {isPassword && (
          <button type="button" onClick={() => setShown(!shown)} aria-controls={id} aria-label={`${shown ? "Hide" : "Show"} ${label.toLowerCase()}`} className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground">
            <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
          </button>
        )}
      </div>
      {error ? <FormError id={`${id}-note`} message={error} /> : hint && <p id={`${id}-note`} className="text-[13px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function FormError({ message, id }: { message?: string; id?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="flex gap-2 text-[13px] text-destructive">
      <CircleAlert className="mt-px size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
      {message}
    </p>
  );
}
