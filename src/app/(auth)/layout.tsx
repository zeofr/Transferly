import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6 py-12">
      <Link href="/" className="mb-12 font-heading text-lg font-semibold">Transferly</Link>
      {children}
      <p className="mt-12 text-xs text-muted-foreground">Transferly is a simulation. It doesn&apos;t hold or move real money.</p>
    </main>
  );
}
