/** Show active bill upload requests alongside the photo and extracted fields. */
import { billFields, canUploadDocument } from "@canopy/core";
import type { DocumentRecord } from "@canopy/db";
import { DataTable, EmptyState, Panel, StatusPill } from "@canopy/ui";
import Image from "next/image";
import Link from "next/link";
import QRCode from "qrcode";
import { requireSupervisor } from "../../../lib/auth";
import { repository } from "../../../lib/canopy";
import { documentUploadUrl } from "../../../lib/documents";
import { RefreshDocuments } from "./refresh";
import styles from "./viewer.module.css";

const status = {
  awaiting_upload: { label: "Awaiting photo", tone: "attention" },
  expired: { label: "Link expired", tone: "neutral" },
  queued: { label: "Queued", tone: "neutral" },
  processing: { label: "Reading photo", tone: "attention" },
  ready: { label: "Ready", tone: "good" },
  failed: { label: "Could not read bill", tone: "attention" },
} as const;

const fieldLabels = { bill_number: "Bill number", amount_due_inr: "Amount due", due_date: "Due date" };
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const dateTime = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" });

/** Label document state consistently in the request list and the viewer. */
function DocumentState({ record }: { record: DocumentRecord }) {
  const key = record.status === "awaiting_upload" && !canUploadDocument(record.status, record.expires_at)
    ? "expired" : record.status;
  return <StatusPill tone={status[key].tone}>{status[key].label}</StatusPill>;
}

/** Show the private upload link or the bill once the caller submits it. */
export default async function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  await requireSupervisor();
  const { id } = await searchParams;
  const db = repository();
  const requests = await db?.listDocuments() ?? [];
  const selected = requests.find((record) => record.id === id) ?? requests[0];
  const uploadUrl = selected && canUploadDocument(selected.status, selected.expires_at)
    ? documentUploadUrl(selected.id) : null;
  const [qr, call] = await Promise.all([
    uploadUrl ? QRCode.toDataURL(uploadUrl.href, { width: 220 }) : null,
    selected ? db?.findDocumentCall(selected.interaction_id) : null,
  ]);

  return <>
    <RefreshDocuments />
    <header className="page-header"><h1>Documents</h1></header>
    <div className="columns">
      <Panel title="Bill requests">
        {requests.length === 0 ? <EmptyState icon="paperclip" title="No bill requests yet" /> : (
          <DataTable scrollLabel="Bill requests" headers={["Requested (IST)", "Status"]} rows={requests.map((record) => [
            <Link key="time" href={`/documents?id=${record.id}`} aria-current={selected?.id === record.id ? "true" : undefined}>
              <time dateTime={record.created_at}>{dateTime.format(new Date(record.created_at))}</time>
            </Link>,
            <DocumentState key="state" record={record} />,
          ])} />
        )}
      </Panel>
      {selected && <Panel title="Bill">
        <div className={styles.viewer}>
          <div className={styles.summary}>
            <DocumentState record={selected} />
            {call ? <Link href={`/?call=${call}`}>Open call record</Link> : <span>Call interaction <code>{selected.interaction_id}</code></span>}
          </div>
          {uploadUrl && qr && <>
            <Image src={qr} width={220} height={220} alt="QR code for the caller’s upload link" unoptimized />
            <p><a href={uploadUrl.href} rel="noreferrer">Open upload link</a> · Expires <time dateTime={selected.expires_at}>{dateTime.format(new Date(selected.expires_at))} IST</time></p>
          </>}
          {selected.uploaded_at && (
            <Image className={styles.photo} src={`/api/documents/${selected.id}/image`} width={560} height={420}
              alt="Bill photo shared by the caller" loading="eager" unoptimized />
          )}
          {selected.fields && selected.status === "ready" && (
            <DataTable scrollLabel="Extracted bill fields" headers={["Bill field", "Value", "Confidence"]} rows={billFields.map((field) => {
              const extracted = selected.fields?.[field];
              const value = extracted && field === "amount_due_inr" && typeof extracted.value === "number"
                ? currency.format(extracted.value) : extracted?.value ?? "Not found";
              const confidence = extracted?.confidence == null ? "—" : `${Math.round(extracted.confidence * 100)}%`;
              return [fieldLabels[field], value, confidence];
            })} />
          )}
        </div>
      </Panel>}
    </div>
  </>;
}
