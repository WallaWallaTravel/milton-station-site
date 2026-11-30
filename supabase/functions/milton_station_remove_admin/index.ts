import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { empty, isUuid, json, readJson, requireAdmin } from "../_shared/staff.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return empty(req);
  if (req.method !== "POST") return json(req, 405, { error: "Use POST." });

  const auth = await requireAdmin(req, { owner: true });
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = await readJson(req);
  } catch {
    return json(req, 400, { error: "Send the admin to remove as JSON." });
  }

  const userId = String(body.user_id ?? "").toLowerCase();
  if (!isUuid(userId)) return json(req, 400, { error: "Missing the admin to remove." });
  if (userId === auth.userId) return json(req, 400, { error: "You cannot remove yourself." });

  const { data: target, error: targetError } = await auth.service
    .from("milton_station_admins")
    .select("user_id, email, role")
    .eq("user_id", userId)
    .maybeSingle();
  if (targetError) {
    console.error(targetError);
    return json(req, 500, { error: "Could not find that admin." });
  }
  if (!target) return json(req, 404, { error: "That person does not have access." });

  if (target.role === "owner") {
    const { count, error: countError } = await auth.service
      .from("milton_station_admins")
      .select("user_id", { count: "exact", head: true })
      .eq("role", "owner");
    if (countError) {
      console.error(countError);
      return json(req, 500, { error: "Could not check the owner list." });
    }
    if ((count ?? 0) < 2) return json(req, 400, { error: "Keep at least one owner." });
  }

  const { error: deleteError } = await auth.service
    .from("milton_station_admins")
    .delete()
    .eq("user_id", userId);
  if (deleteError) {
    console.error(deleteError);
    const message = /keep at least one owner/i.test(deleteError.message)
      ? "Keep at least one owner."
      : /foreign key|milton_station_handoffs/i.test(deleteError.message)
        ? "This person has handoff records. Change their role instead of removing them, so those handoffs stay attached to them."
        : "Could not remove that admin.";
    return json(req, 400, { error: message });
  }

  // The Auth user is left in place. This Supabase project is shared with another
  // business, so removing Milton Station access must not delete the login.
  return json(req, 200, { ok: true, email: target.email });
});
