# Paxsy playground runtime

Place the Linux x86-64 Paxsy executable here as `runtime/paxsy` and make it executable:

```bash
chmod 755 runtime/paxsy
```

The server expects `PAXSY_BIN=runtime/paxsy` by default. If the compiler distribution requires adjacent runtime or standard-library files, keep them beside the executable in this directory. The playground invokes `paxsy build` and then `paxsy run` in a temporary project.

The public runner requires Linux `bubblewrap` (`bwrap`) and `prlimit`. It refuses to run code when the sandbox tools or compiler are missing; it does not fall back to executing submitted code directly on the web server. The sandbox disables network access, exposes system files read-only, limits process resources and deletes each temporary workspace after the run.

Do not put the compiler in `public/`, `assets/` or `downloads/`. This directory is server-side only and is not served as static content.

On Ubuntu/Debian local development, install the sandbox tools with:

```bash
sudo apt install bubblewrap util-linux
```

Some shared hosting providers block the Linux namespaces bubblewrap needs. In that case the site UI still loads, but execution remains disabled until the runner is moved to a compatible isolated Linux host.
