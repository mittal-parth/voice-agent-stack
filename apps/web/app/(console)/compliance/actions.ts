"use server";

/** Update the workspace policy used for future outbound calls. */
import { compliancePolicyInput } from "@canopy/core";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSupervisor } from "../../../lib/auth";
import { repository } from "../../../lib/canopy";

export async function saveCompliancePolicy(form: FormData) {
  await requireSupervisor();
  const db = repository();
  const input = compliancePolicyInput.safeParse({
    purpose: form.get("purpose"),
    defaultTimeZone: form.get("timeZone"),
    maxAttemptsPerDay: Number(form.get("attempts")),
    callerIdPrefix: form.get("callerIdPrefix"),
  });
  if (!db || !input.success) redirect("/compliance?error=policy");
  await db.saveCompliancePolicy(input.data);
  revalidatePath("/compliance");
  redirect("/compliance?saved=1");
}
