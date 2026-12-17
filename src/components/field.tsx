import { CircleAlert } from "lucide-react";
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function Field({
  label, hint, error, ...input
}: React.ComponentProps<typeof Input> & { label: string; hint?: string; error?: string }) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-[13px] font-normal text-muted-foreground">{label}</Label>
      <Input id={id} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-note` : undefined} {...input} className="h-12 bg-transparent px-3.5 text-base dark:bg-transparent md:text-base" />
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
