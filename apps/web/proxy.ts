/** Verify console sessions and refresh their cookies before rendering. */
import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { authConfig } from "./lib/auth";

export async function proxy(request: NextRequest) {
  const config = authConfig();
  if (!config) return NextResponse.redirect(new URL("/sign-in", request.url));

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values, headers) {
        for (const { name, value } of values) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of values) {
          response.cookies.set(name, value, options);
        }
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      },
    },
  });

  const { data, error } = await supabase.auth.getClaims();
  if (!error && data?.claims.sub && !data.claims.is_anonymous) return response;

  const redirect = NextResponse.redirect(new URL("/sign-in", request.url));
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  redirect.headers.set("Cache-Control", "private, no-store");
  return redirect;
}

export const config = {
  matcher: ["/((?!art/|api/|auth/|u/|sign-in$|_next/|favicon.ico$).*)"],
};
