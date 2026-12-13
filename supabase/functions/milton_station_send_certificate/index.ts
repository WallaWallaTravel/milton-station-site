import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { empty, isUuid, json, readJson, requireAdmin } from "../_shared/staff.ts";

type CertificateRow = {
  id: string;
  vendor_name: string;
  vendor_email: string;
  vendor_address: string;
  vendor_account: string;
  goods_description: string;
  blanket: boolean;
  signer_name: string;
  signer_title: string;
  pdf_path: string;
  sent_status: string;
  send_count: number;
  form_snapshot: Record<string, unknown>;
};

const FROM_DEFAULT = "Milton Station LLC <certificates@miltonstation.com>";
const REPLY_DEFAULT = "info@miltonstation.com";
const CC_DEFAULT = "info@miltonstation.com";

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function textOf(snapshot: Record<string, unknown>, key: string, fallback = ""): string {
  const value = snapshot[key];
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function cover(row: CertificateRow): { text: string; html: string } {
  const snap = row.form_snapshot ?? {};
  const purchaser = textOf(snap, "purchaser_name", "Milton Station LLC");
  const registry = textOf(snap, "registry_number", "265247396");
  const address = textOf(snap, "address", "85462 Hwy 11, Milton-Freewater, OR 97862");
  const phone = textOf(snap, "phone", "(541) 809-1630");
  const onlyOregon = snap.only_oregon_location === false ? "No" : "Yes";
  const lines = [
    "Hello,",
    "",
    `${purchaser} is offering the attached Oregon Business Registry Resale Certificate (Oregon Department of Revenue Form 150-800-002) for purchases of tangible personal property for resale.`,
    "",
    "Some states, including Washington, do not accept Oregon’s form and require their own. If you need a different state’s certificate, reply to this email and we will complete it.",
    "",
    `Purchaser: ${purchaser}`,
    `Oregon Business Registry number: ${registry}`,
    `Address: ${address}`,
    `Phone: ${phone}`,
    `This business’ only physical location is in Oregon: ${onlyOregon}`,
    "",
    `Prepared for: ${row.vendor_name}`,
  ];
  if (row.vendor_account.trim()) lines.push(`Account: ${row.vendor_account.trim()}`);
  if (row.vendor_address.trim()) lines.push(`Vendor address: ${row.vendor_address.trim()}`);
  lines.push(
    "",
    row.blanket
      ? "This is a blanket certificate. It covers the property described below, not a single invoice."
      : "Property purchased for resale:",
    row.goods_description.trim(),
    "",
    "Thank you,",
    row.signer_name,
    row.signer_title,
    purchaser,
    REPLY_DEFAULT,
    phone,
  );
  const text = lines.join("\n");
  const html = lines
    .map((line) => (line === "" ? "" : `<p style="margin:0 0 0.8em;font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#152a52;">${esc(line)}</p>`))
    .join("");
  return { text, html };
}

function uniqueEmails(values: string[], exclude: string): string[] {
  const skip = exclude.trim().toLowerCase();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const email = value.trim().toLowerCase();
    if (!email || email === skip || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function markFailed(service: SupabaseClient, id: string, message: string) {
  await service.from("milton_station_certificates").update({
    sent_status: "failed",
    sent_error: message.slice(0, 500),
  }).eq("id", id);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return empty(req);
  if (req.method !== "POST") return json(req, 405, { error: "Use POST." });

  const auth = await requireAdmin(req, { roles: ["owner", "admin"] });
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = await readJson(req);
  } catch {
    return json(req, 400, { error: "Send the certificate id as JSON." });
  }

  const certificateId = String(body.certificate_id ?? "").toLowerCase();
  const resend = body.resend === true;
  if (!isUuid(certificateId)) return json(req, 400, { error: "Missing the certificate." });

  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) {
    return json(req, 503, {
      error: "Email is not configured yet. The PDF is saved — use Download on the certificate or History page. Then set the RESEND_API_KEY secret.",
    });
  }

  const { data: row, error: rowError } = await auth.service
    .from("milton_station_certificates")
    .select("id, vendor_name, vendor_email, vendor_address, vendor_account, goods_description, blanket, signer_name, signer_title, pdf_path, sent_status, send_count, form_snapshot")
    .eq("id", certificateId)
    .maybeSingle();
  if (rowError) {
    console.error(rowError);
    return json(req, 500, { error: "Could not load that certificate." });
  }
  if (!row) return json(req, 404, { error: "That certificate is not on file." });

  const certificate = row as CertificateRow;
  if (certificate.sent_status === "sent" && !resend) {
    return json(req, 409, { error: "This certificate was already emailed. Use resend to send it again." });
  }
  if (certificate.pdf_path !== `${certificate.id}.pdf`) {
    return json(req, 400, { error: "The stored PDF path is not valid." });
  }

  const { data: file, error: fileError } = await auth.service.storage
    .from("milton_station_certificates")
    .download(certificate.pdf_path);
  if (fileError || !file) {
    console.error(fileError);
    return json(req, 404, { error: "The PDF is not in storage yet. Download it from the form and save it again." });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength < 1000 || bytes.byteLength > 8_000_000) {
    return json(req, 400, { error: "The stored PDF is an unexpected size." });
  }

  const replyTo = Deno.env.get("MILTON_STATION_REPLY_TO") ?? REPLY_DEFAULT;
  const cc = uniqueEmails(
    [Deno.env.get("MILTON_STATION_CC") ?? CC_DEFAULT, auth.admin.email, auth.email],
    certificate.vendor_email,
  );
  const note = cover(certificate);
  const from = Deno.env.get("MILTON_STATION_FROM_EMAIL") ?? FROM_DEFAULT;

  const attemptKey = certificate.sent_status === "failed"
    ? `${certificate.id}-retry-${Date.now()}`
    : `${certificate.id}-${(certificate.send_count ?? 0) + 1}`;

  const resendResponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": attemptKey,
    },
    body: JSON.stringify({
      from,
      to: [certificate.vendor_email],
      cc,
      reply_to: replyTo,
      subject: "Oregon resale certificate from Milton Station LLC",
      text: note.text,
      html: note.html,
      attachments: [{
        filename: "Milton-Station-Oregon-resale-certificate.pdf",
        content: bytesToBase64(bytes),
        content_type: "application/pdf",
      }],
    }),
  });

  const payload = await resendResponse.json().catch(() => ({}));
  if (!resendResponse.ok) {
    const message = typeof payload?.message === "string"
      ? payload.message
      : "The email service rejected the message.";
    console.error("resend", resendResponse.status, message);
    await markFailed(auth.service, certificate.id, message);
    return json(req, 502, { error: message });
  }

  const resendId = typeof payload?.id === "string" ? payload.id : null;
  const { error: updateError } = await auth.service
    .from("milton_station_certificates")
    .update({
      sent_status: "sent",
      sent_at: new Date().toISOString(),
      send_count: (certificate.send_count ?? 0) + 1,
      resend_id: resendId,
      sent_error: null,
    })
    .eq("id", certificate.id);
  if (updateError) console.error(updateError);

  return json(req, 200, {
    ok: true,
    id: resendId,
    to: certificate.vendor_email,
    cc,
  });
});
