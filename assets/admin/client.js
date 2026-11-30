import {
  BLANKET_GOODS,
  BUSINESS_DEFAULTS,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  formatUsDate,
  todayInOregon,
} from "./config.js";
import { dataUrlToBytes, fillResaleCertificate, loadBlankForm } from "./pdf.js";
import { renderTypedSignature } from "./signature.js";

const DEMO_SETTINGS = "milton-station-demo-settings";
const DEMO_PROFILE = "milton-station-demo-profile";
const DEMO_ADMINS = "milton-station-demo-admins";
const DEMO_CERTIFICATES = "milton-station-demo-certificates";

export function demoRequested() {
  const host = location.hostname;
  const local = host === "localhost" || host === "127.0.0.1";
  return local && new URLSearchParams(location.search).get("demo") === "1";
}

export function adminHref(path) {
  if (!demoRequested()) return path;
  return path + (path.includes("?") ? "&" : "?") + "demo=1";
}

export function preserveDemoLinks(root = document) {
  if (!demoRequested()) return;
  root.querySelectorAll('a[href^="/admin"]').forEach((link) => {
    const url = new URL(link.getAttribute("href"), location.origin);
    url.searchParams.set("demo", "1");
    link.setAttribute("href", `${url.pathname}${url.search}`);
  });
}

function createSupabase() {
  if (!globalThis.supabase || !globalThis.supabase.createClient) {
    throw new Error("The sign-in library did not load. Refresh the page.");
  }
  return globalThis.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
      flowType: "implicit",
    },
  });
}

const hashParams = new URLSearchParams((location.hash || "").replace(/^#/, ""));
export const urlAuthType = hashParams.get("type") || "";

export const supabase = demoRequested() ? null : createSupabase();

function readJson(key, fallback) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    return fallback;
  }
}

function writeJson(key, value) {
  sessionStorage.setItem(key, JSON.stringify(value));
}

function demoProfile() {
  return readJson(DEMO_PROFILE, {
    user_id: "00000000-0000-4000-8000-000000000001",
    email: "ryan@miltonstation.com",
    role: "owner",
    display_name: "Ryan Madsen",
    title: "Owner",
    signature_png: "",
    signature_kind: null,
  });
}

function demoAdmins() {
  const stored = readJson(DEMO_ADMINS, null);
  if (stored) return stored;
  const seed = [
    demoProfile(),
    {
      user_id: "00000000-0000-4000-8000-000000000002",
      email: "staff@miltonstation.com",
      role: "admin",
      display_name: "Alex Rivera",
      title: "Manager",
      signature_png: "",
      signature_kind: null,
      created_at: "2026-11-01T18:00:00.000Z",
    },
  ];
  writeJson(DEMO_ADMINS, seed);
  return seed;
}

function demoCertificates() {
  const stored = readJson(DEMO_CERTIFICATES, null);
  if (stored) return stored;
  const seed = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      vendor_name: "B-Stock",
      vendor_email: "accounts@vendor.example",
      vendor_address: "",
      vendor_account: "MS-1042",
      goods_description: BUSINESS_DEFAULTS.default_goods_description,
      blanket: false,
      signer_name: "Ryan Madsen",
      signer_title: "Owner",
      signed_on: "2026-11-28",
      sent_status: "sent",
      sent_at: "2026-11-28T19:12:00.000Z",
      sent_error: null,
      created_at: "2026-11-28T19:12:00.000Z",
      form_snapshot: {
        ...BUSINESS_DEFAULTS,
        goods_description: BUSINESS_DEFAULTS.default_goods_description,
        blanket: false,
        vendor_name: "B-Stock",
        vendor_email: "accounts@vendor.example",
        vendor_address: "",
        vendor_account: "MS-1042",
        signer_name: "Ryan Madsen",
        signer_title: "Owner",
        signed_on: "2026-11-28",
      },
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      vendor_name: "Acme Liquidation",
      vendor_email: "buying@acme-liquidation.example",
      vendor_address: "100 Warehouse Ave, Pasco, WA 99301",
      vendor_account: "",
      goods_description: BLANKET_GOODS,
      blanket: true,
      signer_name: "Ryan Madsen",
      signer_title: "Owner",
      signed_on: "2026-11-30",
      sent_status: "saved",
      sent_at: null,
      sent_error: null,
      created_at: "2026-11-30T16:40:00.000Z",
      form_snapshot: {
        ...BUSINESS_DEFAULTS,
        goods_description: BLANKET_GOODS,
        blanket: true,
        vendor_name: "Acme Liquidation",
        vendor_email: "buying@acme-liquidation.example",
        vendor_address: "100 Warehouse Ave, Pasco, WA 99301",
        vendor_account: "",
        signer_name: "Ryan Madsen",
        signer_title: "Owner",
        signed_on: "2026-11-30",
      },
    },
  ];
  writeJson(DEMO_CERTIFICATES, seed);
  return seed;
}

function safeNext(value) {
  if (!value || !value.startsWith("/admin/") || value.startsWith("//") || value.includes("\\")) return "";
  try {
    const url = new URL(value, location.origin);
    if (url.origin !== location.origin) return "";
    return `${url.pathname}${url.search}`;
  } catch (error) {
    return "";
  }
}

export async function mountShell(nav, admin) {
  preserveDemoLinks();
  const current = document.querySelector(`[data-nav="${nav}"]`);
  if (current) current.setAttribute("aria-current", "page");
  const banner = document.querySelector("[data-demo-banner]");
  if (banner) banner.hidden = !demoRequested();
  const who = document.querySelector("[data-admin-who]");
  if (who && admin) {
    who.hidden = false;
    who.textContent = `Signed in as ${admin.display_name || admin.email} · ${admin.role}`;
  }
  const signOut = document.getElementById("sign-out");
  if (signOut) {
    signOut.hidden = false;
    signOut.addEventListener("click", async () => {
      if (supabase) await supabase.auth.signOut();
      location.href = "/admin/";
    });
  }
}

export function showStatus(node, kind, message) {
  if (!node) return;
  node.className = `form-status ${kind}`;
  node.textContent = message;
  node.hidden = !message;
  if (message) node.focus();
}

export async function requireAdmin() {
  if (demoRequested()) {
    const profile = demoProfile();
    return { demo: true, supabase: null, user: { id: profile.user_id, email: profile.email }, admin: profile };
  }
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    const next = `${location.pathname}${location.search}`;
    location.replace(`/admin/?next=${encodeURIComponent(next)}`);
    return null;
  }
  const { data: admin, error: adminError } = await supabase
    .from("milton_station_admins")
    .select("user_id, email, role, display_name, title, signature_png, signature_kind")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (adminError || !admin) {
    await supabase.auth.signOut();
    location.replace("/admin/?denied=1");
    return null;
  }
  return { demo: false, supabase, user: data.user, admin };
}

async function callFunction(name, body) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session && sessionData.session.access_token;
  if (!token) throw new Error("Sign in required.");
  const response = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "The request failed.");
  return payload;
}

function snapshotFrom(record, settings) {
  return {
    purchaser_name: settings.purchaser_name,
    registry_number: settings.registry_number,
    address: settings.address,
    phone: settings.phone,
    only_oregon_location: settings.only_oregon_location !== false,
    property_sold: settings.property_sold,
    goods_description: record.goods_description,
    blanket: !!record.blanket,
    vendor_name: record.vendor_name,
    vendor_email: record.vendor_email,
    vendor_address: record.vendor_address || "",
    vendor_account: record.vendor_account || "",
    signer_name: record.signer_name,
    signer_title: record.signer_title,
    signed_on: record.signed_on,
  };
}

export function createApi(ctx) {
  if (ctx.demo) {
    return {
      async getSettings() {
        return readJson(DEMO_SETTINGS, { ...BUSINESS_DEFAULTS });
      },
      async saveSettings(patch) {
        const next = { ...BUSINESS_DEFAULTS, ...readJson(DEMO_SETTINGS, {}), ...patch };
        writeJson(DEMO_SETTINGS, next);
        return next;
      },
      async saveProfile(patch) {
        const admins = demoAdmins();
        const profile = { ...demoProfile(), ...patch };
        writeJson(DEMO_PROFILE, profile);
        writeJson(DEMO_ADMINS, admins.map((row) => (row.user_id === profile.user_id ? { ...row, ...profile } : row)));
        return profile;
      },
      async listAdmins() {
        return demoAdmins();
      },
      async inviteAdmin(input) {
        const admins = demoAdmins();
        if (admins.some((row) => row.email === input.email)) {
          throw new Error("That person is already an admin.");
        }
        admins.push({
          user_id: crypto.randomUUID(),
          email: input.email,
          role: input.role,
          display_name: input.display_name,
          title: input.title,
          created_at: new Date().toISOString(),
        });
        writeJson(DEMO_ADMINS, admins);
        return { message: "Preview only — no invite email was sent. On the live site, an owner invite goes out through Supabase Auth." };
      },
      async removeAdmin(userId) {
        const admins = demoAdmins();
        const target = admins.find((row) => row.user_id === userId);
        if (target && target.role === "owner" && admins.filter((row) => row.role === "owner").length < 2) {
          throw new Error("Keep at least one owner.");
        }
        writeJson(DEMO_ADMINS, admins.filter((row) => row.user_id !== userId));
      },
      async setRole(userId, role) {
        const admins = demoAdmins();
        const owners = admins.filter((row) => row.role === "owner" && row.user_id !== userId);
        if (role !== "owner" && owners.length < 1) throw new Error("Keep at least one owner.");
        writeJson(DEMO_ADMINS, admins.map((row) => (row.user_id === userId ? { ...row, role } : row)));
      },
      async listCertificates() {
        return demoCertificates().sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      },
      async saveCertificate(record) {
        const settings = readJson(DEMO_SETTINGS, { ...BUSINESS_DEFAULTS });
        const { pdfBytes, ...rest } = record;
        const row = {
          ...rest,
          form_snapshot: snapshotFrom(record, settings),
          sent_status: "saved",
          sent_at: null,
          sent_error: null,
          created_at: new Date().toISOString(),
          pdf_base64: bytesToBase64(pdfBytes),
        };
        const rows = demoCertificates();
        rows.push(row);
        writeJson(DEMO_CERTIFICATES, rows);
        return row;
      },
      async sendCertificate(id) {
        const rows = demoCertificates().map((row) => (
          row.id === id
            ? { ...row, sent_status: "sent", sent_at: new Date().toISOString(), sent_error: null }
            : row
        ));
        writeJson(DEMO_CERTIFICATES, rows);
        return { preview: true };
      },
      async certificateBytes(row) {
        if (row.pdf_base64) {
          const binary = atob(row.pdf_base64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
          return bytes;
        }
        const snap = row.form_snapshot;
        const signature = await renderTypedSignature(snap.signer_name);
        return fillResaleCertificate({
          blankBytes: await loadBlankForm(),
          purchaserName: snap.purchaser_name,
          registryNumber: snap.registry_number,
          address: snap.address,
          phone: snap.phone,
          onlyOregonLocation: snap.only_oregon_location !== false,
          propertySold: snap.property_sold,
          goodsDescription: snap.goods_description,
          signerName: snap.signer_name,
          signerTitle: snap.signer_title,
          signedOnDisplay: formatUsDate(snap.signed_on),
          signaturePng: dataUrlToBytes(signature),
        });
      },
    };
  }

  return {
    async getSettings() {
      const { data, error } = await ctx.supabase
        .from("milton_station_business_settings")
        .select("purchaser_name, registry_number, address, phone, only_oregon_location, property_sold, default_goods_description")
        .eq("id", 1)
        .single();
      if (error) throw new Error(error.message);
      return data;
    },
    async saveSettings(patch) {
      const { data, error } = await ctx.supabase
        .from("milton_station_business_settings")
        .update({ ...patch, updated_by: ctx.user.id })
        .eq("id", 1)
        .select("purchaser_name, registry_number, address, phone, only_oregon_location, property_sold, default_goods_description")
        .single();
      if (error) throw new Error(error.message);
      return data;
    },
    async saveProfile(patch) {
      const { data, error } = await ctx.supabase
        .from("milton_station_admins")
        .update(patch)
        .eq("user_id", ctx.user.id)
        .select("user_id, email, role, display_name, title, signature_png, signature_kind")
        .single();
      if (error) throw new Error(error.message);
      return data;
    },
    async listAdmins() {
      const { data, error } = await ctx.supabase
        .from("milton_station_admins")
        .select("user_id, email, role, display_name, title, created_at")
        .order("created_at", { ascending: true });
      if (error) throw new Error(error.message);
      return data || [];
    },
    async inviteAdmin(input) {
      return callFunction("milton_station_invite_admin", input);
    },
    async removeAdmin(userId) {
      return callFunction("milton_station_remove_admin", { user_id: userId });
    },
    async setRole(userId, role) {
      const { data, error } = await ctx.supabase
        .from("milton_station_admins")
        .update({ role })
        .eq("user_id", userId)
        .select("user_id, role")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw new Error("That change was not saved.");
      return data;
    },
    async listCertificates() {
      const { data, error } = await ctx.supabase
        .from("milton_station_certificates")
        .select("id, vendor_name, vendor_email, vendor_address, vendor_account, goods_description, blanket, signer_name, signer_title, signed_on, sent_status, sent_at, sent_error, created_at, pdf_path, form_snapshot")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw new Error(error.message);
      return data || [];
    },
    async saveCertificate(record) {
      const settings = await this.getSettings();
      const pdfPath = `${record.id}.pdf`;
      const { error: uploadError } = await ctx.supabase.storage
        .from("milton_station_certificates")
        .upload(pdfPath, new Blob([record.pdfBytes], { type: "application/pdf" }), {
          contentType: "application/pdf",
          upsert: false,
        });
      if (uploadError) throw new Error(uploadError.message);
      const { pdfBytes, ...columns } = record;
      const { data, error } = await ctx.supabase
        .from("milton_station_certificates")
        .insert({
          ...columns,
          pdf_path: pdfPath,
          form_snapshot: snapshotFrom(record, settings),
          sent_status: "saved",
          send_count: 0,
          created_by: ctx.user.id,
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      return data;
    },
    async sendCertificate(id, resend) {
      return callFunction("milton_station_send_certificate", { certificate_id: id, resend: !!resend });
    },
    async certificateBytes(row) {
      const { data, error } = await ctx.supabase.storage
        .from("milton_station_certificates")
        .createSignedUrl(row.pdf_path, 120, { download: downloadName(row.vendor_name) });
      if (error) throw new Error(error.message);
      const response = await fetch(data.signedUrl);
      if (!response.ok) throw new Error("Could not download the stored PDF.");
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export async function withBusy(button, label, action) {
  const previous = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    return await action();
  } finally {
    button.disabled = false;
    button.textContent = previous;
  }
}

export function downloadName(vendor) {
  const cleaned = String(vendor || "vendor").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `Milton-Station-resale-${cleaned || "certificate"}.pdf`;
}

export function downloadBytes(bytes, filename) {
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return url;
}

export function safeNextPath() {
  return safeNext(new URLSearchParams(location.search).get("next") || "");
}

export { todayInOregon };
