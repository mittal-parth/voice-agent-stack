"use server";

/** Start a supervisor session using the selected sign-in method. */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createAuthClient } from "../../lib/auth";

export async function signInWithGoogle() {
  const supabase = await createAuthClient();
  const origin = (await headers()).get("origin");
  if (!supabase || !origin) redirect("/sign-in?error=unavailable");

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: new URL("/auth/callback", origin).toString() },
  });
  if (error || !data.url) redirect("/sign-in?error=google");
  redirect(data.url);
}

export async function signInWithPassword(form: FormData) {
  if (process.env.NODE_ENV !== "development") redirect("/sign-in");

  const email = form.get("email");
  const password = form.get("password");
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    redirect("/sign-in?error=password");
  }

  const supabase = await createAuthClient();
  if (!supabase) redirect("/sign-in?error=unavailable");

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect("/sign-in?error=password");
  redirect("/");
}
