/** Stream a stored bill photo only to a signed-in supervisor. */
import { requireSupervisor } from "../../../../../lib/auth";
import { repository } from "../../../../../lib/canopy";

export async function GET(_request: Request, { params }: RouteContext<"/api/documents/[id]/image">) {
  await requireSupervisor();
  const { id } = await params;
  const db = repository();
  if (!db || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) {
    return new Response(null, { status: 404 });
  }

  const document = await db.findDocument("id", id);
  if (!document?.uploaded_at) return new Response(null, { status: 404 });

  const image = await db.downloadDocumentPhoto(id);
  return new Response(image, {
    headers: {
      "Content-Type": image.type === "image/png" ? "image/png" : "image/jpeg",
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
