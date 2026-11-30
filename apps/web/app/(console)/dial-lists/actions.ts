"use server";

/** Review an uploaded dial list and submit approved contacts to the local Sarvam fixture. */
import { isContactTimeZone, phoneNumber } from "@canopy/core";
import type { DialListResult } from "@canopy/db";
import { redirect } from "next/navigation";
import { requireSupervisor } from "../../../lib/auth";
import { repository, voiceAgents } from "../../../lib/canopy";
import { gateOutboundContact, isComplianceFixture } from "../../../lib/compliance";

export async function uploadDialList(form: FormData) {
  await requireSupervisor();
  const db = repository();
  const sarvam = isComplianceFixture() ? voiceAgents() : null;
  const id = form.get("id");
  const name = form.get("name");
  const campaign = form.get("campaignId");
  const agentId = form.get("agentId");
  const file = form.get("contacts");
  if (!db || typeof id !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) ||
      typeof name !== "string" || !name.trim() || name.length > 120 ||
      typeof campaign !== "string" || campaign.length > 160 || (sarvam && !campaign.trim()) ||
      typeof agentId !== "string" || !(file instanceof File) || file.size > 16_000) {
    redirect("/dial-lists?error=input");
  }

  const agent = await db.getAgent(agentId);
  if (!agent?.outbound_config) redirect("/dial-lists?error=input");
  const lines = (await file.text()).trim().split(/\r?\n/);
  const cells = (line: string) => line.split(",").map((cell) => cell.trim().replace(/^"([^"]*)"$/, "$1"));
  const header = cells(lines.shift() ?? "");
  if (header[0] !== "phone_number" || header.length > 2 || (header.length === 2 && header[1] !== "time_zone") ||
      lines.length < 1 || lines.length > 50) redirect("/dial-lists?error=csv");

  const contacts = lines.map(cells);
  if (contacts.some((row) => row.length !== header.length || !phoneNumber.safeParse(row[0]).success ||
      (row[1] && !isContactTimeZone(row[1]))) ||
      new Set(contacts.map(([number]) => number)).size !== contacts.length) redirect("/dial-lists?error=csv");

  const selected = `/dial-lists?list=${id}`;
  if (!await db.createDialList(id, name.trim(), agent.id, campaign.trim())) redirect(selected);

  const results: DialListResult[] = [];
  try {
    const policy = await db.getCompliancePolicy();
    const checked = await Promise.allSettled(contacts.map(async ([number, timeZone], index) => {
      const { allowed, reason } = await gateOutboundContact(db, agent, number, "dial_list", {
        policy, timeZone: timeZone || undefined, reserve: !!sarvam,
      });
      results[index] = { phoneNumber: number, allowed, reason };
    }));
    if (checked.some(({ status }) => status === "rejected")) throw new Error("Could not check the whole dial list");
    const allowedContacts = results.filter(({ allowed }) => allowed);
    if (!allowedContacts.length) {
      await db.finishDialList(id, "blocked", results);
    } else if (!sarvam) {
      await db.finishDialList(id, "preview", results);
    } else {
      // Keep the checked rows visible if the provider receives the cohort before the HTTP response is lost.
      await db.finishDialList(id, "checking", results);
      const cohort = await sarvam.streamCohort(campaign.trim(), {
        name: name.trim(), users: allowedContacts.map(({ phoneNumber }) => ({ user_phone_number: phoneNumber })),
      });
      await db.finishDialList(id, cohort.cohort_id && cohort.status !== "failed" ? "submitted" : "needs_review",
        results, cohort.cohort_id);
    }
  } catch {
    await db.finishDialList(id, "needs_review", results.filter(Boolean));
  }
  redirect(selected);
}
