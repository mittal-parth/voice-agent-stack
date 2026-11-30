/** Protect the console and expose the navigation slots used by each track. */
import { Button } from "@canopy/ui";
import { cookies } from "next/headers";
import Link from "next/link";

import { requireSupervisor } from "../../lib/auth";
import { signOut } from "./actions";

import { ConsoleNavigation, ConsoleShell } from "./navigation";

export default async function ConsoleLayout({ children }: LayoutProps<"/">) {
  const supervisor = await requireSupervisor();
  return (
    <ConsoleShell initiallyCollapsed={(await cookies()).get("console-sidebar")?.value === "collapsed"} sidebar={
      <aside id="console-sidebar" className="sidebar">
        <Link className="wordmark" href="/"><span className="wave-mark" aria-hidden="true" /> Harbor</Link>
        <ConsoleNavigation />
        <div className="coast" aria-hidden="true" />
        <form action={signOut} className="account">
          <span title={supervisor.email}>{supervisor.email}</span>
          <Button variant="outline">Sign out</Button>
        </form>
      </aside>
    }>{children}</ConsoleShell>
  );
}
