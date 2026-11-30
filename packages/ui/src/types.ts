/** Props shared by the Canopy console kit. */
import type { ButtonHTMLAttributes, ReactNode } from "react";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "outline";
}
export interface PanelProps {
  title: string;
  children: ReactNode;
}
export interface StatusProps {
  tone?: "good" | "attention" | "neutral";
  children: ReactNode;
}
export interface EmptyStateProps {
  title: string;
  action?: ReactNode;
}
export interface TableProps {
  scrollLabel?: string;
  headers: string[];
  rows: ReactNode[][];
}
export interface TranscriptTurn {
  role?: string;
  en_text?: string;
  text?: string;
}
export interface TimelineEvent {
  label: string;
  time: string;
}
export interface LiveCallProps {
  agent: string;
  caller: string;
  status: string;
  stamp?: ReactNode;
  action?: ReactNode;
}
