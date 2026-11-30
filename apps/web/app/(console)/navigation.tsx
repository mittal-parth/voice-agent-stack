"use client";

/** Render the track navigation and mark the current page for assistive technology. */
import { Bot, CalendarClock, Files, LayoutDashboard, PanelsTopLeft, Phone, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const nav = [
  ["/", "Overview", LayoutDashboard],
  ["/live", "Live calls", Phone],
  ["/callbacks", "Callbacks", CalendarClock],
  ["/compliance", "Compliance", ShieldCheck],
  ["/documents", "Documents", Files],
  ["/agents", "Agents", Bot],
  ["/gallery", "Component gallery", PanelsTopLeft],
] as const;

export function ConsoleNavigation() {
  const pathname = usePathname();
  return <nav aria-label="Console">{nav.map(([href, title, Icon]) => (
    <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}>
      <Icon aria-hidden="true" size={17} />{title}
    </Link>
  ))}</nav>;
}
