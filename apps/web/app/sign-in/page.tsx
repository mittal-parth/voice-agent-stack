/** Public sign-in screen for the supervisor console. */
import { Button } from "@canopy/ui";
import { TreePine } from "lucide-react";
import signInMock from "../../../../docs/plan/ui-mocks/signin.png";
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
    <main className="sign-in">
      <div className="sign-in-art">
        <div className="wordmark"><TreePine aria-hidden="true" size={25} /> Canopy</div>
        <div className="sign-in-stamp" aria-hidden="true" style={{ backgroundImage: `url(${signInMock.src})` }} />
      </div>
      <section className="sign-in-body">
      <div className="wordmark sign-in-wordmark"><TreePine aria-hidden="true" size={25} /> Canopy</div>
      <h1>Sign in to your workspace</h1>
      {message && <p role="alert">{message}</p>}
      <form action={signInWithGoogle}>
        <Button variant="outline" disabled={!configured}><span className="google-mark" aria-hidden="true">G</span>Continue with Google</Button>
      </form>
      {process.env.NODE_ENV === "development" && (
        <form action={signInWithPassword} className="form-stack dev-sign-in">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="username" required />
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
          <Button disabled={!configured}>Sign in</Button>
        </form>
      )}
      </section>
    </main>
  );
}
