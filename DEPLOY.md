# Deploying Paxsy on Hostinger

This release uses **Node.js 22 + MySQL 8**. The three public hostnames use the same codebase and application logic:

- `https://paxsy.org` — main product website
- `https://docs.paxsy.org` — documentation portal
- `https://community.paxsy.org` — community and Markdown posts

The application selects the correct page from the request hostname. Hostinger's current Node.js Web App flow expects a subdomain to be created as its own website/app rather than as a folder. Deploy the same release three times (one Node.js app per hostname) and point all three instances at the same MySQL database and session secret. Only the community instance needs persistent upload storage.

## 1. Back up the current installation

Before changing the live application:

1. Download a complete copy of the current website files.
2. Back up the current SQLite database file, if the live installation still uses SQLite.
3. Back up the community uploads directory.
4. Keep these backups outside the directory that Hostinger replaces during deployment.
5. Do not delete the old app or database until the new deployment and data checks are complete.

**Important Hostinger cutover note:** Hostinger currently treats a Node.js Web App as a new website; an existing PHP/HTML or WordPress website cannot simply be converted in place. If `paxsy.org` is still attached to the old website type, plan the domain cutover after backups. When removing the old website, preserve its email service and verify that the MX records remain unchanged.

## 2. Create the MySQL database

In Hostinger hPanel, open **Websites → Manage site → Databases**:

1. Create a MySQL database, for example `paxsy`.
2. Create a database user and a strong password.
3. Grant that user access to the Paxsy database.
4. Copy the database host, database name, username and password from hPanel.
5. Do not expose MySQL to the public internet unless your hosting setup explicitly requires a remote connection. Prefer the host value shown by Hostinger.

When available, add the Hostinger MySQL database to each Node.js app from its **Databases → Hostinger MySQL** card; Hostinger can provide `DATABASE_URL` automatically. This project accepts either `DATABASE_URL` or the separate `DB_*` variables below. If you enter the connection manually, use `127.0.0.1` as the host (not `localhost`) for Hostinger's Node.js app runtime. The application creates and updates its tables on startup. Use MySQL 8.0 or a compatible managed MySQL release with InnoDB and `utf8mb4` support.

## 3. Configure the Node.js application

Create three Node.js Web Apps in hPanel, using the matching hostname for each app: `paxsy.org`, `docs.paxsy.org` and `community.paxsy.org`. Hostinger's current flow is **Websites → Add website → I need a new site → Web app**. For each app, upload the same Paxsy ZIP (or connect the same Git repository), select **Node.js 22.x**, choose the Express/Other backend preset if prompted, use `npm install` as the install command and `npm start` as the start command. The package start script runs `server/app.js`.

Configure the same shared settings in all three app environments: `APP_BASE_URL`, `DOCS_BASE_URL`, `COMMUNITY_BASE_URL`, `SESSION_SECRET`, `SESSION_COOKIE_DOMAIN`, and the same MySQL connection. Use `NODE_ENV=production` and `TRUST_PROXY=1`. Keep `UPLOAD_DIR` persistent on the community app; the main and docs apps do not accept community uploads.

Set the variables in each app’s **Environment variables** panel in hPanel. For local development, copy `server/.env.example` to `server/.env`. Never commit `.env` to Git or include it in a public ZIP.

Required settings (choose either the Hostinger-provided `DATABASE_URL` or the separate `DB_*` values):

```dotenv
NODE_ENV=production
APP_BASE_URL=https://paxsy.org
DOCS_BASE_URL=https://docs.paxsy.org
COMMUNITY_BASE_URL=https://community.paxsy.org
TRUST_PROXY=1
# Option A: use this if Hostinger provides it automatically.
# DATABASE_URL=mysql://DATABASE_USER:STRONG_PASSWORD@127.0.0.1:3306/DATABASE_NAME

# Option B: manual connection settings.
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=DATABASE_NAME
DB_USER=DATABASE_USER
DB_PASSWORD=STRONG_DATABASE_PASSWORD
SESSION_SECRET=LONG_RANDOM_SECRET
SESSION_COOKIE_DOMAIN=.paxsy.org
UPLOAD_DIR=/home/USERNAME/paxsy-data/uploads
```

Generate the session secret on your local machine:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Create the persistent upload directory before starting the application. It must not be inside a deployment folder that Hostinger clears on redeploy.

Do not hardcode `PORT` in production. Hostinger assigns it to the Node.js application.

## 4. Import the old SQLite community data (only if needed)

If the current live site has a SQLite database, migrate it before switching traffic:

1. Put a copy of the old `.sqlite` file somewhere private on the server.
2. Set `SQLITE_SOURCE` to its absolute path for the one-time migration command.
3. Make sure `DB_*` values point to the newly created MySQL database.
4. Run from SSH/terminal in the app environment:

```bash
SQLITE_SOURCE=/absolute/private/path/paxsy.sqlite npm run migrate:sqlite
```

The importer copies users, provider identities, posts, ratings, moderation audit entries, reports, upload metadata and votes. It does not copy image files: restore the old uploads directory into the new community app’s persistent `UPLOAD_DIR` as a separate file-copy step. Session rows are intentionally not copied; all users will sign in again. The importer is safe to re-run for rows already present because it uses `INSERT IGNORE`.

Keep the original SQLite backup until you have checked account counts, recent posts, comments, reports and image links on the new installation. Do not point the running application back at the SQLite file; runtime storage is MySQL only.

## 5. Connect the three hostnames

Hostinger's current Node.js Web App flow deploys a subdomain as its own website/app, not as a folder under the main site. Create `docs.paxsy.org` and `community.paxsy.org` as subdomains/websites in Hostinger, then assign each hostname to its matching Node.js Web App.

If DNS is managed by Cloudflare:

1. Open **Cloudflare → DNS → Records** for `paxsy.org`.
2. Create the `docs` and `community` records using the exact A/CNAME target Hostinger provides for each subdomain. Do not guess an IP address.
3. Keep records DNS-only while validating the origin if proxying causes certificate or redirect issues.
4. Enable SSL for all three hostnames in Hostinger.
5. After valid origin certificates are installed, set Cloudflare SSL/TLS mode to **Full (strict)** and enable proxying if desired.

All three app instances must use the same MySQL database and `SESSION_SECRET` so the community login works across the main-domain OAuth callback. Set `SESSION_COOKIE_DOMAIN=.paxsy.org` on every instance to share the login cookie. The community app stores uploaded images in its own persistent `UPLOAD_DIR`; only that app serves those images, so the main and docs app instances do not need to share the upload filesystem.

DNS and SSL changes can take time to propagate. Test each hostname separately after Hostinger reports the domain and SSL configuration as active.

Things to check:

- Each Node.js app counts as one website, so the hosting plan must allow at least three.
- A redeploy updates one app only. After changing the code, redeploy all three (connecting the same Git repository to all of them does this automatically).
- Environment variables are set per app. `SESSION_SECRET`, the database settings and the three `*_BASE_URL` values must be identical.
- Idle apps are stopped and started again on the next request, so the first visit after a pause can be slower.

## 6. OAuth callback URLs

Update each configured OAuth application to use the main domain as its callback host:

- GitHub: `https://paxsy.org/auth/github/callback`
- GitLab: `https://paxsy.org/auth/gitlab/callback`
- Google: `https://paxsy.org/auth/google/callback`
- LinkedIn: `https://paxsy.org/auth/linkedin/callback`
- Microsoft: `https://paxsy.org/auth/microsoft/callback`
- Apple: `https://paxsy.org/auth/apple/callback`

The session cookie is shared across `*.paxsy.org`, so a user can sign in from the community subdomain and return there after the provider redirects to the main domain.

## 7. First administrator

After the new application is live, sign in once with the account that should become the administrator. Find that user's ID in the `users` table, then set `BOOTSTRAP_ADMIN_USER_ID` in `server/.env` and restart the app. Remove the variable after the role has been assigned.

Alternatively, use the helper:

```bash
node server/scripts-promote-admin.js github YOUR_PROVIDER_USER_ID admin
```

## 8. Verify the deployment

Open these URLs:

- `https://paxsy.org/`
- `https://docs.paxsy.org/`
- `https://docs.paxsy.org/language-specification`
- `https://community.paxsy.org/`
- `https://community.paxsy.org/new`
- `https://paxsy.org/healthz`
- `https://paxsy.org/robots.txt`
- `https://docs.paxsy.org/sitemap.xml`
- `https://community.paxsy.org/sitemap.xml`

The health endpoint should return JSON with `ok: true` and `database: "mysql"`. Also test sign-in, creating a Markdown post, previewing a fenced code block and table, editing a post, uploading an image (which is inserted as Markdown), commenting, voting and moderator actions.

## 9. Backups and recovery

For production reliability:

- Schedule daily MySQL backups and retain multiple generations.
- Back up the persistent uploads directory with the database.
- Test restoring a backup to a separate database at least once before relying on it.
- Monitor the Node.js app logs and `/healthz`.
- Keep `server/.env`, database credentials and OAuth secrets private.
- Do not delete the previous release until the new app has passed the verification checklist.

A database backup without its corresponding uploads backup is incomplete for community image content.


## Official Hostinger references

- [Deploy a Node.js app](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/)
- [Select the Node.js version](https://www.hostinger.com/support/how-to-select-the-node-js-version-for-your-application/)
- [Connect a Hostinger MySQL database to Node.js](https://www.hostinger.com/support/connecting-a-hostinger-mysql-database-to-a-node-js-application/)

## 7. Browser playground runtime

The homepage playground runs only when a Linux Paxsy binary and an OS-level sandbox are available. Place the executable at `runtime/paxsy` (or set `PAXSY_BIN` to another server-side path), then make it executable with `chmod 755 runtime/paxsy`. Keep any compiler support files beside it. Do not place the executable in `assets/`, `downloads/` or another public static directory.

The runner requires `bubblewrap` (`bwrap`) and `prlimit`. It uses a network-isolated mount namespace, a temporary project directory, read-only system mounts, process/memory/file-size limits, a short timeout and output limits. If the hosting provider does not allow user namespaces or does not provide `bwrap`, the playground returns an unavailable message and does not execute submitted code on the application host. Do not disable the sandbox to make it work on shared hosting; use a separate isolated Linux runner host/container instead.

Set `PAXSY_BIN=runtime/paxsy` in the app environment if you want to make the binary location explicit.
