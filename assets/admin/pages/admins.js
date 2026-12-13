import { createApi, mountShell, requireAdmin, roleLabel, showStatus } from "../client.js";

const body = document.getElementById("admin-body");
const inviteForm = document.getElementById("invite-form");
const status = document.getElementById("admins-status");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character]));
}

function render(rows, ctx) {
  const owner = ctx.admin.role === "owner";
  body.innerHTML = rows.map((row) => {
    const you = row.user_id === ctx.admin.user_id ? " (you)" : "";
    const roleCell = owner && row.user_id !== ctx.admin.user_id
      ? `<select data-role="${escapeHtml(row.user_id)}" aria-label="Role for ${escapeHtml(row.email)}">
          <option value="helper"${row.role === "helper" ? " selected" : ""}>Helper</option>
          <option value="admin"${row.role === "admin" ? " selected" : ""}>Admin</option>
          <option value="owner"${row.role === "owner" ? " selected" : ""}>Owner</option>
        </select>`
      : escapeHtml(roleLabel(row.role));
    const remove = owner && row.user_id !== ctx.admin.user_id
      ? `<button type="button" class="btn btn-danger" data-remove="${escapeHtml(row.user_id)}">Remove</button>`
      : "";
    return `<tr>
      <td data-label="Name">${escapeHtml(row.display_name || "—")}${you}</td>
      <td data-label="Email">${escapeHtml(row.email)}</td>
      <td data-label="Role">${roleCell}</td>
      <td data-label="">${remove}</td>
    </tr>`;
  }).join("");
}

const ctx = await requireAdmin({ roles: ["owner", "admin"] });
if (ctx) {
  await mountShell("admins", ctx.admin);
  const api = createApi(ctx);
  inviteForm.hidden = ctx.admin.role !== "owner";

  async function refresh() {
    render(await api.listAdmins(), ctx);
  }

  try {
    await refresh();
  } catch (error) {
    showStatus(status, "error", error.message);
  }

  body.addEventListener("click", async (event) => {
    const userId = event.target.getAttribute && event.target.getAttribute("data-remove");
    if (!userId) return;
    const row = (await api.listAdmins()).find((item) => item.user_id === userId);
    const label = row ? `${row.display_name || row.email}` : "this person";
    if (!confirm(`Remove ${label} from Milton Station admin? Their login for other tools on this project is left as-is.`)) return;
    try {
      await api.removeAdmin(userId);
      await refresh();
      showStatus(status, "success", `${label} can no longer open this admin area.`);
    } catch (error) {
      showStatus(status, "error", error.message);
    }
  });

  body.addEventListener("change", async (event) => {
    const userId = event.target.getAttribute && event.target.getAttribute("data-role");
    if (!userId) return;
    try {
      await api.setRole(userId, event.target.value);
      showStatus(status, "success", "Role updated.");
    } catch (error) {
      showStatus(status, "error", error.message);
      await refresh();
    }
  });

  inviteForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = inviteForm.email.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showStatus(status, "error", "Enter a valid email address.");
      return;
    }
    const button = inviteForm.querySelector("button");
    button.disabled = true;
    try {
      const result = await api.inviteAdmin({
        email,
        role: inviteForm.role.value,
        display_name: inviteForm.display_name.value.trim(),
        title: inviteForm.title.value.trim(),
      });
      inviteForm.reset();
      await refresh();
      showStatus(status, "success", result.message || "Admin added.");
    } catch (error) {
      showStatus(status, "error", error.message);
    } finally {
      button.disabled = false;
    }
  });
}
