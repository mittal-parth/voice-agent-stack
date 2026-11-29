"use server";

/** End the console session in this browser. */
import { redirect } from "next/navigation";
import { createAuthClient } from "../../lib/auth";

export async function signOut() {
  const supabase = await createAuthClient();
  const result = await supabase?.auth.signOut({ scope: "local" });
  if (result?.error) redirect("/?error=sign-out");
  redirect("/sign-in");
}
