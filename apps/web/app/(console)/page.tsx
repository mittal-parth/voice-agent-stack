/** The authenticated console entry point until agent linking is available. */
import { redirect } from "next/navigation";
import { createAuthClient } from "../../lib/auth";
import { signOut } from "./actions";

export default async function ConsolePage({ searchParams }: PageProps<"/">) {
  const supabase = await createAuthClient();
  const session = await supabase?.auth.getClaims();
  if (session?.error || !session?.data?.claims.sub || session.data.claims.is_anonymous) {
    redirect("/sign-in");
  }

  const { error } = await searchParams;
  return (
    <main>
      <h1>Canopy</h1>
      {error === "sign-out" && <p role="alert">Sign-out failed. Try again.</p>}
      <form action={signOut}>
        <button>Sign out</button>
      </form>
    </main>
  );
}
