/** Exchange the OAuth code for a console session. */
import { type NextRequest, NextResponse } from "next/server";
import { createAuthClient } from "../../../lib/auth";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const supabase = await createAuthClient();
  if (code && supabase) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL("/", request.url), {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
  }
  return NextResponse.redirect(new URL("/sign-in?error=google", request.url), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
