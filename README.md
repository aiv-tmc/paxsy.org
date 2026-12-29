# Paxsy website

The public website, documentation portal and community platform for the Paxsy programming language.

## Runtime

- Node.js 22.5 or newer (22.x)
- Express 5
- MySQL 8 / InnoDB / `utf8mb4`
- Markdown rendering with GFM support and server-side HTML sanitization

## Public hosts

- `paxsy.org` — product website
- `docs.paxsy.org` — language and toolchain documentation
- `community.paxsy.org` — Markdown-first discussion forum

All three hosts are routed by the same Express application so that community authentication, sessions and uploads can be shared.

## Local setup

1. Install Node.js 22 and MySQL 8.
2. Create a database and user with access to that database.
3. Copy `server/.env.example` to `server/.env` and set `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` and `SESSION_SECRET`.
4. Install dependencies with `npm install`.
5. Run syntax checks with `npm run check`.
6. Start the server with `npm start`.

The application creates its MySQL schema during startup. The site listens on `PORT` (3000 locally if not provided by the host).

## Existing SQLite installation

If the live site still has a SQLite database, back it up and import it into the new MySQL database with:

```bash
SQLITE_SOURCE=/absolute/path/to/paxsy.sqlite npm run migrate:sqlite
```

The one-time importer uses Node 22's built-in `node:sqlite` module. User sessions are not migrated; users sign in again after the cutover. See [DEPLOY.md](DEPLOY.md) for the complete Hostinger and Cloudflare deployment procedure.

## Content accuracy

The homepage distinguishes current features from future goals. In particular, Recovery can restore embedded source from compatible Paxsy binaries and can reconstruct supported foreign binaries on a best-effort basis; it does not promise to recover arbitrary binaries. The current debugger is a host-native, backend-dependent debugger, not a universal isolated VM.

## Running the three hosts locally

Add these lines to `server/.env` (`lvh.me` and its subdomains resolve to `127.0.0.1`):

```dotenv
NODE_ENV=development
APP_BASE_URL=http://lvh.me:3000
DOCS_BASE_URL=http://docs.lvh.me:3000
COMMUNITY_BASE_URL=http://community.lvh.me:3000
SESSION_COOKIE_DOMAIN=.lvh.me
```

Then open `http://lvh.me:3000/`, `http://docs.lvh.me:3000/` and `http://community.lvh.me:3000/`. Links written as `https://…paxsy.org` still lead to the live site.

## Browser playground

The playground is on the main page. To enable execution, install `bubblewrap` and `prlimit`, put the Linux Paxsy executable at `runtime/paxsy`, make it executable, and restart the server. The runner is disabled until those requirements are met; it never falls back to running submitted code directly on the host.

## Where website files belong

| Content                                   | Directory / file                                            |
| ----------------------------------------- | ----------------------------------------------------------- |
| Main page and global design               | `index.html`, `global.css`, `global.js`                     |
| Brand logo, favicon and social preview    | `assets/brand/`                                             |
| Homepage screenshots                      | `assets/screenshots/` (`1.png`, `2.png`, `3.png`)           |
| Other website images                      | `assets/images/`                                            |
| Paxsy compiler for the browser playground | `runtime/paxsy` (server-side; never public)                 |
| Official documentation source files       | `downloads/` and their entries in `docs.json`               |
| Installer script                          | `install.sh` in the project root                            |
| Compiler release archives and checksums   | `releases/`                                                 |
| AI assistant skill sources                | `skills/`; downloadable archives are in `downloads/skills/` |
| VS Code and Vim editor support            | `downloads/vscode/` and `downloads/vim/`                    |

After updating documentation, update `docs.json` if needed and run `node tools/release.mjs <path-to-paxsy-repository> --version <version>` to refresh the downloadable references and skill packs. See `DEPLOY.md` for hosting and the isolated playground requirements.
