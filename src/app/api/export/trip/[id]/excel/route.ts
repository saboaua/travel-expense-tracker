import { isLocked, reportsLockedMessage } from "@/lib/limits-server";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { buildTripWorkbook } from "@/lib/export";
import { loadTripExport } from "@/lib/trip-export";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (await isLocked(supabase, user.id, "trip_reports")) return NextResponse.json({ error: await reportsLockedMessage(supabase), reason: "pro" }, { status: 402 });

  const data = await loadTripExport(supabase, user.id, id);
  if (!data) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }
  const { trip } = data;

  const buffer = await buildTripWorkbook(data.input);

  const filename = `${trip.name.replace(/[^a-z0-9-_]/gi, "_")}_expenses.xlsx`;
  const bytes = new Uint8Array(buffer as ArrayBuffer);

  return new NextResponse(new Blob([bytes]), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
