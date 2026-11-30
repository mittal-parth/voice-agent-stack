"use client";

/** Render the track navigation and mark the current page for assistive technology. */
import { ArrowLeft, ChevronRight, ListOrdered, Bot, CalendarClock, Files, LayoutDashboard, PanelLeft, Phone, ShieldCheck } from "lucide-react";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const nav = [
  ["/", "Overview", LayoutDashboard],
  ["/live", "Live calls", Phone],
  ["/callbacks", "Callbacks", CalendarClock],
  ["/compliance", "Compliance", ShieldCheck],
  ["/documents", "Documents", Files],
  ["/dial-lists", "Dial lists", ListOrdered],
  ["/agents", "Agents", Bot],
] as const;

export function ConsoleNavigation() {
  const pathname = usePathname();
  return <nav aria-label="Console">{nav.map(([href, title, Icon]) => (
    <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}>
      <Icon aria-hidden="true" size={17} />{title}
    </Link>
  ))}</nav>;
}

/** Show the current location and a predictable return path on detail pages. */
export function ConsoleShell({ initiallyCollapsed, sidebar, children }: { initiallyCollapsed: boolean; sidebar: ReactNode; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const path = usePathname();
  const title = nav.find(([href]) => href === path)?.[1];
  function toggleSidebar() {
    document.cookie = `console-sidebar=${collapsed ? "expanded" : "collapsed"}; Path=/; Max-Age=31536000; SameSite=Lax`;
    setCollapsed(!collapsed);
  }
  return <div className="console-shell" data-collapsed={collapsed}>
    {sidebar}<div className="workspace"><header className="crumb">
    <button className="sidebar-toggle" type="button" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-expanded={!collapsed} aria-controls="console-sidebar" onClick={toggleSidebar}><PanelLeft size={17} aria-hidden="true" /></button>
    <Link href="/">Workspace</Link><ChevronRight size={13} aria-hidden="true" /><span>{title}</span>
    {path !== "/" && <Link className="return" href={path === "/dial-lists" ? "/compliance" : "/"}><ArrowLeft size={14} />Back</Link>}
  </header><main className="console-main">{children}</main></div></div>;
}
