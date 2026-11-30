/** Public sign-in screen for the supervisor console. */
import { Input, Button } from "@canopy/ui";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import styles from "./signin.module.css";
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
    <main className={styles.page}>
      <section className={styles.harborPanel} aria-label="About Harbor">
        <div className={styles.brand}><span className="wave-mark" aria-hidden="true" />Harbor</div>
        <p className={styles.tagline}>A home port for<br />your voice agents.</p>
        <div className={styles.scenery} aria-hidden="true" />
      </section>
      <section className={styles.formPanel}>
        <div className={styles.formBody}>
          <h1>Sign in to your workspace</h1>
          <p className={styles.description}>Manage agents, review calls, and follow up with callers.</p>
          {message && <p role="alert">{message}</p>}
          <form action={signInWithGoogle}>
            <button className={styles.google} disabled={!configured}>
              <span className={styles.googleLabel}><Image src="/art/google-sign-in.png" width={180} height={40} alt="Sign in with Google" unoptimized /></span>
            </button>
          </form>
          {process.env.NODE_ENV === "development" && (
            <form action={signInWithPassword} className={styles.credentials}>
              <div className={styles.divider}>Development sign-in</div>
              <label>Email<Input name="email" type="email" autoComplete="username" placeholder="you@example.com" required /></label>
              <label>Password<Input name="password" type="password" autoComplete="current-password" required /></label>
              <Button disabled={!configured}>Sign in <ArrowRight size={16} aria-hidden="true" /></Button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
