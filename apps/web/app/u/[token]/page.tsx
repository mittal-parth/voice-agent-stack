/** Let the caller submit a bill photo without a console account. */
import { canUploadDocument } from "@canopy/core";
import { Button, Panel } from "@canopy/ui";
import { TreePine } from "lucide-react";
import type { Metadata } from "next";
import { lookupDocumentUpload } from "../../../lib/documents";
import styles from "./upload.module.css";

export const metadata: Metadata = {
  title: "Upload a bill | Canopy",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

/** Show the upload form only while its one-time link is open. */
export default async function DocumentUploadPage({ params, searchParams }: PageProps<"/u/[token]">) {
  const [{ token }, { error }] = await Promise.all([params, searchParams]);
  const document = await lookupDocumentUpload(token);
  const open = document && canUploadDocument(document.status, document.expires_at);
  const received = Boolean(document?.uploaded_at);

  return <main className={styles.page}>
    <div className={styles.content}>
      <div className="wordmark"><TreePine aria-hidden="true" size={24} /> Canopy</div>
      <h1>Upload a bill</h1>
      <Panel title={open ? "Bill photo" : received ? "Photo received" : "Link unavailable"}>
        {open ? (
          <form method="post" action={`/u/${token}/upload`} encType="multipart/form-data" className="form-stack">
            <p id="photo-help">Choose one clear JPG or PNG, up to 4 MB. The agent will use it to read your bill during this call.</p>
            {error === "photo" && <p role="alert">Choose a JPG or PNG photo under 4 MB.</p>}
            {error === "upload" && <p role="alert">The photo could not be uploaded. Please try again.</p>}
            <label>Select a photo<input name="photo" type="file" accept="image/jpeg,image/png" aria-describedby="photo-help" required /></label>
            <Button type="submit">Upload photo</Button>
          </form>
        ) : received ? (
          <p role="status">Let the agent know your photo is ready.</p>
        ) : (
          <p>If you’re still on the call, ask the agent for help sharing your bill.</p>
        )}
      </Panel>
    </div>
  </main>;
}
