import { NextResponse } from "next/server";
import { logError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

// Target of the email confirmation link, when the Supabase project has confirmations on.
export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL("/dashboard", request.url));
    logError("email confirmation", error);
  }
  return NextResponse.redirect(new URL("/login", request.url));
}
