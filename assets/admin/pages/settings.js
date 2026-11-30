import { createApi, demoRequested, mountShell, requireAdmin, showStatus, supabase } from "../client.js";
import { mountSignature } from "../signature.js";

const businessForm = document.getElementById("business-form");
const profileForm = document.getElementById("profile-form");
const signature = mountSignature(document.getElementById("signature"), {
  getName: () => profileForm.display_name.value,
});

function fillBusiness(settings) {
  businessForm.purchaser_name.value = settings.purchaser_name || "";
  businessForm.registry_number.value = settings.registry_number || "";
  businessForm.address.value = settings.address || "";
  businessForm.phone.value = settings.phone || "";
  businessForm.property_sold.value = settings.property_sold || "";
  businessForm.default_goods_description.value = settings.default_goods_description || "";
  const choice = settings.only_oregon_location === false ? "no" : "yes";
  businessForm.querySelector(`[name="only_oregon_location"][value="${choice}"]`).checked = true;
}

const ctx = await requireAdmin({ roles: ["owner", "admin"] });
if (!ctx) {
  /* redirected */
} else {
  await mountShell("settings", ctx.admin);
  const api = createApi(ctx);
  try {
    fillBusiness(await api.getSettings());
    profileForm.display_name.value = ctx.admin.display_name || "";
    profileForm.title.value = ctx.admin.title || "";
    if (ctx.admin.signature_png) signature.setSaved(ctx.admin.signature_png, ctx.admin.signature_kind);
    else signature.refreshTyped();
  } catch (error) {
    showStatus(document.getElementById("business-status"), "error", error.message);
  }

  businessForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const status = document.getElementById("business-status");
    const button = businessForm.querySelector("button");
    button.disabled = true;
    try {
      const saved = await api.saveSettings({
        purchaser_name: businessForm.purchaser_name.value.trim(),
        registry_number: businessForm.registry_number.value.trim(),
        address: businessForm.address.value.trim(),
        phone: businessForm.phone.value.trim(),
        only_oregon_location: businessForm.only_oregon_location.value !== "no",
        property_sold: businessForm.property_sold.value.trim(),
        default_goods_description: businessForm.default_goods_description.value.trim(),
      });
      fillBusiness(saved);
      showStatus(status, "success", "Business details saved. New certificates will use them.");
    } catch (error) {
      showStatus(status, "error", error.message);
    } finally {
      button.disabled = false;
    }
  });

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const status = document.getElementById("profile-status");
    const button = profileForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const ink = await signature.pngBytes();
      const patch = {
        display_name: profileForm.display_name.value.trim(),
        title: profileForm.title.value.trim(),
      };
      if (ink) {
        if (ink.dataUrl.length > 500000) throw new Error("That signature image is too large.");
        patch.signature_png = ink.dataUrl;
        patch.signature_kind = ink.kind;
      }
      const saved = await api.saveProfile(patch);
      if (saved.signature_png) signature.setSaved(saved.signature_png);
      showStatus(status, "success", "Your name and signature are saved.");
    } catch (error) {
      showStatus(status, "error", error.message);
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById("password-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const status = document.getElementById("password-status");
    const password = event.target.password.value;
    if (password.length < 8) {
      showStatus(status, "error", "Use at least 8 characters.");
      return;
    }
    if (demoRequested()) {
      showStatus(status, "success", "Preview only — the password was not changed.");
      event.target.reset();
      return;
    }
    const { error } = await supabase.auth.updateUser({ password });
    if (error) showStatus(status, "error", error.message);
    else {
      event.target.reset();
      showStatus(status, "success", "Password updated.");
    }
  });
}
