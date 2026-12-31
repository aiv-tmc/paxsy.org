'use strict';
// Browser playground: builds and runs submitted code inside a bubblewrap sandbox.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const { csrfSync } = require('csrf-sync');

const ROOT = path.resolve(__dirname, '../..');
const { csrfSynchronisedProtection: csrf } = csrfSync({
  getTokenFromRequest: (req) => req.headers['x-csrf-token'],
});
const MAX_SOURCE = 12 * 1024;
const MAX_OUTPUT = 32 * 1024;
const RUN_TIMEOUT_MS = 12_000;
let runningJobs = 0;

function runSandbox(binary, runtimeDir, workspace, args, input = '') {
  return new Promise((resolve, reject) => {
    const mounts = [
      '--unshare-all',
      '--clearenv',
      '--die-with-parent',
      '--new-session',
      '--ro-bind',
      '/usr',
      '/usr',
      '--ro-bind',
      '/bin',
      '/bin',
      '--ro-bind',
      runtimeDir,
      '/opt/paxsy',
      '--dev',
      '/dev',
      '--proc',
      '/proc',
      '--size',
      '67108864', // 64 MB cap for /tmp
      '--tmpfs',
      '/tmp',
      '--bind',
      workspace,
      '/workspace',
      '--chdir',
      '/workspace',
      '--setenv',
      'HOME',
      '/tmp',
      '--setenv',
      'TMPDIR',
      '/tmp',
      '--setenv',
      'PATH',
      '/opt/paxsy:/usr/bin:/bin',
      '--setenv',
      'LANG',
      'C.UTF-8',
      '--',
      `/opt/paxsy/${path.basename(binary)}`,
      ...args,
    ];
    // Read-only system libraries needed by dynamically linked Linux binaries.
    for (const dir of ['/lib', '/lib64']) {
      if (fs.existsSync(dir)) mounts.splice(mounts.indexOf('--dev'), 0, '--ro-bind', dir, dir);
    }
    if (fs.existsSync('/etc/ld.so.cache'))
      mounts.splice(mounts.indexOf('--dev'), 0, '--ro-bind', '/etc/ld.so.cache', '/etc/ld.so.cache');
    if (fs.existsSync('/etc/ssl/certs'))
      mounts.splice(mounts.indexOf('--dev'), 0, '--ro-bind', '/etc/ssl/certs', '/etc/ssl/certs');
    for (const file of ['/etc/passwd', '/etc/group', '/etc/nsswitch.conf']) {
      if (fs.existsSync(file)) mounts.splice(mounts.indexOf('--dev'), 0, '--ro-bind', file, file);
    }

    const child = spawn(
      'prlimit',
      [
        '--cpu=10',
        '--as=536870912',
        '--nproc=64',
        '--nofile=64',
        '--fsize=16777216',
        '--',
        'bwrap',
        ...mounts,
      ],
      { cwd: workspace, stdio: ['pipe', 'pipe', 'pipe'], detached: true, env: { PATH: '/usr/bin:/bin' } },
    );
    child.stdin.on('error', () => {}); // the program may exit without reading
    child.stdin.end(input);
    let output = '',
      truncated = false,
      settled = false;
    const append = (chunk) => {
      if (output.length < MAX_OUTPUT) output += chunk.toString('utf8').slice(0, MAX_OUTPUT - output.length);
      if (output.length >= MAX_OUTPUT) truncated = true;
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const timer = setTimeout(() => {
      if (settled) return;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {}
      finish(null, { code: 124, output: `${output}\nExecution stopped: time limit reached.` });
    }, RUN_TIMEOUT_MS);
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (truncated && result) result.output += '\n[Output truncated]';
      error ? reject(error) : resolve(result);
    };
    child.on('error', (error) => finish(error));
    child.on('close', (code, signal) => finish(null, { code: code ?? 1, signal, output }));
  });
}

// True when the sandbox tools and the compiler are all present on this host.
function runnerAvailable() {
  const executable = (file) => {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  return (
    ['/usr/bin/bwrap', '/bin/bwrap'].some(executable) &&
    ['/usr/bin/prlimit', '/bin/prlimit'].some(executable) &&
    executable(path.resolve(ROOT, process.env.PAXSY_BIN || 'runtime/paxsy'))
  );
}

module.exports = (app) => {
  app.get('/api/console/status', (req, res) => res.json({ available: runnerAvailable() }));

  app.post(
    '/api/console/run',
    rateLimit({ windowMs: 5 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false }),
    csrf,
    async (req, res) => {
      const source = req.body?.source;
      const input = typeof req.body?.input === 'string' ? req.body.input.slice(0, 4000).replace(/\n?$/, '\n') : '';
      if (typeof source !== 'string' || !source.trim())
        return res.status(400).json({ error: 'Write a Paxsy program first.' });
      if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE)
        return res.status(413).json({ error: 'The program is too large. Limit: 12 KB.' });

      const hasExecutable = (candidates) =>
        candidates.some((candidate) => {
          try {
            fs.accessSync(candidate, fs.constants.X_OK);
            return true;
          } catch {
            return false;
          }
        });
      if (
        !hasExecutable(['/usr/bin/bwrap', '/bin/bwrap']) ||
        !hasExecutable(['/usr/bin/prlimit', '/bin/prlimit'])
      ) {
        return res.status(503).json({
          error:
            'The isolated runner is not available on this host. It requires bubblewrap (bwrap) and prlimit; code execution is disabled without them.',
        });
      }
      if (runningJobs >= 2)
        return res.status(429).json({ error: 'The playground is busy. Please try again in a moment.' });
      const configured = process.env.PAXSY_BIN || 'runtime/paxsy';
      const binary = path.resolve(ROOT, configured);
      let realBinary;
      try {
        realBinary = fs.realpathSync(binary);
        fs.accessSync(realBinary, fs.constants.X_OK);
      } catch {
        return res.status(503).json({
          error: 'The Paxsy binary is not installed yet. Add it to runtime/paxsy and restart the server.',
        });
      }
      const runtimeDir = path.dirname(realBinary);
      let tempRoot = os.tmpdir();
      try {
        fs.accessSync('/dev/shm', fs.constants.W_OK);
        tempRoot = '/dev/shm';
      } catch {}
      const workspace = await fs.promises.mkdtemp(path.join(tempRoot, 'paxsy-play-'));
      runningJobs++;
      try {
        await fs.promises.mkdir(path.join(workspace, 'src'), { recursive: true });
        await fs.promises.writeFile(path.join(workspace, 'src', 'main.px'), source, { mode: 0o600 });
        await fs.promises.writeFile(
          path.join(workspace, 'playground.toml'),
          [
            '[project]',
            'name = "playground"',
            'version = "0.1.0"',
            '',
            '[build]',
            'target = "elf"',
            'optimization = 2',
            'output = "build/playground"',
            '',
            '[source]',
            'recursive = false',
            '',
          ].join('\n'),
          { mode: 0o600 },
        );

        const build = await runSandbox(realBinary, runtimeDir, workspace, ['build']);
        if (build.code !== 0)
          return res.json({
            ok: false,
            stage: 'build',
            exitCode: build.code,
            output: build.output || 'Build failed without compiler output.',
          });
        const run = await runSandbox(realBinary, runtimeDir, workspace, ['run'], input);
        return res.json({
          ok: run.code === 0,
          stage: 'run',
          exitCode: run.code,
          output:
            run.output ||
            (run.code === 0 ? 'Program finished with no output.' : 'Program exited with an error.'),
        });
      } catch (error) {
        console.error('Paxsy playground failed:', error);
        return res.status(503).json({
          error:
            'The isolated runner is unavailable. Check that bubblewrap (bwrap) and prlimit are installed.',
        });
      } finally {
        runningJobs = Math.max(0, runningJobs - 1);
        await fs.promises.rm(workspace, { recursive: true, force: true }).catch(() => {});
      }
    },
  );
};
