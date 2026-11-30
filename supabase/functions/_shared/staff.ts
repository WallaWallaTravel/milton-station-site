import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type StaffRole = "owner" | "admin" | "helper";

export type AdminRow = {
  user_id: string;
  email: string;
  role: StaffRole;
  display_name: string;
  title: string;
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

function allowedOrigin(origin: string): string {
  if (origin === "https://miltonstation.com") return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return "https://miltonstation.com";
}

export function corsHeaders(req: Request): HeadersInit {
  return {
    "Access-Control-Allow-Origin": allowedOrigin(req.headers.get("Origin") ?? ""),
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

export function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

export function empty(req: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 20000) {
    throw new Error("Request is too large.");
  }
  if (!text) return {};
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Expected a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

export function serviceClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!url || !key) {
    throw new Error("Server is missing its service credentials.");
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function requireAdmin(
  req: Request,
  options?: { owner?: boolean; roles?: StaffRole[] },
): Promise<
  | { ok: true; userId: string; email: string; admin: AdminRow; service: SupabaseClient }
  | { ok: false; response: Response }
> {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token || token === header) {
    return { ok: false, response: json(req, 401, { error: "Sign in required." }) };
  }

  let service: SupabaseClient;
  try {
    service = serviceClient();
  } catch (error) {
    console.error(error);
    return { ok: false, response: json(req, 500, { error: "Server is missing its service credentials." }) };
  }

  const { data: userData, error: userError } = await service.auth.getUser(token);
  if (userError || !userData.user) {
    return { ok: false, response: json(req, 401, { error: "Sign in required." }) };
  }

  const { data: admin, error: adminError } = await service
    .from("milton_station_admins")
    .select("user_id, email, role, display_name, title")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (adminError) {
    console.error(adminError);
    return { ok: false, response: json(req, 500, { error: "Could not check admin access." }) };
  }
  if (!admin) {
    return { ok: false, response: json(req, 403, { error: "This account does not have access to Milton Station." }) };
  }
  const role = admin.role;
  if (role !== "owner" && role !== "admin" && role !== "helper") {
    return { ok: false, response: json(req, 403, { error: "This account does not have access to Milton Station." }) };
  }
  if (options?.owner && role !== "owner") {
    return { ok: false, response: json(req, 403, { error: "Only an owner can do that." }) };
  }
  // Helpers can log handoffs through the database. They cannot call these functions
  // unless a caller explicitly lists "helper".
  const allowed = options?.roles ?? ["owner", "admin"];
  if (!allowed.includes(role)) {
    return { ok: false, response: json(req, 403, { error: "You don’t have permission to do that." }) };
  }

  return {
    ok: true,
    userId: userData.user.id,
    email: userData.user.email ?? admin.email,
    admin: admin as AdminRow,
    service,
  };
}
