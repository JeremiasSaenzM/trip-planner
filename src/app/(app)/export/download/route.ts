import { getCurrentUser } from "@/lib/auth";
import { dataSource } from "@/lib/data";
import { buildExportPayload, gatherExportData } from "@/lib/data/build-export";

// The actual file behind /export's "Download my data" link. A plain GET,
// not a Server Action, so the browser can save the response natively via
// Content-Disposition -- no client JS, no Blob/createObjectURL dance.
//
// Every dataSource.getX() call already routes to demo fixtures instead
// of Supabase while DEMO_MODE is on (src/lib/data/index.ts) -- this
// route never checks isDemoMode() itself, so exporting demo data needs
// no special-casing here at all.
export async function GET() {
  await getCurrentUser();

  const now = new Date();
  const payload = buildExportPayload({
    exportedAt: now.toISOString(),
    ...(await gatherExportData(dataSource)),
  });

  const filename = `trip-planner-export-${now.toISOString().slice(0, 10)}.json`;

  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
