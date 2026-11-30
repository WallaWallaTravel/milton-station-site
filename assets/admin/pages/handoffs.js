import { formatWhen } from "../config.js";
import { createApi, mountShell, requireAdmin, showStatus } from "../client.js";

const form = document.getElementById("handoff-form");
const status = document.getElementById("handoff-status");
const recentBody = document.getElementById("recent-body");
const recentTable = document.getElementById("recent-table");
const recentEmpty = document.getElementById("recent-empty");
const correctForm = document.getElementById("correct-form");
const voidForm = document.getElementById("void-form");
const timeField = document.getElementById("time-field");
const timeInput = document.getElementById("handed-at");
const countInput = document.getElementById("package-count");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character]));
}

function localInputValue(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function clampCount(value) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return null;
  return number;
}

let timeTouched = false;
let rows = [];

function render(list, owner) {
  recentEmpty.hidden = list.length > 0;
  recentTable.hidden = list.length === 0;
  recentBody.innerHTML = list.map((row) => {
    const voided = row.voided_at
      ? `<br><span class="pill pill-void">Void</span> <span class="muted">${escapeHtml(row.void_reason || "")}</span>`
      : "";
    const actions = owner && !row.voided_at
      ? `<div class="row-actions">
          <button type="button" class="btn btn-ghost" data-correct="${escapeHtml(row.id)}">Correct</button>
          <button type="button" class="btn btn-danger" data-void="${escapeHtml(row.id)}">Void</button>
        </div>`
      : "";
    return `<tr class="${row.voided_at ? "is-void" : ""}">
      <td data-label="Time">${escapeHtml(formatWhen(row.handed_at))}</td>
      <td data-label="Customer"><strong>${escapeHtml(row.customer_name)}</strong>${voided}${row.notes ? `<br><span class="muted">${escapeHtml(row.notes)}</span>` : ""}</td>
      <td data-label="Packages">${escapeHtml(row.package_count)}</td>
      <td data-label="Handled by">${escapeHtml(row.handler_name)}</td>
      <td data-label="Tracking">${escapeHtml(row.tracking_hint || "—")}</td>
      <td data-label="ID">${row.id_checked ? "Checked" : "—"}</td>
      <td data-label="">${actions}</td>
    </tr>`;
  }).join("");
}

const ctx = await requireAdmin();
if (ctx) {
  await mountShell("handoffs", ctx.admin);
  const api = createApi(ctx);
  const owner = ctx.admin.role === "owner";
  const lead = document.getElementById("handoff-lead");
  lead.textContent = owner
    ? "You’re recorded as the person signed in. That isn’t a field you can type. You can correct a mistake or void it. Voided handoffs stay here and drop out of the reports."
    : ctx.admin.role === "helper"
      ? "You’re recorded as the person signed in. That isn’t a field you can type. You only see handoffs you logged."
      : "You’re recorded as the person signed in. That isn’t a field you can type. Reports has the counts. An owner corrects or voids a mistake.";
  document.getElementById("recent-note").textContent = ctx.admin.role === "helper"
    ? "Your latest handoffs."
    : "Latest handoffs from everyone.";
  if (owner) {
    timeField.hidden = false;
    timeInput.value = localInputValue(new Date());
    timeInput.addEventListener("input", () => {
      timeTouched = true;
    });
  }

  function setCount(next) {
    const number = clampCount(next);
    countInput.value = String(Math.min(200, Math.max(1, number || 1)));
  }

  document.getElementById("package-less").addEventListener("click", () => setCount(Number(countInput.value) - 1));
  document.getElementById("package-more").addEventListener("click", () => setCount(Number(countInput.value) + 1));
  countInput.addEventListener("wheel", () => countInput.blur());

  async function refresh() {
    rows = await api.listHandoffs({ limit: 25 });
    render(rows, owner);
  }

  try {
    await refresh();
  } catch (error) {
    showStatus(status, "error", error.message);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const customer = form.customer_name.value.trim();
    const packages = clampCount(form.package_count.value);
    if (!customer || customer.length > 120) {
      showStatus(status, "error", "Enter the customer’s name.");
      form.customer_name.focus();
      return;
    }
    if (!packages || packages < 1 || packages > 200) {
      showStatus(status, "error", "Enter a package count from 1 to 200.");
      countInput.focus();
      return;
    }
    const tracking = form.tracking_hint.value.trim();
    const notes = form.notes.value.trim();
    if (tracking.length > 80 || notes.length > 500) {
      showStatus(status, "error", "That note or tracking value is too long.");
      return;
    }
    let handedAt = "";
    if (owner && timeTouched && timeInput.value) {
      const parsed = new Date(timeInput.value);
      if (Number.isNaN(parsed.getTime())) {
        showStatus(status, "error", "Enter a valid time.");
        return;
      }
      handedAt = parsed.toISOString();
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api.createHandoff({
        customer_name: customer,
        package_count: packages,
        tracking_hint: tracking,
        notes,
        id_checked: form.id_checked.checked,
        handed_at: handedAt,
      });
      form.customer_name.value = "";
      form.tracking_hint.value = "";
      form.notes.value = "";
      form.id_checked.checked = false;
      setCount(1);
      timeTouched = false;
      if (owner) timeInput.value = localInputValue(new Date());
      correctForm.hidden = true;
      voidForm.hidden = true;
      await refresh();
      showStatus(status, "success", `Logged ${packages} package${packages === 1 ? "" : "s"} for ${customer}.`);
      form.customer_name.focus();
    } catch (error) {
      showStatus(status, "error", error.message);
    } finally {
      button.disabled = false;
    }
  });

  recentBody.addEventListener("click", (event) => {
    const correctId = event.target.getAttribute && event.target.getAttribute("data-correct");
    const voidId = event.target.getAttribute && event.target.getAttribute("data-void");
    const row = rows.find((item) => item.id === correctId || item.id === voidId);
    if (!row) return;
    if (correctId) {
      voidForm.hidden = true;
      correctForm.hidden = false;
      correctForm.dataset.id = row.id;
      document.getElementById("correct-handler").textContent = `Handled by ${row.handler_name}. That stays as recorded.`;
      correctForm.customer_name.value = row.customer_name;
      correctForm.package_count.value = row.package_count;
      correctForm.tracking_hint.value = row.tracking_hint || "";
      correctForm.notes.value = row.notes || "";
      correctForm.id_checked.checked = !!row.id_checked;
      correctForm.handed_at.value = localInputValue(new Date(row.handed_at));
      correctForm.customer_name.focus();
    } else {
      correctForm.hidden = true;
      voidForm.hidden = false;
      voidForm.dataset.id = row.id;
      document.getElementById("void-who").textContent = `${row.handler_name} handed ${row.package_count} to ${row.customer_name}. This stays on the list and is left out of reports.`;
      voidForm.reason.value = "";
      voidForm.reason.focus();
    }
  });

  document.getElementById("correct-cancel").addEventListener("click", () => {
    correctForm.hidden = true;
  });
  document.getElementById("void-cancel").addEventListener("click", () => {
    voidForm.hidden = true;
  });

  correctForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const customer = correctForm.customer_name.value.trim();
    const packages = clampCount(correctForm.package_count.value);
    const when = new Date(correctForm.handed_at.value);
    if (!customer || !packages || packages < 1 || packages > 200 || Number.isNaN(when.getTime())) {
      showStatus(status, "error", "Check the name, package count, and time.");
      return;
    }
    const button = correctForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api.updateHandoff(correctForm.dataset.id, {
        customer_name: customer,
        package_count: packages,
        tracking_hint: correctForm.tracking_hint.value.trim() || null,
        notes: correctForm.notes.value.trim() || null,
        id_checked: correctForm.id_checked.checked,
        handed_at: when.toISOString(),
      });
      correctForm.hidden = true;
      await refresh();
      showStatus(status, "success", "Handoff corrected. Who handed it off did not change.");
    } catch (error) {
      showStatus(status, "error", error.message);
    } finally {
      button.disabled = false;
    }
  });

  voidForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const reason = voidForm.reason.value.trim();
    if (!reason) {
      showStatus(status, "error", "Enter a reason to void this handoff.");
      voidForm.reason.focus();
      return;
    }
    const button = voidForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api.voidHandoff(voidForm.dataset.id, reason);
      voidForm.hidden = true;
      await refresh();
      showStatus(status, "success", "Handoff voided. It stays on this list and is left out of reports.");
    } catch (error) {
      showStatus(status, "error", error.message);
    } finally {
      button.disabled = false;
    }
  });
}
