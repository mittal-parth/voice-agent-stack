/** Props shared by the Canopy console kit. */
import type { ReactNode } from "react";

export interface PanelProps {
  title: string;
  children: ReactNode;
}
export interface StatusProps {
  tone?: "good" | "attention" | "neutral";
  children: ReactNode;
}
export interface EmptyStateProps {
  icon?: "headphones" | "landline" | "speech-bubble" | "calendar" | "paperclip" | "book" | "flag";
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
  at?: string;
  speaker?: string;
  event?: string;
  context?: string;
}
export interface TranscriptProps {
  turns: TranscriptTurn[];
  agent?: string;
  ownSpeaker?: string;
  emptyMessage?: string;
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
