import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { empty, isEmail, json, readJson, requireAdmin } from "../_shared/staff.ts";

const SITE = (Deno.env.get("MILTON_STATION_SITE_URL") ?? "https://miltonstation.com").replace(/\/$/, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return empty(req);
  if (req.method !== "POST") return json(req, 405, { error: "Use POST." });

  const auth = await requireAdmin(req, { owner: true });
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = await readJson(req);
  } catch {
    return json(req, 400, { error: "Send the new admin as JSON." });
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const role = body.role === "owner" || body.role === "admin" || body.role === "helper" ? body.role : "";
  const displayName = String(body.display_name ?? "").trim().slice(0, 120);
  const title = String(body.title ?? "").trim().slice(0, 80);

  if (!isEmail(email)) return json(req, 400, { error: "Enter a valid email address." });
  if (!role) return json(req, 400, { error: "Choose a role of helper, admin, or owner." });

  const { data: existing, error: existingError } = await auth.service
    .from("milton_station_admins")
    .select("user_id")
    .eq("email", email)
    .maybeSingle();
  if (existingError) {
    console.error(existingError);
    return json(req, 500, { error: "Could not check that email." });
  }
  if (existing) return json(req, 409, { error: "That person already has access." });

  let userId: string | null = null;
  let invited = false;

  const { data: invitedUser, error: inviteError } = await auth.service.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${SITE}/admin/`,
  });

  if (!inviteError && invitedUser?.user) {
    userId = invitedUser.user.id;
    invited = true;
  } else if (inviteError && /already|registered|exists/i.test(inviteError.message)) {
    const { data: found, error: lookupError } = await auth.service.rpc("milton_station_auth_user_id", {
      lookup_email: email,
    });
    if (lookupError) {
      console.error(lookupError);
      return json(req, 500, { error: "Could not look up the existing account." });
    }
    userId = typeof found === "string" ? found : null;
  } else if (inviteError) {
    console.error(inviteError);
    return json(req, 502, { error: "The invite email could not be sent. Try again in a few minutes." });
  }

  if (!userId) {
    return json(req, 404, { error: "No account was found or created for that email." });
  }

  const { error: insertError } = await auth.service.from("milton_station_admins").insert({
    user_id: userId,
    email,
    role,
    display_name: displayName,
    title,
  });
  if (insertError) {
    console.error(insertError);
    return json(req, 500, { error: "The account exists, but adding them failed." });
  }

  return json(req, 200, {
    ok: true,
    invited,
    email,
    role,
    message: invited
      ? "Invite sent. They’ll set a password from the email, then sign in at /admin/."
      : "They already have a login on this project. They can sign in at /admin/ with that password. No new invite was sent.",
  });
});
