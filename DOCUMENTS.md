# Where the documents and downloadable files live

Edit the sources in your Paxsy repository, then run `node tools/release.mjs ../paxsy --version X.Y.Z` (see README.md). The script copies everything below into the right places. Never edit the generated files by hand.

## 1. The list of documents: `docs.json`
One entry per document: `slug` (the address `/docs/<slug>`), `file` (name inside `downloads/`), `title`, `short` (footer label), `kind`, and the switches `home` (block on the home page), `search` (used by community search), `skills` (copied into the SKILLS.zip archives).
Adding, renaming or removing a document = edit `docs.json` and run the release script. Everything else follows from it.

## 2. Files that are generated or copied by the release script
| Where | What | Source |
| --- | --- | --- |
| `downloads/*.md`, `downloads/LICENSE` | the documents and the license, shown at `/docs/<slug>` and offered for download | your repository (found by file name) |
| `downloads/vim/syntax/px.vim`, `downloads/vim/ftdetect/px.vim` | Vim files | `editors/vim/...` in your repository |
| `downloads/vscode/paxsy-language-<version>.vsix` and `paxsy-language.vsix` | VS Code extension | the newest `.vsix` in your repository, or `--vsix` |
| `downloads/skills/claude|gpt|grok/SKILLS.zip` | archives for the AI assistants | `skills/` (hand-written) plus the documents marked `skills` |
| `releases/paxsy.tar.gz`, `releases/paxsy-<version>.tar.gz`, `*.sha256` | what `install.sh` downloads | the tarball you pass with `--tarball` |
| `index.html` between `<!--docs-->` markers | the document blocks on the home page | `docs.json` |
| every page, between `<!--learn-->` markers | the "Learn" links in the footer | `docs.json` |
| `index.html`, `<!--v-->` markers, and `version.json` | the version shown on the site | `--version` |

## 3. Files you maintain by hand
| Where | What |
| --- | --- |
| `skills/claude/paxsy/SKILL.md` | the main file of the Claude skill |
| `skills/gpt/instructions.md`, `skills/grok/instructions.md` | instructions for ChatGPT and Grok projects |
| `skills/shared/syntax.md`, `patterns.md`, `pitfalls.md` | reference files included in all three archives |
| `install.sh` | the installer (served at `/install.sh`) |
| `assets/screenshots/` | banner (`1.png`-`3.png`) and VS Code (`vscode-1.png`-`vscode-3.png`) screenshots |
| `assets/brand/` | logo files and the sharing image `og.png` |

If you rename a document, also search the files in `skills/` for the old name: the text there mentions the documents by file name.

## 4. What happens automatically
- `/sitemap.xml` is built by the server from `docs.json` and the community posts.
- `/docs/<slug>` pages are rendered on the server from `downloads/`, with their own title and description.
- Community search reads the documents marked `search` when the server starts, so redeploy after changing them.
