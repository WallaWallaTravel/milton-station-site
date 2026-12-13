import {
  BLANKET_GOODS,
  BUSINESS_DEFAULTS,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  formatUsDate,
  todayInOregon,
} from "./config.js";
import { dataUrlToBytes, fillResaleCertificate, loadBlankForm } from "./pdf.js";
import { addDays, todayParts, zonedDayStart } from "./range.js";
import { renderTypedSignature } from "./signature.js";

const DEMO_SETTINGS = "milton-station-demo-settings";
const DEMO_PROFILE = "milton-station-demo-profile";
const DEMO_ADMINS = "milton-station-demo-admins";
const DEMO_CERTIFICATES = "milton-station-demo-certificates";
const DEMO_HANDOFFS = "milton-station-demo-handoffs";

const DEMO_OWNER_ID = "00000000-0000-4000-8000-000000000001";
const DEMO_ADMIN_ID = "00000000-0000-4000-8000-000000000002";
const DEMO_HELPER_ID = "00000000-0000-4000-8000-000000000003";

const ROLE_RANK = { helper: 1, admin: 2, owner: 3 };

export function roleLabel(role) {
  if (role === "owner") return "Owner";
  if (role === "admin") return "Admin";
  if (role === "helper") return "Helper";
  return role || "";
}

export function demoRequested() {
  const host = location.hostname;
  const local = host === "localhost" || host === "127.0.0.1";
  return local && new URLSearchParams(location.search).get("demo") === "1";
}

export function demoPersona() {
  const value = new URLSearchParams(location.search).get("as");
  if (value === "admin" || value === "helper" || value === "owner") return value;
  return "owner";
}

function withDemoSearch(path) {
  const url = new URL(path, location.origin);
  if (!demoRequested()) return `${url.pathname}${url.search}`;
  url.searchParams.set("demo", "1");
  const persona = new URLSearchParams(location.search).get("as");
  if (persona === "owner" || persona === "admin" || persona === "helper") {
    url.searchParams.set("as", persona);
  }
  return `${url.pathname}${url.search}`;
}

export function adminHref(path) {
  return withDemoSearch(path);
}

export function preserveDemoLinks(root = document) {
  if (!demoRequested()) return;
  root.querySelectorAll('a[href^="/admin"]').forEach((link) => {
    link.setAttribute("href", withDemoSearch(link.getAttribute("href")));
  });
}

export function applyRoleNav(admin) {
  const mine = ROLE_RANK[admin && admin.role] || 0;
  document.querySelectorAll("[data-min-role]").forEach((node) => {
    const need = ROLE_RANK[node.getAttribute("data-min-role")] || 99;
    node.hidden = mine < need;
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

function demoPeople() {
  return {
    owner: {
      user_id: DEMO_OWNER_ID,
      email: "ryan@miltonstation.com",
      role: "owner",
      display_name: "Ryan Madsen",
      title: "Owner",
      signature_png: "",
      signature_kind: null,
      created_at: "2026-10-01T17:00:00.000Z",
    },
    admin: {
      user_id: DEMO_ADMIN_ID,
      email: "staff@miltonstation.com",
      role: "admin",
      display_name: "Alex Rivera",
      title: "Manager",
      signature_png: "",
      signature_kind: null,
      created_at: "2026-11-01T18:00:00.000Z",
    },
    helper: {
      user_id: DEMO_HELPER_ID,
      email: "landlord@miltonstation.com",
      role: "helper",
      display_name: "Jordan Hale",
      title: "Helper",
      signature_png: "",
      signature_kind: null,
      created_at: "2026-11-20T18:00:00.000Z",
    },
  };
}

function demoProfile() {
  const persona = demoPersona();
  const base = demoPeople()[persona];
  const stored = readJson(DEMO_PROFILE, null);
  if (stored && stored.role === persona && stored.user_id === base.user_id) return { ...base, ...stored };
  return { ...base };
}

export function demoViewer() {
  return demoProfile();
}

function demoAdmins() {
  const stored = readJson(DEMO_ADMINS, null);
  if (stored) return stored;
  const people = demoPeople();
  const seed = [people.owner, people.admin, people.helper];
  writeJson(DEMO_ADMINS, seed);
  return seed;
}

function demoStamp(year, month, day, hour, minute) {
  const start = zonedDayStart(year, month, day);
  return new Date(start.getTime() + ((hour * 60) + minute) * 60000).toISOString();
}

function demoHandoff(id, person, when, customer, packages, extra = {}) {
  return {
    id,
    customer_name: customer,
    package_count: packages,
    tracking_hint: extra.tracking || null,
    notes: extra.notes || null,
    id_checked: !!extra.idChecked,
    handed_at: when,
    handler_user_id: person.user_id,
    handler_name: person.display_name,
    handler_email: person.email,
    voided_at: extra.voidedAt || null,
    voided_by: extra.voidedBy || null,
    voided_by_name: extra.voidedByName || null,
    void_reason: extra.voidReason || null,
    created_at: when,
  };
}

function demoHandoffs() {
  const stored = readJson(DEMO_HANDOFFS, null);
  if (stored) return stored;
  const people = demoPeople();
  const today = todayParts();
  const yesterday = addDays(today.year, today.month, today.day, -1);
  const earlier = addDays(today.year, today.month, today.day, -Math.min(Math.max(today.day - 1, 1), 4));
  const prev = today.month === 1
    ? { year: today.year - 1, month: 12 }
    : { year: today.year, month: today.month - 1 };
  const seed = [
    demoHandoff("aaaaaaa1-1111-4111-8111-111111111111", people.owner, demoStamp(today.year, today.month, today.day, 10, 15), "Jane Alvarez", 2, { tracking: "UPS 4821", idChecked: true }),
    demoHandoff("aaaaaaa2-2222-4222-8222-222222222222", people.helper, demoStamp(today.year, today.month, today.day, 11, 40), "Sam Ortiz", 1, { idChecked: true }),
    demoHandoff("aaaaaaa3-3333-4333-8333-333333333333", people.owner, demoStamp(today.year, today.month, today.day, 10, 16), "Jane Alvarez", 2, {
      tracking: "UPS 4821",
      idChecked: true,
      voidedAt: demoStamp(today.year, today.month, today.day, 10, 20),
      voidedBy: people.owner.user_id,
      voidedByName: people.owner.display_name,
      voidReason: "Entered twice",
    }),
    demoHandoff("aaaaaaa4-4444-4444-8444-444444444444", people.admin, demoStamp(yesterday.year, yesterday.month, yesterday.day, 14, 5), "Chris Nguyen", 3, { tracking: "FedEx 2201", notes: "Two are envelopes" }),
    demoHandoff("aaaaaaa5-5555-4555-8555-555555555555", people.helper, demoStamp(yesterday.year, yesterday.month, yesterday.day, 16, 30), "Priya Shah", 2, { idChecked: true }),
    demoHandoff("aaaaaaa6-6666-4666-8666-666666666666", people.owner, demoStamp(earlier.year, earlier.month, earlier.day, 9, 45), "Luis Romero", 4, { tracking: "OnTrac 88" }),
    demoHandoff("aaaaaaa7-7777-4777-8777-777777777777", people.admin, demoStamp(earlier.year, earlier.month, earlier.day, 15, 10), "Morgan Lee", 1, {}),
    demoHandoff("aaaaaaa8-8888-4888-8888-888888888888", people.helper, demoStamp(prev.year, prev.month, 8, 13, 0), "Elena Vasquez", 2, { tracking: "USPS 4410", idChecked: true }),
    demoHandoff("aaaaaaa9-9999-4999-8999-999999999999", people.owner, demoStamp(prev.year, prev.month, 15, 11, 20), "Owen Blake", 6, { notes: "Customer picked up a second trip" }),
    demoHandoff("aaaaaaab-aaaa-4aaa-8aaa-aaaaaaaaaaaa", people.admin, demoStamp(prev.year, prev.month, 22, 17, 5), "Riley Chen", 1, { idChecked: true }),
    demoHandoff("aaaaaaac-bbbb-4bbb-8bbb-bbbbbbbbbbbb", people.helper, demoStamp(prev.year, prev.month, 22, 12, 15), "Noah Patel", 3, { tracking: "UPS 1008" }),
  ];
  writeJson(DEMO_HANDOFFS, seed);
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

export function noteDemoRole(admin) {
  ensureDemoRoleSwitch(admin);
}

function ensureDemoRoleSwitch(admin) {
  const banner = document.querySelector("[data-demo-banner]");
  if (!banner || !demoRequested() || banner.querySelector("[data-demo-roles]")) return;
  const note = document.createElement("span");
  note.setAttribute("data-demo-roles", "");
  note.append(document.createTextNode(` Viewing as ${roleLabel(admin.role)}.`));
  ["owner", "admin", "helper"].forEach((role) => {
    if (role === admin.role) return;
    const link = document.createElement("a");
    const url = new URL(location.href);
    url.searchParams.set("demo", "1");
    url.searchParams.set("as", role);
    link.href = `${url.pathname}${url.search}`;
    link.textContent = roleLabel(role);
    note.append(document.createTextNode(" "), link);
  });
  banner.append(note);
}

export async function mountShell(nav, admin) {
  preserveDemoLinks();
  applyRoleNav(admin);
  const current = document.querySelector(`[data-nav="${nav}"]`);
  if (current) current.setAttribute("aria-current", "page");
  const banner = document.querySelector("[data-demo-banner]");
  if (banner) banner.hidden = !demoRequested();
  if (admin) ensureDemoRoleSwitch(admin);
  const who = document.querySelector("[data-admin-who]");
  if (who && admin) {
    who.hidden = false;
    who.textContent = `Signed in as ${admin.display_name || admin.email} · ${roleLabel(admin.role)}`;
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

export async function requireAdmin(options = {}) {
  const allowed = options.roles;
  if (demoRequested()) {
    const profile = demoProfile();
    if (allowed && !allowed.includes(profile.role)) {
      location.replace(adminHref("/admin/handoffs/"));
      return null;
    }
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
  if (allowed && !allowed.includes(admin.role)) {
    location.replace("/admin/handoffs/");
    return null;
  }
  return { demo: false, supabase, user: data.user, admin };
}

const HANDOFF_COLUMNS = "id, customer_name, package_count, tracking_hint, notes, id_checked, handed_at, handler_user_id, handler_name, handler_email, voided_at, voided_by, voided_by_name, void_reason, created_at";

export function dbError(error) {
  const message = (error && error.message) || "That request was rejected.";
  if (/row-level security|permission denied/i.test(message)) return "You don’t have permission to do that.";
  if (/cannot be in the future/i.test(message)) return "That time is in the future.";
  if (/too far in the past/i.test(message)) return "That time is too far in the past.";
  if (/void needs a reason/i.test(message)) return "Enter a reason to void this handoff.";
  if (/voided handoff cannot/i.test(message)) return "A voided handoff can’t be changed.";
  if (/cannot be changed/i.test(message)) return "Who handed off the package can’t be changed.";
  if (/package_count/i.test(message)) return "Enter a package count from 1 to 200.";
  if (/keep at least one owner/i.test(message)) return "Keep at least one owner.";
  return message;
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
    const assertRole = (roles, message) => {
      if (!roles.includes(demoProfile().role)) throw new Error(message);
    };
    return {
      async getSettings() {
        assertRole(["owner", "admin"], "Helpers can’t open settings.");
        return readJson(DEMO_SETTINGS, { ...BUSINESS_DEFAULTS });
      },
      async saveSettings(patch) {
        assertRole(["owner", "admin"], "Helpers can’t open settings.");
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
        const rows = demoAdmins();
        const me = demoProfile();
        if (me.role === "helper") return rows.filter((row) => row.user_id === me.user_id);
        return rows;
      },
      async inviteAdmin(input) {
        assertRole(["owner"], "Only an owner can invite someone.");
        const role = input.role === "owner" || input.role === "admin" || input.role === "helper" ? input.role : "";
        if (!role) throw new Error("Choose a role of helper, admin, or owner.");
        const admins = demoAdmins();
        if (admins.some((row) => row.email === input.email)) {
          throw new Error("That person already has access.");
        }
        admins.push({
          user_id: crypto.randomUUID(),
          email: input.email,
          role,
          display_name: input.display_name,
          title: input.title,
          created_at: new Date().toISOString(),
        });
        writeJson(DEMO_ADMINS, admins);
        return { message: "Preview only — no invite email was sent. On the live site, an owner invite goes out through Supabase Auth." };
      },
      async removeAdmin(userId) {
        assertRole(["owner"], "Only an owner can remove someone.");
        const admins = demoAdmins();
        const target = admins.find((row) => row.user_id === userId);
        if (target && target.role === "owner" && admins.filter((row) => row.role === "owner").length < 2) {
          throw new Error("Keep at least one owner.");
        }
        if (demoHandoffs().some((row) => row.handler_user_id === userId || row.voided_by === userId)) {
          throw new Error("This person has handoff records. Change their role instead of removing them, so those handoffs stay attached to them.");
        }
        writeJson(DEMO_ADMINS, admins.filter((row) => row.user_id !== userId));
      },
      async setRole(userId, role) {
        assertRole(["owner"], "Only an owner can change a role.");
        if (role !== "owner" && role !== "admin" && role !== "helper") throw new Error("Choose a role of helper, admin, or owner.");
        const admins = demoAdmins();
        const owners = admins.filter((row) => row.role === "owner" && row.user_id !== userId);
        if (role !== "owner" && owners.length < 1) throw new Error("Keep at least one owner.");
        writeJson(DEMO_ADMINS, admins.map((row) => (row.user_id === userId ? { ...row, role } : row)));
        const profile = demoProfile();
        if (profile.user_id === userId) writeJson(DEMO_PROFILE, { ...profile, role });
      },
      async listHandoffs(options = {}) {
        let rows = demoHandoffs().slice();
        const me = demoProfile();
        if (me.role === "helper") rows = rows.filter((row) => row.handler_user_id === me.user_id);
        if (options.from) rows = rows.filter((row) => row.handed_at >= options.from);
        if (options.to) rows = rows.filter((row) => row.handed_at < options.to);
        rows.sort((a, b) => (a.handed_at < b.handed_at ? 1 : -1));
        if (options.limit) rows = rows.slice(0, options.limit);
        return rows;
      },
      async createHandoff(input) {
        const me = demoProfile();
        const row = {
          id: crypto.randomUUID(),
          customer_name: String(input.customer_name || "").trim(),
          package_count: input.package_count,
          tracking_hint: input.tracking_hint || null,
          notes: input.notes || null,
          id_checked: !!input.id_checked,
          handed_at: me.role === "owner" && input.handed_at ? input.handed_at : new Date().toISOString(),
          handler_user_id: me.user_id,
          handler_name: me.display_name || me.email,
          handler_email: me.email,
          voided_at: null,
          voided_by: null,
          voided_by_name: null,
          void_reason: null,
          created_at: new Date().toISOString(),
        };
        const rows = demoHandoffs();
        rows.push(row);
        writeJson(DEMO_HANDOFFS, rows);
        return row;
      },
      async updateHandoff(id, patch) {
        assertRole(["owner"], "Only an owner can change a handoff.");
        const rows = demoHandoffs();
        const current = rows.find((row) => row.id === id);
        if (!current || current.voided_at) throw new Error("A voided handoff can’t be changed.");
        const next = rows.map((row) => (row.id === id ? { ...row, ...patch, handler_user_id: row.handler_user_id, handler_name: row.handler_name, handler_email: row.handler_email } : row));
        writeJson(DEMO_HANDOFFS, next);
        return next.find((row) => row.id === id);
      },
      async voidHandoff(id, reason) {
        assertRole(["owner"], "Only an owner can void a handoff.");
        const cleaned = String(reason || "").trim();
        if (!cleaned) throw new Error("Enter a reason to void this handoff.");
        const me = demoProfile();
        return this.updateHandoff(id, {
          voided_at: new Date().toISOString(),
          voided_by: me.user_id,
          voided_by_name: me.display_name || me.email,
          void_reason: cleaned,
        });
      },
      async listCertificates() {
        assertRole(["owner", "admin"], "Helpers can’t open certificates.");
        return demoCertificates().sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      },
      async saveCertificate(record) {
        assertRole(["owner", "admin"], "Helpers can’t open certificates.");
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
        assertRole(["owner", "admin"], "Helpers can’t email certificates.");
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
      if (error) throw new Error(dbError(error));
      if (!data) throw new Error("That change was not saved.");
      return data;
    },
    async listHandoffs(options = {}) {
      let query = ctx.supabase
        .from("milton_station_handoffs")
        .select(HANDOFF_COLUMNS)
        .order("handed_at", { ascending: false });
      if (options.from) query = query.gte("handed_at", options.from);
      if (options.to) query = query.lt("handed_at", options.to);
      const { data, error } = await query.limit(options.limit || 500);
      if (error) throw new Error(dbError(error));
      return data || [];
    },
    async createHandoff(input) {
      const row = {
        customer_name: input.customer_name,
        package_count: input.package_count,
        tracking_hint: input.tracking_hint || null,
        notes: input.notes || null,
        id_checked: !!input.id_checked,
      };
      if (ctx.admin.role === "owner" && input.handed_at) row.handed_at = input.handed_at;
      const { data, error } = await ctx.supabase
        .from("milton_station_handoffs")
        .insert(row)
        .select(HANDOFF_COLUMNS)
        .single();
      if (error) throw new Error(dbError(error));
      return data;
    },
    async updateHandoff(id, patch) {
      const { data, error } = await ctx.supabase
        .from("milton_station_handoffs")
        .update(patch)
        .eq("id", id)
        .is("voided_at", null)
        .select(HANDOFF_COLUMNS)
        .maybeSingle();
      if (error) throw new Error(dbError(error));
      if (!data) throw new Error("That handoff was not changed.");
      return data;
    },
    async voidHandoff(id, reason) {
      const cleaned = String(reason || "").trim();
      if (!cleaned) throw new Error("Enter a reason to void this handoff.");
      return this.updateHandoff(id, { void_reason: cleaned });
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
