"use client";

/** Provide keyboard-accessible setup dialogs and pending feedback for agent forms. */
import { Button } from "@canopy/ui";
import { Info, Link2, X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import styles from "./agents.module.css";

export function AgentDialog({ mode, initiallyOpen = false, disabled = false, children }: {
  mode: "link" | "setup";
  initiallyOpen?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = useId();
  const isLink = mode === "link";
  const title = isLink ? "Link an agent" : "Sarvam setup";

  useEffect(() => {
    const element = dialog.current;
    if (initiallyOpen && element && !element.open) element.showModal();
  }, [initiallyOpen]);

  return <>
    <Button ref={trigger} type="button" variant={isLink ? "default" : "outline"} disabled={disabled}
      className={isLink ? styles.linkButton : styles.iconButton} aria-label={title} title={isLink ? undefined : title}
      aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      {isLink ? <><Link2 aria-hidden="true" />{title}</> : <Info aria-hidden="true" />}
    </Button>
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={label}
      onClose={() => trigger.current?.focus()}
      onSubmit={() => dialog.current?.close()}>
      <header className={styles.dialogHeader}>
        <h2 id={label}>{title}</h2>
        <Button type="button" variant="ghost" className={styles.iconButton} aria-label="Close dialog"
          onClick={() => dialog.current?.close()}><X aria-hidden="true" /></Button>
      </header>
      <div className={styles.dialogBody}>{children}</div>
    </dialog>
  </>;
}

/** Keep submission feedback next to the action the supervisor used. */
export function AgentSubmit({ children, pendingLabel, quiet = false }: {
  children: ReactNode;
  pendingLabel: string;
  quiet?: boolean;
}) {
  const { pending } = useFormStatus();
  return <Button type="submit" size={quiet ? "sm" : "default"} variant={quiet ? "outline" : "default"}
    disabled={pending} aria-busy={pending}>
    {pending ? pendingLabel : children}
  </Button>;
}
