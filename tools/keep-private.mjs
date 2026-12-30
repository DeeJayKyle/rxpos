// Pharmacies' figures never go into a public log (30 Dec 2026): GitHub shows the logs of a public repository to anyone.
// Runs a command; while the repository is public (or that can't be checked) only how many lines it printed is shown.
//   node tools/keep-private.mjs node tools/stock-audit.mjs --days 7
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** Private only when GitHub says a visitor who is not signed in can't find it. On a person's own computer: nothing to hide. */
export async function mayPrint(env = process.env, get = fetch) {
  if (!env.GITHUB_ACTIONS) return true;
  try { return (await get(`https://github.com/${env.GITHUB_REPOSITORY}`, { method: 'HEAD', signal: AbortSignal.timeout(20000) })).status === 404; } catch { return false; }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd) { console.error('What should it run?'); process.exit(2); }
  const show = await mayPrint();
  const r = spawnSync(cmd, args, { stdio: show ? 'inherit' : ['inherit', 'pipe', 'pipe'], env: { ...process.env, RXPOS_LOG_HIDDEN: show ? '' : '1' }, maxBuffer: 512 * 1024 * 1024 });
  const code = r.status ?? 1;
  if (!show) {
    console.log(`${String(r.stdout || '').split('\n').length - 1} lines of pharmacy figures were kept out of this log, because the repository is public. Exit code ${code}.`);
    console.log('To read them: make the repository private and run this again, or run the tool on your own computer.');
  }
  process.exit(code);
}
