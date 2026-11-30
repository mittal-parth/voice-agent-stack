/** Export one call’s immutable evidence and its audit for an authenticated supervisor. */
import { requireSupervisor } from "../../../../../lib/auth";
import { repository } from "../../../../../lib/canopy";

export async function GET(_request: Request, { params }: RouteContext<"/api/compliance/evidence/[id]">) {
  await requireSupervisor();
  const { id } = await params;
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return new Response(null, { status: 404 });
  const db = repository();
  if (!db) return new Response(null, { status: 503 });
  const evidence = await db.getCallEvidence(id);
  if (!evidence) return new Response(null, { status: 404 });
  return Response.json(evidence, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="call-evidence-${id}.json"`,
    },
  });
}
