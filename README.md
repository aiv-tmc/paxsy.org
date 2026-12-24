# Paxsy website

```sh
npm install
npm start     # http://localhost:3000 (needs the OAuth keys from server/.env)
```

Community sign-in is only through GitHub, GitLab and Google: add their keys in `server/.env`.

Production: see DEPLOY.md (Hostinger and VPS), including the Google Search Console steps.
AI assistant: set `ANTHROPIC_API_KEY` in `server/.env`.
Screenshots: `assets/screenshots/1.png` to `3.png`.

Logo: replace `assets/brand/paxsy-logo.svg` and `paxsy-logo-light.svg`.
Documents: put Markdown files in `downloads/`.

Keys: copy `server/.env.example` to `server/.env`, paste the values there and restart. Never commit or share `.env`.
Deployment: see DEPLOY.md.

Installer: `install.sh` is served at /install.sh. Put release tarballs and their .sha256 files in `releases/` (see releases/README.txt).

## Publishing a new Paxsy release

1. Build the VS Code extension (`editors/vscode/package.sh`) and, if the compiler changed, the release tarball.
2. From this folder run:
   `node tools/release.mjs ../paxsy --version 1.0.5 --tarball ../paxsy-1.0.5.tar.gz`
   (`../paxsy` is your repository; the .vsix is found inside it, or pass `--vsix file`).
   It updates the four documents, LICENSE, the Vim files, the VS Code .vsix, the tarball with its checksums,
   the three SKILLS.zip archives, the version on the home page, version.json and sitemap.xml.
3. Edit the assistant skills in `skills/` when the language changes ({{VERSION}} is filled in automatically).
4. Upload the folder to the server and run `sudo systemctl restart paxsy` (the community search reads the documents at start).

Documents and downloads: see DOCUMENTS.md (the single list is docs.json). Publishing: see DEPLOY.md.
