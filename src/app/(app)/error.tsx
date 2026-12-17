"use client";

import { Button } from "@/components/ui/button";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="max-w-md space-y-4 py-10">
      <h1 className="font-heading text-2xl font-medium">We couldn&apos;t load this page</h1>
      <p className="text-muted-foreground">Check your connection and try again.</p>
      <Button className="h-11 px-5" onClick={reset}>Try again</Button>
    </div>
  );
}
