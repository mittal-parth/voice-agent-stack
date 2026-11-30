import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merge component defaults with caller styles. */
export function cn(...values: ClassValue[]) { return twMerge(clsx(values)); }
