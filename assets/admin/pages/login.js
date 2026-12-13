import { applyRoleNav, demoRequested, demoViewer, noteDemoRole, preserveDemoLinks, roleLabel, showStatus, supabase, urlAuthType } from "../client.js";

const panels = {
  checking: document.getElementById("checking"),
  signin: document.getElementById("signin"),
  reset: document.getElementById("reset"),
  dashboard: document.getElementById("dashboard"),
};

function show(name) {
  Object.entries(panels).forEach(([key, node]) => {
    node.hidden = key !== name;
  });
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function adminRow(userId) {
  const { data, error } = await supabase
    .from("milton_station_admins")
    .select("user_id, email, role, display_name, title")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

function greet(admin) {
  const who = document.querySelector("[data-admin-who]");
  who.hidden = false;
  who.textContent = `Signed in as ${admin.display_name || admin.email} · ${roleLabel(admin.role)}`;
  applyRoleNav(admin);
  const banner = document.querySelector("[data-demo-banner]");
  if (banner) banner.hidden = !demoRequested();
  noteDemoRole(admin);
}

async function enter(user) {
  const admin = await adminRow(user.id);
  if (!admin) {
    await supabase.auth.signOut();
    show("signin");
    showStatus(document.getElementById("signin-status"), "error", "That account does not have access to Milton Station.");
    return;
  }
  const next = new URLSearchParams(location.search).get("next") || "";
  if (next.startsWith("/admin/") && !next.startsWith("//")) {
    location.replace(next);
    return;
  }
  greet(admin);
  show("dashboard");
}

document.getElementById("show-password").addEventListener("change", (event) => {
  document.getElementById("password").type = event.target.checked ? "text" : "password";
});

document.getElementById("forgot-open").addEventListener("click", () => {
  const form = document.getElementById("forgot-form");
  form.hidden = !form.hidden;
  if (!form.hidden) document.getElementById("forgot-email").focus();
});

document.getElementById("magic-open").addEventListener("click", () => {
  const form = document.getElementById("magic-form");
  form.hidden = !form.hidden;
  if (!form.hidden) document.getElementById("magic-email").focus();
});

document.getElementById("signin-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.getElementById("signin-status");
  const email = event.target.email.value.trim();
  const password = event.target.password.value;
  if (!validEmail(email) || !password) {
    showStatus(status, "error", "Enter the email and password for your admin account.");
    return;
  }
  const button = event.target.querySelector("button");
  button.disabled = true;
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await enter(data.user);
  } catch (error) {
    showStatus(status, "error", error.message || "Could not sign in.");
  } finally {
    button.disabled = false;
  }
});

document.getElementById("forgot-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.getElementById("forgot-status");
  const email = event.target.email.value.trim();
  if (!validEmail(email)) {
    showStatus(status, "error", "Enter the email on the admin account.");
    return;
  }
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${location.origin}/admin/`,
  });
  if (error) showStatus(status, "error", error.message);
  else showStatus(status, "success", "If that email is an account, a reset link is on its way. Open it on this computer.");
});

document.getElementById("magic-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.getElementById("magic-status");
  const email = event.target.email.value.trim();
  if (!validEmail(email)) {
    showStatus(status, "error", "Enter the email on the admin account.");
    return;
  }
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${location.origin}/admin/` },
  });
  if (error) showStatus(status, "error", error.message);
  else showStatus(status, "success", "Check that inbox for a sign-in link. It expires quickly.");
});

document.getElementById("reset-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.getElementById("reset-status");
  const password = event.target.password.value;
  if (password.length < 8) {
    showStatus(status, "error", "Use at least 8 characters.");
    return;
  }
  const { data, error } = await supabase.auth.updateUser({ password });
  if (error) {
    showStatus(status, "error", error.message);
    return;
  }
  showStatus(status, "success", "Password saved.");
  await enter(data.user);
});

document.getElementById("dash-sign-out").addEventListener("click", async () => {
  if (supabase) await supabase.auth.signOut();
  location.href = "/admin/";
});

const params = new URLSearchParams(location.search);
const recovery = urlAuthType === "recovery" || urlAuthType === "invite";

if (demoRequested()) {
  preserveDemoLinks();
  greet(demoViewer());
  show("dashboard");
} else if (!supabase) {
  show("signin");
  showStatus(document.getElementById("signin-status"), "error", "Sign-in library failed to load.");
} else {

supabase.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") show("reset");
});

try {
  if (params.get("denied") === "1") {
    show("signin");
    showStatus(document.getElementById("signin-status"), "error", "That account does not have access to Milton Station.");
  } else if (recovery) {
    show("reset");
  } else {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) show("signin");
    else await enter(data.user);
  }
} catch (error) {
  show("signin");
  showStatus(document.getElementById("signin-status"), "error", "Could not reach sign-in. Try again in a moment.");
}
}

if (location.hash) {
  history.replaceState(null, "", `${location.pathname}${location.search}`);
}
