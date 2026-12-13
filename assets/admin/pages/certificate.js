import { BLANKET_GOODS, CERTIFICATION, formatUsDate, todayInOregon } from "../config.js";
import {
  createApi,
  downloadBytes,
  downloadName,
  mountShell,
  requireAdmin,
  showStatus,
  withBusy,
} from "../client.js";
import { fillResaleCertificate } from "../pdf.js";
import { mountSignature } from "../signature.js";

const form = document.getElementById("certificate-form");
const status = document.getElementById("certificate-status");
const frame = document.getElementById("pdf-frame");
const previewEmpty = document.getElementById("preview-empty");
document.getElementById("certification").textContent = CERTIFICATION;

let settings = null;
let ctx = null;
let api = null;
let previewUrl = "";
let savedKey = "";
let savedId = "";

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function readRecord() {
  return {
    vendor_name: form.vendor_name.value.trim(),
    vendor_email: form.vendor_email.value.trim(),
    vendor_address: form.vendor_address.value.trim(),
    vendor_account: form.vendor_account.value.trim(),
    goods_description: form.goods_description.value.trim(),
    blanket: form.blanket.checked,
    signer_name: form.signer_name.value.trim(),
    signer_title: form.signer_title.value.trim(),
    signed_on: form.signed_on.value,
  };
}

function problems(record) {
  if (!record.vendor_name) return "Enter the vendor’s name.";
  if (!validEmail(record.vendor_email)) return "Enter the vendor’s email.";
  if (!record.goods_description) return "Describe the goods being purchased for resale.";
  if (record.goods_description.length > 2000) return "Shorten the goods description to 2,000 characters or less.";
  if (!record.signer_name) return "Enter the name of the person signing.";
  if (!record.signer_title) return "Enter the signer’s title.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(record.signed_on)) return "Choose the date of the certificate.";
  return "";
}

function paintSummary() {
  const rows = [
    ["Purchaser", settings.purchaser_name],
    ["Oregon registry", settings.registry_number],
    ["Address", settings.address],
    ["Phone", settings.phone],
    ["Only location in Oregon", settings.only_oregon_location === false ? "No" : "Yes"],
    ["Sells", settings.property_sold],
  ];
  document.getElementById("purchaser-summary").innerHTML = rows.map(([label, value]) =>
    `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`
  ).join("");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character]));
}

const signature = mountSignature(document.getElementById("signature"), {
  getName: () => form.signer_name.value,
});

async function buildPdf() {
  const record = readRecord();
  const problem = problems(record);
  if (problem) throw new Error(problem);
  const ink = await signature.pngBytes();
  if (!ink) throw new Error("Add a signature. Type your name, draw in the box, or use a saved signature.");
  const bytes = await fillResaleCertificate({
    purchaserName: settings.purchaser_name,
    registryNumber: settings.registry_number,
    address: settings.address,
    phone: settings.phone,
    onlyOregonLocation: settings.only_oregon_location !== false,
    propertySold: settings.property_sold,
    goodsDescription: record.goods_description,
    signerName: record.signer_name,
    signerTitle: record.signer_title,
    signedOnDisplay: formatUsDate(record.signed_on),
    signaturePng: ink.bytes,
  });
  return { bytes, record, ink };
}

function showPreview(bytes) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  frame.src = previewUrl;
  frame.hidden = false;
  previewEmpty.hidden = true;
}

async function ensureSaved(bytes, record, ink) {
  const key = `${JSON.stringify(record)}:${ink.dataUrl.length}:${ink.dataUrl.slice(-40)}`;
  if (savedId && savedKey === key) return savedId;
  const id = crypto.randomUUID();
  await api.saveCertificate({ ...record, id, pdfBytes: bytes });
  savedId = id;
  savedKey = key;
  return id;
}

form.blanket.addEventListener("change", () => {
  const current = form.goods_description.value.trim();
  if (form.blanket.checked) {
    if (!current || current === settings.default_goods_description) form.goods_description.value = BLANKET_GOODS;
  } else if (current === BLANKET_GOODS) {
    form.goods_description.value = settings.default_goods_description;
  }
});

document.getElementById("preview").addEventListener("click", async () => {
  await withBusy(document.getElementById("preview"), "Preparing…", async () => {
    try {
      const { bytes } = await buildPdf();
      showPreview(bytes);
      showStatus(status, "success", "Preview updated. Download keeps a copy even if email isn’t set up yet.");
    } catch (error) {
      showStatus(status, "error", error.message);
    }
  });
});

document.getElementById("download").addEventListener("click", async () => {
  await withBusy(document.getElementById("download"), "Preparing…", async () => {
    try {
      const { bytes, record, ink } = await buildPdf();
      showPreview(bytes);
      downloadBytes(bytes, downloadName(record.vendor_name));
      try {
        await ensureSaved(bytes, record, ink);
        showStatus(status, "success", "PDF downloaded and saved in History.");
      } catch (error) {
        showStatus(status, "error", `PDF downloaded on this computer, but it was not saved to History. ${error.message}`);
      }
    } catch (error) {
      showStatus(status, "error", error.message);
    }
  });
});

document.getElementById("send").addEventListener("click", async () => {
  await withBusy(document.getElementById("send"), "Sending…", async () => {
    try {
      const { bytes, record, ink } = await buildPdf();
      showPreview(bytes);
      const id = await ensureSaved(bytes, record, ink);
      const result = await api.sendCertificate(id, false);
      if (result && result.preview) {
        showStatus(status, "success", "Preview only — no email was sent. On the live site this emails the vendor and copies info@miltonstation.com.");
      } else {
        const copied = (result.cc || []).join(", ");
        showStatus(status, "success", `Emailed ${result.to}. Copied ${copied}.`);
      }
    } catch (error) {
      showStatus(status, "error", error.message);
    }
  });
});

document.getElementById("save-signature").addEventListener("click", async () => {
  try {
    const ink = await signature.pngBytes();
    if (!ink) throw new Error("There isn’t a signature to save yet.");
    if (ink.dataUrl.length > 500000) throw new Error("That signature image is too large. Clear it and try a simpler one.");
    await api.saveProfile({ signature_png: ink.dataUrl, signature_kind: ink.kind });
    signature.setSaved(ink.dataUrl);
    showStatus(status, "success", "Signature saved on your admin profile.");
  } catch (error) {
    showStatus(status, "error", error.message);
  }
});

ctx = await requireAdmin({ roles: ["owner", "admin"] });
if (ctx) {
  await mountShell("certificate", ctx.admin);
  api = createApi(ctx);
  try {
    settings = await api.getSettings();
    paintSummary();
    form.goods_description.value = settings.default_goods_description;
    form.signer_name.value = ctx.admin.display_name || "";
    form.signer_title.value = ctx.admin.title || "Owner";
    form.signed_on.value = todayInOregon();
    if (ctx.admin.signature_png) signature.setSaved(ctx.admin.signature_png, ctx.admin.signature_kind);
    else signature.refreshTyped();
  } catch (error) {
    showStatus(status, "error", error.message);
  }
}
