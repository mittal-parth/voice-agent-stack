/** Protect the console and expose the navigation slots used by each track. */
import { Button } from "@canopy/ui";
import Link from "next/link";
import { TreePine } from "lucide-react";
import { requireSupervisor } from "../../lib/auth";
import { signOut } from "./actions";

import { ConsoleNavigation } from "./navigation";

export default async function ConsoleLayout({ children }: LayoutProps<"/">) {
  const supervisor = await requireSupervisor();
  return (
    <div className="console-shell">
      <aside className="sidebar">
        <Link className="wordmark" href="/"><TreePine aria-hidden="true" size={25} /> Canopy</Link>
        <ConsoleNavigation />
        <form action={signOut} className="account">
          <span title={supervisor.email}>{supervisor.email}</span>
          <Button variant="outline">Sign out</Button>
        </form>
      </aside>
      <main className="console-main">{children}</main>
    </div>
  );
}
