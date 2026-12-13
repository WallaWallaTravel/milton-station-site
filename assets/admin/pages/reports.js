import { formatLongDate, formatWhen } from "../config.js";
import { createApi, mountShell, requireAdmin, showStatus } from "../client.js";
import { formatRangeLabel, pacificDateKey, rangeForDates, rangeForPreset } from "../range.js";

const status = document.getElementById("report-status");
const totals = document.getElementById("report-totals");
const peopleBody = document.getElementById("people-body");
const peopleTable = document.getElementById("people-table");
const peopleEmpty = document.getElementById("people-empty");
const daysBody = document.getElementById("days-body");
const daysTable = document.getElementById("days-table");
const daysEmpty = document.getElementById("days-empty");
const detailSection = document.getElementById("detail-section");
const detailBody = document.getElementById("detail-body");
const detailTitle = document.getElementById("detail-title");
const rangeForm = document.getElementById("range-form");
const presetButtons = [...document.querySelectorAll("[data-preset]")];

const REPORT_LIMIT = 1000;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character]));
}

function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function downloadCsv(filename, rows) {
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function counted(rows) {
  return rows.filter((row) => !row.voided_at);
}

function summarize(rows) {
  const byPerson = new Map();
  counted(rows).forEach((row) => {
    const key = row.handler_user_id;
    const current = byPerson.get(key) || {
      id: key,
      name: row.handler_name,
      email: row.handler_email,
      handoffs: 0,
      packages: 0,
    };
    current.handoffs += 1;
    current.packages += Number(row.package_count) || 0;
    byPerson.set(key, current);
  });
  return [...byPerson.values()].sort((a, b) => b.packages - a.packages || a.name.localeCompare(b.name));
}

function byDay(rows) {
  const days = new Map();
  counted(rows).forEach((row) => {
    const key = pacificDateKey(row.handed_at);
    const current = days.get(key) || { day: key, handoffs: 0, packages: 0 };
    current.handoffs += 1;
    current.packages += Number(row.package_count) || 0;
    days.set(key, current);
  });
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

let range = rangeForPreset("month");
let loaded = [];
let selectedId = new URLSearchParams(location.search).get("person") || "";

function paintPresets() {
  presetButtons.forEach((button) => {
    const candidate = rangeForPreset(button.getAttribute("data-preset"));
    const pressed = candidate.startDate === range.startDate && candidate.endDate === range.endDate;
    button.setAttribute("aria-pressed", pressed ? "true" : "false");
  });
  rangeForm.start.value = range.startDate;
  rangeForm.end.value = range.endDate;
}

function render() {
  const active = counted(loaded);
  const voided = loaded.length - active.length;
  const packages = active.reduce((sum, row) => sum + (Number(row.package_count) || 0), 0);
  const people = summarize(loaded);
  const days = byDay(selectedId ? loaded.filter((row) => row.handler_user_id === selectedId) : loaded);
  const selected = people.find((person) => person.id === selectedId);
  totals.textContent = `${formatRangeLabel(range)}. ${active.length} handoff${active.length === 1 ? "" : "s"}, ${packages} package${packages === 1 ? "" : "s"}`
    + (voided ? `. ${voided} voided, not counted.` : ".");
  if (loaded.length >= REPORT_LIMIT) {
    showStatus(status, "error", `This range has at least ${REPORT_LIMIT} handoffs. Narrow the dates to see the rest.`);
  }
  const daysHeading = document.getElementById("days-heading");
  if (daysHeading) {
    daysHeading.textContent = selected ? `By day · ${selected.name}` : "By day";
  }

  peopleEmpty.hidden = people.length > 0;
  peopleTable.hidden = people.length === 0;
  peopleBody.innerHTML = people.map((person) => `<tr>
    <td data-label="Person"><strong>${escapeHtml(person.name)}</strong><br><span class="muted">${escapeHtml(person.email)}</span></td>
    <td data-label="Handoffs">${person.handoffs}</td>
    <td data-label="Packages">${person.packages}</td>
    <td data-label=""><button type="button" class="person-button" data-person="${escapeHtml(person.id)}">${selectedId === person.id ? "Showing" : "View"}</button></td>
  </tr>`).join("");

  daysEmpty.hidden = days.length > 0;
  daysTable.hidden = days.length === 0;
  daysBody.innerHTML = days.map((day) => `<tr>
    <td data-label="Day">${escapeHtml(formatLongDate(day.day))}</td>
    <td data-label="Handoffs">${day.handoffs}</td>
    <td data-label="Packages">${day.packages}</td>
  </tr>`).join("");

  if (!selected) {
    detailSection.hidden = true;
    return;
  }
  detailSection.hidden = false;
  detailTitle.textContent = `${selected.name}’s handoffs`;
  const detail = active
    .filter((row) => row.handler_user_id === selected.id)
    .sort((a, b) => (a.handed_at < b.handed_at ? 1 : -1));
  detailBody.innerHTML = detail.map((row) => `<tr>
    <td data-label="Time">${escapeHtml(formatWhen(row.handed_at))}</td>
    <td data-label="Customer">${escapeHtml(row.customer_name)}</td>
    <td data-label="Packages">${escapeHtml(row.package_count)}</td>
    <td data-label="Tracking">${escapeHtml(row.tracking_hint || "—")}</td>
    <td data-label="ID">${row.id_checked ? "Checked" : "—"}</td>
    <td data-label="Notes">${escapeHtml(row.notes || "—")}</td>
  </tr>`).join("");
}

const ctx = await requireAdmin({ roles: ["owner", "admin"] });
if (ctx) {
  await mountShell("reports", ctx.admin);
  const api = createApi(ctx);

  async function load() {
    paintPresets();
    try {
      loaded = await api.listHandoffs({
        from: range.start.toISOString(),
        to: range.end.toISOString(),
        limit: REPORT_LIMIT,
      });
      if (!summarize(loaded).some((person) => person.id === selectedId)) selectedId = "";
      if (loaded.length < REPORT_LIMIT) status.hidden = true;
      render();
    } catch (error) {
      showStatus(status, "error", error.message);
    }
  }

  presetButtons.forEach((button) => {
    button.addEventListener("click", async () => {
      range = rangeForPreset(button.getAttribute("data-preset"));
      await load();
    });
  });

  rangeForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const next = rangeForDates(rangeForm.start.value, rangeForm.end.value);
    if (next.error) {
      showStatus(status, "error", next.error);
      return;
    }
    range = next;
    await load();
  });

  peopleBody.addEventListener("click", (event) => {
    const personId = event.target.getAttribute && event.target.getAttribute("data-person");
    if (!personId) return;
    selectedId = selectedId === personId ? "" : personId;
    const url = new URL(location.href);
    if (selectedId) url.searchParams.set("person", selectedId);
    else url.searchParams.delete("person");
    history.replaceState(null, "", `${url.pathname}${url.search}`);
    render();
    if (selectedId) detailSection.scrollIntoView({ block: "nearest" });
  });

  document.getElementById("detail-clear").addEventListener("click", () => {
    selectedId = "";
    const url = new URL(location.href);
    url.searchParams.delete("person");
    history.replaceState(null, "", `${url.pathname}${url.search}`);
    render();
  });

  document.getElementById("export-summary").addEventListener("click", () => {
    const people = summarize(loaded);
    downloadCsv(`milton-station-handoff-summary-${range.startDate}-to-${range.endDate}.csv`, [
      ["person", "email", "handoffs", "packages"],
      ...people.map((person) => [person.name, person.email, person.handoffs, person.packages]),
    ]);
  });

  document.getElementById("export-rows").addEventListener("click", () => {
    const rows = counted(loaded).sort((a, b) => (a.handed_at < b.handed_at ? -1 : 1));
    downloadCsv(`milton-station-handoffs-${range.startDate}-to-${range.endDate}.csv`, [
      ["handled_at_pacific", "handled_at_utc", "person", "email", "customer", "packages", "tracking", "id_checked", "notes"],
      ...rows.map((row) => [
        formatWhen(row.handed_at),
        row.handed_at,
        row.handler_name,
        row.handler_email,
        row.customer_name,
        row.package_count,
        row.tracking_hint || "",
        row.id_checked ? "yes" : "no",
        row.notes || "",
      ]),
    ]);
  });

  await load();
}
