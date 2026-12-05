# Deploy

Three things to set up: Supabase (the database), the host (where
`index.html` lives), and one bootstrap admin so somebody can sign in
with privileges.

---

## 1. Supabase

### Create the project

[supabase.com](https://supabase.com) → **New project**. Pick the closest
region. Save the project URL and the **anon (public) key**.

Before inviting real users, open **Authentication → Security** and enable
leaked-password protection. This dashboard setting is not exposed to the
public browser client, so treat it as a required manual go-live check.

### Install the database schema

Use the `supabase/migrations/` directory from the release checkout. Run
`bash tools/test-database.sh` with Docker and the Supabase CLI to replay the
migration history and run the database tests in a disposable local project.

Before changing a hosted project, verify a recoverable backup and link the
intended project with `supabase link --project-ref <project-ref>`. Review
`supabase migration list --linked` and `supabase db push --linked --dry-run`.
Apply the reviewed pending migrations from that same checkout with
`supabase db push --linked`.

**rs-v150 upgrade.** The December 5 patch-save migration
`20261205000000_rs_patch_practice_cas.sql` requires separate owner approval.
When it is still pending and unapproved, leave that file out of a disposable
release checkout before the linked dry run and push. The app continues to
use full saves. After the approved schema changes, deploy `admin-ops`,
`send-notification`, `pacs-ingest`, and the complete `widget-data` directory
including `projection.ts`. Then publish the tested web package from `_site/`. Owners of
older pending shift transfers that lack an exact assignment must verify the
intended shift and resubmit the request.

### Deploy the edge functions

Core edge functions are required for admin operations the client can't do
directly (writing to `app_metadata`, destructive restores, and other
service-role actions require server-side enforcement):

#### `create-user`

Creates a new auth user, sets `app_metadata.role` and `practiceId`,
returns the new user's ID. The client UI invokes this from
**User Management → Add User**. The function verifies the caller's
`app_metadata.role` and requires an `aal2` MFA session.

```bash
supabase functions deploy create-user --no-verify-jwt
```

#### `admin-ops`

Runs destructive administrator actions with the service role key. Today it
handles backup restores by validating the backup payload, writing the active
practice row, and recording audit + telemetry evidence. The function verifies
the caller's `app_metadata.role`, requires `aal2`, and blocks admins from
restoring another practice unless they are superusers.

```bash
supabase functions deploy admin-ops --no-verify-jwt
```

The function sources live under `supabase/functions/`; the app's setup
panels load those repo files so copied source cannot drift from the deployed
source.

#### `send-notification` (optional)

If you want email notifications (chat mentions, swap responses, holiday
assignments), wire `send-notification` to a transactional provider like
Resend. Without it, the in-app notifications still work — just no email.

```bash
supabase functions deploy send-notification --no-verify-jwt
supabase secrets set RESEND_API_KEY=re_xxx
supabase secrets set RESEND_FROM_EMAIL='RadScheduler <noreply@your-domain>'
supabase secrets set RS_CRON_SECRET='generate-a-long-random-string'
```

The function performs its own auth checks. Regular notification requests
still require a signed-in user's JWT; the `RS_CRON_SECRET` path exists
only for scheduled digest fanout.

### First admin

Sign up via the auth screen with whatever email you want as your admin
account. Then in the Supabase dashboard:

```sql
UPDATE auth.users
   SET raw_app_meta_data = raw_app_meta_data || '{"role":"admin","practiceId":"main"}'::jsonb
 WHERE email = 'your.email@example.com';
```

Sign out and back in — the new JWT will have the admin claim and you'll
see the full admin UI.

Before production use, run the launch checklist in [GO-LIVE.md](GO-LIVE.md).

---

## 2. Hosting

### GitHub Pages (cheapest, recommended)

1. Push this repo to GitHub.
2. **Settings → Pages → Source → GitHub Actions**.
3. The included `.github/workflows/deploy.yml` validates the inline JS
   parses, then deploys on every push to `main`. The first deploy may
   take a minute; subsequent ones are seconds.
4. The site will be at `https://<user>.github.io/<repo>/`. To use a
   custom domain (e.g. `radsched.org`), enter it under **Settings → Pages →
   Custom domain** and configure DNS:

   ```
   A    @     185.199.108.153
   A    @     185.199.109.153
   A    @     185.199.110.153
   A    @     185.199.111.153
   CNAME www  <user>.github.io
   ```

### Vercel

1. Connect the repo. The included `vercel.json` runs `bash tools/package-site.sh`
   and serves the verified `_site/` directory.
2. The configuration applies cache and security headers and serves the
   app shell for extensionless navigation routes.
3. Custom domain: **Settings → Domains → Add**.

### Netlify

Set the build command to `bash tools/package-site.sh` and the publish
directory to `_site`. The package includes Netlify’s `_headers` file.

### Self-host

Run `bash tools/package-site.sh` and copy the contents of `_site/` to the
static host. Apply the response headers from `_headers` in the host configuration.

---

## 3. Autopush from local disk to GitHub <a id="autopush"></a>

Optional. The watcher runs the local release checks when files change. It does
not commit or push; production publishing requires an intentional reviewed
commit/PR:

```bash
brew install fswatch
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.radscheduler.autopush.plist
```

Logs go to `~/Library/Logs/rs-autopush.{log,err}`. The script's
single-instance lock is PID-file based (macOS doesn't ship `flock`).

---

## 4. Service worker

The service worker (`sw.js`) is included at the repo root. On first
visit after deploy, the browser registers it automatically and the
shell becomes available offline. The Settings → Offline support card
shows current registration state and lets admins force-unregister or
re-check.

Service workers require **HTTPS** (or localhost). They are silently
disabled when the page is loaded from `file://`.

---

## Operational notes

- **Save indicator** in the toolbar shows sync state. `✓ Synced` after a
  successful push, `⏳ Saving…` during, `⚠ Sync failing` after several
  consecutive errors.
- **Stale-save badge** appears red if nothing has synced in 5 minutes —
  clicking it forces a retry.
- **Backups** run automatically once per day. Browse and restore from
  Settings → Backups & Restore.
- **Cmd/Ctrl+S** forces an immediate save anywhere in the app.
- **Cmd/Ctrl+Z** / **Cmd/Ctrl+Shift+Z** are global undo/redo.
- **ESC** closes the mobile drawer or any open modal.
