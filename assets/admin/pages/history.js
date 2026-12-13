import { formatLongDate } from "../config.js";
import {
  createApi,
  downloadBytes,
  downloadName,
  mountShell,
  requireAdmin,
  showStatus,
} from "../client.js";

const status = document.getElementById("history-status");
const body = document.getElementById("history-body");
const table = document.getElementById("history-table");
const empty = document.getElementById("history-empty");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character]));
}

function statusLabel(value) {
  if (value === "sent") return "Emailed";
  if (value === "failed") return "Email failed";
  return "Not emailed";
}

function render(rows) {
  empty.hidden = rows.length > 0;
  table.hidden = rows.length === 0;
  body.innerHTML = rows.map((row) => {
    const goods = row.goods_description.length > 110
      ? `${row.goods_description.slice(0, 110)}…`
      : row.goods_description;
    const error = row.sent_error ? `<br><span class="muted">${escapeHtml(row.sent_error)}</span>` : "";
    return `<tr>
      <td data-label="Date">${escapeHtml(formatLongDate(row.signed_on || row.created_at))}</td>
      <td data-label="Vendor"><strong>${escapeHtml(row.vendor_name)}</strong><br><span class="muted">${escapeHtml(row.vendor_email)}</span></td>
      <td data-label="Goods" class="clip">${escapeHtml(goods)}${row.blanket ? " <span class=\"pill pill-saved\">Blanket</span>" : ""}</td>
      <td data-label="Signer">${escapeHtml(row.signer_name)}<br><span class="muted">${escapeHtml(row.signer_title)}</span></td>
      <td data-label="Status"><span class="pill pill-${escapeHtml(row.sent_status)}">${statusLabel(row.sent_status)}</span>${error}</td>
      <td data-label="Actions"><div class="row-actions">
        <button type="button" class="btn btn-ghost" data-download="${escapeHtml(row.id)}">Download</button>
        <button type="button" class="btn" data-send="${escapeHtml(row.id)}">Resend</button>
      </div></td>
    </tr>`;
  }).join("");
}

const ctx = await requireAdmin({ roles: ["owner", "admin"] });
if (ctx) {
  await mountShell("history", ctx.admin);
  const api = createApi(ctx);
  let rows = [];
  try {
    rows = await api.listCertificates();
    render(rows);
  } catch (error) {
    showStatus(status, "error", error.message);
  }

  body.addEventListener("click", async (event) => {
    const downloadId = event.target.getAttribute && event.target.getAttribute("data-download");
    const sendId = event.target.getAttribute && event.target.getAttribute("data-send");
    const row = rows.find((item) => item.id === downloadId || item.id === sendId);
    if (!row) return;
    const button = event.target;
    button.disabled = true;
    try {
      if (downloadId) {
        const bytes = await api.certificateBytes(row);
        downloadBytes(bytes, downloadName(row.vendor_name));
        showStatus(status, "success", `Downloaded the certificate for ${row.vendor_name}.`);
      } else {
        const result = await api.sendCertificate(row.id, true);
        if (result && result.preview) {
          showStatus(status, "success", "Preview only — no email was sent.");
        } else {
          showStatus(status, "success", `Emailed ${row.vendor_email} again.`);
        }
        rows = await api.listCertificates();
        render(rows);
      }
    } catch (error) {
      showStatus(status, "error", error.message);
    } finally {
      button.disabled = false;
    }
  });
}
