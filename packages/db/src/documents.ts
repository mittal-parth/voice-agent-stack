/** Manage the private storage objects and durable extraction queue for bill uploads. */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DocumentProgress, DocumentRecord } from "./types";

const documentColumns = "id,interaction_id,status,expires_at,created_at,uploaded_at,finished_at,provider_job_id,fields,claim_id";
const documentsBucket = "call-documents";

/** Expose document data access to the server's shared Supabase repository. */
export function createDocumentRepository(db: SupabaseClient) {
  const storage = db.storage.from(documentsBucket);

  return {
    /** Start the interaction's request or return the same request after a provider retry. */
    async requestDocument(interactionId: string, expiresAt: string): Promise<DocumentRecord> {
      const write = await db.from("documents").upsert({
        interaction_id: interactionId, expires_at: expiresAt,
      }, { onConflict: "interaction_id", ignoreDuplicates: true });
      if (write.error) throw new Error("Could not request a document");
      const { data, error } = await db.from("documents").select(documentColumns)
        .eq("interaction_id", interactionId).single();
      if (error) throw new Error("Could not find the requested document");
      return data as DocumentRecord;
    },

    /** Locate a document by its private ID or its trusted Sarvam tool context. */
    async findDocument(by: "id" | "interaction_id", value: string): Promise<DocumentRecord | null> {
      const { data, error } = await db.from("documents").select(documentColumns).eq(by, value).maybeSingle();
      if (error) throw new Error("Could not find the document");
      return data as DocumentRecord | null;
    },

    /** Show recent requests to the authenticated supervisor. */
    async listDocuments(): Promise<DocumentRecord[]> {
      const { data, error } = await db.from("documents").select(documentColumns)
        .order("created_at", { ascending: false }).limit(50);
      if (error) throw new Error("Could not list documents");
      return data as DocumentRecord[];
    },

    /** Find the related console call once a completion webhook has saved it. */
    async findDocumentCall(interactionId: string) {
      const { data, error } = await db.from("calls").select("id")
        .eq(interactionId.startsWith("bridge:") ? "sarvam_call_id" : "sarvam_interaction_id", interactionId)
        .order("finished_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error("Could not find the document's call");
      return data?.id as string | undefined;
    },

    /** Preserve the first accepted photo and recover if an earlier attempt stored it but lost its response. */
    async storeDocumentPhoto(id: string, photo: Blob) {
      const write = await storage.upload(id, photo, { contentType: photo.type, upsert: false });
      if (write.error) {
        const existing = await storage.exists(id);
        if (!existing.data) throw new Error("Could not store the bill photo");
      }
      const now = new Date().toISOString();
      const { error } = await db.from("documents").update({
        status: "queued", uploaded_at: now, next_poll_at: now,
      }).eq("id", id).eq("status", "awaiting_upload");
      if (error) throw new Error("Could not queue the bill photo");
    },

    /** Read the private photo for the extraction worker or the supervisor image route. */
    async downloadDocumentPhoto(id: string) {
      const { data, error } = await storage.download(id);
      if (error || !data) throw new Error("Could not read the bill photo");
      return data;
    },

    /** List extraction jobs due for background recovery. */
    async listDueDocuments(now: string) {
      const { data, error } = await db.from("documents").select("id")
        .in("status", ["queued", "processing"]).lte("next_poll_at", now)
        .or(`claim_expires_at.is.null,claim_expires_at.lt.${now}`)
        .order("next_poll_at").limit(5);
      if (error) throw new Error("Could not list due document jobs");
      return data.map(({ id }) => id as string);
    },

    /** Lease one job so parallel pollers can overlap without processing it twice. */
    async claimDocument(id: string, now: Date): Promise<DocumentRecord | null> {
      const claimedAt = now.toISOString();
      const { data, error } = await db.from("documents").update({
        claim_id: randomUUID(), claim_expires_at: new Date(now.getTime() + 45_000).toISOString(),
      }).eq("id", id).in("status", ["queued", "processing"]).lte("next_poll_at", claimedAt)
        .or(`claim_expires_at.is.null,claim_expires_at.lt.${claimedAt}`)
        .select(documentColumns).maybeSingle();
      if (error) throw new Error("Could not claim the document job");
      return data as DocumentRecord | null;
    },

    /** Release the lease and record the provider job, next poll time, or final result. */
    async saveDocumentProgress(id: string, claimId: string, progress: DocumentProgress) {
      const update = progress.status === "processing" ? {
        provider_job_id: progress.jobId,
        next_poll_at: new Date(Date.now() + 3_000).toISOString(),
      } : {
        finished_at: new Date().toISOString(),
        next_poll_at: null,
        fields: progress.status === "ready" ? progress.fields : null,
      };
      const { error } = await db.from("documents").update({
        ...update, status: progress.status, claim_id: null, claim_expires_at: null,
      }).eq("id", id).eq("claim_id", claimId);
      if (error) throw new Error("Could not save the document job");
    },
  };
}
