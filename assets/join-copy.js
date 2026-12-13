/*
 * The words for becoming a member, in one place. Edit them here.
 * Elements marked data-copy="heading|support|cta|confirm" are filled from this object on every page.
 * The same words are written into the HTML as a fallback, so keep the two in step when you change them.
 * The words in the emails live in the app (lib/join/copy.ts in milton-station-app).
 */
window.MS_JOIN_COPY = {
  heading: "Get on Board",
  support: "A secure, local place for your packages, with people who look out for you.",
  cta: "Become a Member",
  confirm: "We\u2019ll confirm your account by email."
};
(function () {
  var copy = window.MS_JOIN_COPY;
  document.querySelectorAll("[data-copy]").forEach(function (node) {
    var text = copy[node.getAttribute("data-copy")];
    if (text) node.textContent = text;
  });
})();
