/** Public sign-in screen for the supervisor console. */
import { authConfig } from "../../lib/auth";
import { signInWithGoogle, signInWithPassword } from "./actions";

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { error } = await searchParams;
  const configured = Boolean(authConfig());
  const message = !configured || error === "unavailable"
    ? "Sign-in is unavailable."
    : error === "password"
      ? "Check your email and password."
      : error === "google"
        ? "Google sign-in failed. Try again."
        : null;

  return (
    <main>
      <h1>Sign in to Canopy</h1>
      {message && <p role="alert">{message}</p>}
      <form action={signInWithGoogle}>
        <button disabled={!configured}>Continue with Google</button>
      </form>
      {process.env.NODE_ENV === "development" && (
        <form action={signInWithPassword}>
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="username" required />
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
          <button disabled={!configured}>Sign in</button>
        </form>
      )}
    </main>
  );
}
