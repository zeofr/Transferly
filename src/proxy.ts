import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "@/lib/env";

const PROTECTED = ["/dashboard", "/accounts", "/transfer", "/transactions"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { url, key } = supabaseEnv();
  const supabase = createServerClient(url, key, {
    cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV === "production" },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const hadSession = request.cookies.getAll().some((c) => c.name.includes("-auth-token"));
  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED.some((p) => path === p || path.startsWith(p + "/"));

  let target: string | null = null;
  if (!data?.claims && isProtected) target = hadSession ? "/login?expired=1" : "/login";
  if (data?.claims && (path === "/login" || path === "/register")) target = "/dashboard";
  // A redirect is not a valid answer to a Server Action call: the client would treat it as a
  // dropped connection. Actions check the session themselves and return UNAUTHENTICATED.
  if (!target || (request.method === "POST" && request.headers.has("next-action"))) return response;

  const redirect = NextResponse.redirect(new URL(target, request.url));
  response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
  return redirect;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
