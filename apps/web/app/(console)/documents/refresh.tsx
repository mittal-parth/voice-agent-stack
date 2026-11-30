"use client";

/** Keep new live requests and completed extractions visible while the viewer is open. */
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function RefreshDocuments() {
  const router = useRouter();

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) router.refresh();
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [router]);

  return null;
}
