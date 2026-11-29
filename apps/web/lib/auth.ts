/** Supabase session access for server actions and the console. */
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

export function authConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

export async function createAuthClient() {
  const cookieStore = await cookies();
  const config = authConfig();
  if (!config) return null;
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(values) {
        try {
          for (const { name, value, options } of values) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // The proxy refreshes cookies for Server Components.
        }
      },
    },
  });
}

/** Require an authenticated supervisor before a console action can run. */
export const requireSupervisor = cache(async function requireSupervisor() {
  const supabase = await createAuthClient();
  const session = await supabase?.auth.getClaims();

  if (session?.error || !session?.data?.claims.sub || session.data.claims.is_anonymous) {
    redirect("/sign-in");
  }
  return session.data.claims;
});
