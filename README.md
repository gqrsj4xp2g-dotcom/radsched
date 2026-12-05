# RadScheduler

A radiology practice scheduler that runs as a single HTML file.

One page. One file. Real-time across devices, offline-capable, no build step.
Open `index.html` from any modern browser, sign in, schedule.

---

## What it does

- **Schedule DR + IR shifts** — daily, weekend, holiday call. Auto-assignment via greedy or min-cost-flow solver.
- **Manage physicians** — FTE, sub-specialty, site eligibility, custom rules, anchor sites, home/in-person preference.
- **Drive-time aware** — Google Maps round-trip times factor into auto-assignment so the closest physician fills the slot when fairness allows.
- **Live across devices** — Supabase Realtime keeps every laptop, phone, and iPad in sync. Multi-tab leader election ensures only one tab per browser holds the subscription.
- **Resilient** — server-scheduled daily practice snapshots, optimistic concurrency, JWT-expiry recovery, schema-versioned migrations, stale-save warnings, undo/redo.
- **Offline-capable** — service worker caches the shell; the most recent state is readable without network.

---

## Quick start (operator)

1. **Fork this repo** (or clone and re-host).
2. **Create a Supabase project** at [supabase.com](https://supabase.com). From _Project Settings → API_, copy the **Project URL** and **anon public key**.
3. **Install the database schema and edge functions.** Test the release migrations and apply the approved set to your Supabase project. Follow the [deployment guide](docs/DEPLOY.md#install-the-database-schema).
4. **Configure the clean shell.** Set the public project URL and anon key in the existing `_SUPABASE_URL` and `_SUPABASE_KEY` constants in the repository’s `index.html`. The app’s Save File download is a private practice backup.
5. **Deploy the site.**
   - **GitHub Pages**: push to `main`, enable Pages on the repo.
   - **Vercel**: connect the repo. The included configuration builds and serves `_site/`.
   - **Netlify / your own host**: run `bash tools/package-site.sh` and publish the contents of `_site/`.
6. **First admin** — see [docs/DEPLOY.md](docs/DEPLOY.md#first-admin) for the bootstrap steps that promote your account to `role: admin` in JWT `app_metadata`.

---

## Quick start (developer)

```bash
git clone https://github.com/your-fork/radsched
cd radsched
# No build step — just open it.
open index.html
```

Edit the matching file in `src/parts/` for a managed section, then run `bash tools/build-index.sh`. Other sections live in `index.html`. Run `bash tools/package-site.sh` to validate the public build. The optional disk watcher runs local checks when files change.

```bash
# Validate the inline JS parses cleanly:
./tools/parsecheck.sh

# Verify the module table-of-contents at the top of the script
# stays in sync with section banners:
./tools/check-toc.sh

# Optional: install the pre-commit hook (parses on every commit):
ln -s ../../tools/precommit.sh .git/hooks/pre-commit
chmod +x tools/precommit.sh
```

---

## Repository layout

```
.
├── index.html               # The app — single file, all HTML/CSS/JS inline
├── sw.js                    # Service worker for offline shell caching
├── manifest.webmanifest     # PWA manifest (installable on iOS/Android/desktop)
├── 404.html                 # SPA fallback that redirects to /
├── robots.txt               # Tells search engines not to index private practice data
├── icons/                   # App icons (favicon, PWA, Apple touch)
├── docs/
│   ├── ARCHITECTURE.md          # State, persistence, solver, sync layer (5-min summary)
│   ├── ARCHITECTURE-DEEPDIVE.md # Long-form companion — read when changing things
│   ├── DEPLOY.md                # Hosting, Supabase setup, bootstrap admin
│   ├── DESIGN.md                # Design philosophy & rationale
│   ├── CONTRIBUTING.md          # Branch + PR workflow + review checklist
│   ├── CODING-STYLE.md          # Conventions for the single-file codebase
│   ├── SECURITY.md              # Threat model, secrets, RLS, CSP
│   ├── TESTING.md               # Parse check, regression suite, smoke flows
│   ├── RELEASE.md               # Pre-flight, deploy, rollback
│   ├── OPERATIONS.md            # Day-2 runbook for ops/IT
│   ├── INCIDENT.md              # Incident response + kill switches
│   └── TROUBLESHOOTING.md       # First-aid for common problems
├── tools/
│   ├── parsecheck.sh            # Parse-check inline JS (CI + pre-commit)
│   ├── precommit.sh             # Git pre-commit hook
│   └── check-toc.sh             # Verify module TOC stays in sync
├── _headers                 # Netlify cache + security headers
├── vercel.json              # Vercel routing + headers
├── .github/workflows/
│   └── deploy.yml           # Auto-deploy to GitHub Pages on push
├── .git-autopush.sh         # macOS launchd-friendly disk-watch autopush
├── .gitignore
├── LICENSE                  # MIT
└── README.md                # this file
```

---

## Design

The product has one goal: a scheduler for a busy radiology practice should feel _calm_. Most of the day, you don't see the app doing anything — and that's the point. The interface gets out of the way.

A few principles, taken from the design tradition I admire:

- **Restraint over ornament.** Hairline dividers, generous whitespace, one accent color. Buttons that earn attention only when they need it.
- **Honest materials.** No fake glass, no skeuomorphism. Surfaces are flat with subtle shadows; type is the system stack so it inherits OS-grade rendering on every device.
- **Considered motion.** Every transition is 200ms with a single easing curve. Nothing bounces. Toasts slide in 4px from the right; cards fade in over 240ms.
- **Density that respects the work.** Schedules are dense by nature. The cells stay tight; the chrome around them stays loose. The eye moves to data, not borders.
- **Clarity at every scale.** Mobile drawer slides in cleanly, ESC closes it, body scroll locks. Touch targets are 40px minimum. Type scale steps by 1.125 from 11px caption to 15px body to 22px section title.

See [docs/DESIGN.md](docs/DESIGN.md) for the full rationale and the design tokens.

---

## Security

- **Supabase RLS** is the source of truth for who can read/write what. Client-side role checks are defense-in-depth.
- **Roles read from `app_metadata`** (admin-only managed) — never from `user_metadata` (user-editable). A user calling `supabase.auth.updateUser({data:{role:'admin'}})` cannot self-promote.
- **Content-Security-Policy** narrows script and connect sources to a known whitelist. `unsafe-inline` is currently required for the single-file architecture and is documented in the CSP comment.
- **XSS hardening** — every user-controlled field is escaped via `escHtml()` or rendered as `textContent`. Physician names, swap reasons, custom rule text, error messages, and chat content are all routed through the safe path.
- **Anon key is public-by-design** and embedded in the HTML. RLS gates every actual data operation.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#security) for full threat model.

---

## Resilience

The scheduler is the operational backbone of a radiology practice. Losing a month of assignments is not an option. The robustness work that backs that promise:

- **Daily backups** of each valid shared practice schedule, captured by PostgreSQL without a browser session.
- **Restore UI** in Settings → Backups & Restore. Backups are listed by date with one-click restore (validated payload + confirm-with-stats before commit).
- **Optimistic concurrency** on save — we probe `savedAt` before pushing, refuse to clobber if a peer has written, and re-pull + re-arm.
- **Save watchdog** — if a push hangs (captive portal, dead socket), a 30 s timer force-clears the lock so the queue keeps moving.
- **JWT expiry** is detected and triggers an explicit `refreshSession()`; if refresh fails, the user is asked to sign back in instead of silently retrying forever.
- **Self-lockout guard** — removing a physician linked to admin accounts is refused with a list of affected admins.
- **Stale-save banner** — if unsaved changes have been pending > 5 min without a successful push, a red toolbar pill flags it.
- **Multi-tab leader election** — one tab per browser holds the realtime subscription; followers receive updates via BroadcastChannel.
- **Schema versioning** with forward-only migrations.
- **Deep-clone on remote apply** for `driveTimes` (object graph could otherwise share refs with future remote payloads).
- **Core-arrays invariant** — every `_applyRemoteData` ends with a normalization pass that guarantees core arrays are arrays and core objects are objects, so 200+ unguarded `.filter()` callsites can stay terse.

---

## License

MIT. See [LICENSE](LICENSE).
