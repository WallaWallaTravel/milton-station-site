# milton-station-site
Milton Station LLC website

The public site is static HTML. Staff tools live at `/admin/` and use the shared Supabase project. The member sign-up form at /sign-up/ posts to the Milton Station app (app.miltonstation.com/api/join), where the owner approves each request. The heading, line and button wording is in assets/join-copy.js. Setup, secrets, and the owner-seed SQL are in [docs/admin-setup.md](docs/admin-setup.md).
