# Publishing and updating the website on Hostinger

The site is a Node.js application (Express + SQLite). Menu names in hPanel change from time to time; if a name below differs a little, look for the closest one.

## What you need before you start
- A Hostinger plan that supports **Node.js web apps**: Business Web Hosting or a Cloud plan. When you press *Websites > Add website* you must see an option for a **Node.js app**. If you do not, upgrade the plan or use the VPS route at the end.
- The domain `paxsy.org` (bought at Hostinger or elsewhere).
- Your filled `server/.env` file (keys for GitHub, GitLab, Google, Anthropic).
- **Node.js 22 or 24.** The database library needs Node 22 or newer; Node 20 fails during installation.

---------------------------------------------------------------------

## Part 1. First publication

### Step 1. Prepare the archive
The archive must contain `package.json` **at its top level** (not inside an extra folder), and must not contain `node_modules`, `.git`, `server/data` or your `.env`.

```sh
cd paxsy-website-final
zip -r ../paxsy.zip . -x "node_modules/*" ".git/*" "server/data/*" "server/.env"
```
On Windows: open the project folder, select everything inside it except `node_modules`, `.git` and `server/.env`, and use "Send to > Compressed folder". Open the zip and check that `package.json` is visible immediately.

### Step 2. A folder for the data that must survive updates
Posts, accounts and uploaded images live in files. Hostinger keeps every deployment in its own folder, so files stored inside the application folder can disappear on update. Keep them outside:
1. hPanel > Websites > your hosting > **File Manager**.
2. In the home folder (the one that contains `domains`) create a folder `paxsy-data`.
3. Note its full path. It looks like `/home/u123456789/paxsy-data`. The address bar of File Manager shows it.

### Step 3. Create the application
1. hPanel > **Websites > Add website > Node.js app** (Web App).
2. Choose **Upload your website files** and select `paxsy.zip`. (To use GitHub instead, see Part 2, option B.)
3. Settings:
   - Framework: **Other**
   - Node.js version: **22** (or 24)
   - Package manager: npm
   - Root directory: leave as is
   - Build command: leave empty, or `npm install` if the form requires something
   - Entry file / start: **`server/app.js`** (it must end in `.js`)
4. Choose the domain `paxsy.org`.

### Step 4. Environment variables (this replaces the `.env` file)
In the same form, or later under the app's **Environment variables**:
1. Press **Import .env** and choose your filled `server/.env`.
2. **Delete the `PORT` variable** if it was imported: Hostinger assigns the port itself.
3. Add two variables with the path from step 2:
   `DATABASE_PATH=/home/u123456789/paxsy-data/paxsy.sqlite`
   `UPLOAD_DIR=/home/u123456789/paxsy-data/uploads`
4. Check the values that must be exactly like this: `NODE_ENV=production`, `APP_BASE_URL=https://paxsy.org`, `TRUST_PROXY=1`.

### Step 5. Deploy and check the log
Press **Deploy**. Open the build log: it must end without errors, and the runtime log must contain `Paxsy website listening`. If the build fails on `better-sqlite3`, the Node version is below 22.

### Step 6. HTTPS and the domain
1. hPanel > **Security > SSL**: make sure the certificate for `paxsy.org` is active, then switch on **Force HTTPS**.
2. If the domain is registered elsewhere, point its nameservers to Hostinger's, or create the DNS records that hPanel shows for the app.
3. Sign-in does not work without HTTPS: the session cookie is secure-only.

### Step 7. OAuth callbacks
In each provider the callback (redirect) address must be exactly:
- GitHub: `https://paxsy.org/auth/github/callback`
- GitLab: `https://paxsy.org/auth/gitlab/callback`
- Google: `https://paxsy.org/auth/google/callback`

### Step 8. Check the site
Open `https://paxsy.org/`, `/community/`, `/docs/language-specification`, `/install.sh`, `/sitemap.xml`. Sign in with each provider. Create a test post with a picture.

### Step 9. Make yourself administrator
1. Sign in, then open `https://paxsy.org/account/`: the page shows **Account ID**.
2. Add the variable `BOOTSTRAP_ADMIN_USER_ID` with that value and redeploy (or restart) the app.
3. The footer now shows **Moderation**.

### Step 10. Prove that data survives an update (do this before announcing the site)
Make a post with an image, redeploy the app (Part 2), and confirm that the post and the image are still there. If they are gone, `DATABASE_PATH` or `UPLOAD_DIR` points inside the application folder: fix them.

---------------------------------------------------------------------

## Part 2. Updating the site

### A document, skill or version update
1. On your computer, in the site folder: `node tools/release.mjs ../paxsy --version 1.0.5 --tarball ../paxsy-1.0.5.tar.gz` (see README.md and DOCUMENTS.md).
2. Redeploy as below.

### Option A. Upload a new archive
1. Make the archive again (Step 1).
2. hPanel > your app > **Upload new files** (or **Redeploy** with a new archive). Environment variables and the data folder stay as they are.
3. Wait for the deployment, then check the runtime log and open the site.

### Option B. GitHub (recommended: no zip files)
1. Create a **private** GitHub repository and push the site folder to it. `.gitignore` already keeps `.env`, `node_modules` and data out.
2. When creating the app choose **Import Git repository**, authorize GitHub and select the repository and branch. Settings are the same as in Step 3.
3. From then on: commit and push, then press **Redeploy** (or enable automatic deployment on push if your plan offers it).

### If something goes wrong
Hostinger keeps the previous deployments. Open the app's deployments list and **roll back** to the last working one. Data is unaffected because it lives in `paxsy-data`.

---------------------------------------------------------------------

## Backups
Once a week download from File Manager the whole `paxsy-data` folder (`paxsy.sqlite` and `uploads/`). Do it before big updates too.

## Problems and fixes
| Symptom | Cause and fix |
| --- | --- |
| Build fails, `gyp` or `better-sqlite3` in the log | Node version below 22: set 22 or 24 and redeploy. Also make sure the archive has **no `package-lock.json`** (delete it if present) and keeps the `.npmrc` file. |
| 502 / the site does not start | Read the runtime log. Remove the `PORT` variable. Check that the entry file is `server/app.js`. |
| Sign-in returns to the login page or says "redirect_uri_mismatch" | The callback address in the provider differs from Step 7, or Force HTTPS is off. |
| Posts or images vanish after an update | `DATABASE_PATH` / `UPLOAD_DIR` are inside the app folder. Move them to `paxsy-data` (Step 4). |
| "The assistant" or image checks do nothing | `ANTHROPIC_API_KEY` is missing or has no credit. Posts then pass without the automatic check. |
| Changed a document but search shows the old text | Community search reads the documents at start: redeploy or restart. |

## If your plan has no Node.js apps: VPS (Ubuntu)
```sh
sudo apt update && sudo apt install -y nodejs npm build-essential python3 caddy   # Node must be 22 or newer
sudo mkdir -p /var/www/paxsy && cd /var/www/paxsy      # upload and unzip the project here
sudo npm install --omit=dev
sudo cp /path/to/your/.env server/.env && sudo chmod 600 server/.env
sudo mkdir -p /var/lib/paxsy && sudo chown -R www-data:www-data /var/www/paxsy /var/lib/paxsy
```
Add `DATABASE_PATH=/var/lib/paxsy/paxsy.sqlite` and `UPLOAD_DIR=/var/lib/paxsy/uploads` to `server/.env`. `/etc/systemd/system/paxsy.service`:
```
[Unit]
Description=Paxsy website
After=network.target
[Service]
WorkingDirectory=/var/www/paxsy
ExecStart=/usr/bin/node server/app.js
Restart=always
User=www-data
[Install]
WantedBy=multi-user.target
```
`sudo systemctl enable --now paxsy`, then in `/etc/caddy/Caddyfile`: `paxsy.org, www.paxsy.org { reverse_proxy 127.0.0.1:3000 }` and `sudo systemctl reload caddy`. Update: upload the files, `npm install --omit=dev`, `sudo systemctl restart paxsy`.

---------------------------------------------------------------------

## Google Search
1. https://search.google.com/search-console > Add property > **Domain** > `paxsy.org`. Add the TXT record that Google shows (hPanel > Domains > DNS zone > add a TXT record, name `@`). Press Verify (can take hours).
2. Sitemaps > enter `sitemap.xml` > Submit. The server builds it, including every community post.
3. URL inspection > paste `https://paxsy.org/` > **Request indexing**. Repeat for `/community/` and the `/docs/...` pages.
4. After changing titles, descriptions or texts repeat step 3 for the changed pages. Google updates the snippet in days or weeks; it cannot be forced.
5. Later look at: Pages (what is indexed), Performance (queries, clicks), Enhancements (structured data errors).
