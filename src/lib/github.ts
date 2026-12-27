// GitHub: which version runs here, what is new on GitHub, and whether its
// checks pass. Read only. The repository is public, so a token is optional
// (it raises GitHub's limit, and is needed if the repository becomes private).
import fs from 'fs';
import path from 'path';
import { getSecret, setSecrets } from './settings';
import { alertOwner } from './firsty/notify';

const g = globalThis as unknown as { __esimCommit?: string; __esimGithubAt?: number };

/** The commit this process was started from: called once at start-up, before a later sync moves the folder on. */
export function markRunning(): void {
  try {
    const dir = path.join(/* turbopackIgnore: true */ process.cwd(), '.git');
    const head = fs.readFileSync(path.join(dir, 'HEAD'), 'utf8').trim();
    const ref = /^ref: (refs\/[\w./-]+)$/.exec(head)?.[1];
    if (!ref) g.__esimCommit = head;
    else if (fs.existsSync(path.join(dir, ref))) g.__esimCommit = fs.readFileSync(path.join(dir, ref), 'utf8').trim();
    else g.__esimCommit = fs.readFileSync(path.join(dir, 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`))?.split(' ')[0] || '';
  } catch {
    g.__esimCommit = '';
  }
}

export const repo = () => getSecret('GITHUB_REPO');

async function api(p: string): Promise<any> {
  const token = getSecret('GITHUB_TOKEN');
  let res: Response;
  try {
    res = await fetch(`https://api.github.com/repos/${repo()}${p}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'esim-admin', 'X-GitHub-Api-Version': '2022-11-28', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error('GitHub could not be reached.');
  }
  if (!res.ok) throw new Error(res.status === 404 ? 'GitHub does not show this repository. Check the name, or add a token that can read it.' : res.status === 401 ? 'GitHub did not accept the token.' : `GitHub answered ${res.status}.`);
  return res.json();
}

export interface GithubView {
  repo: string;
  url: string;
  running: string;
  latest: { sha: string; title: string; at: string };
  /** Commits on GitHub that this process does not run yet. Null when the two cannot be compared. */
  waiting: number | null;
  pulls: { number: number; title: string; url: string }[];
  check: { name: string; result: string; url: string } | null;
}

export async function githubView(): Promise<GithubView> {
  if (!repo()) throw new Error('Fill in and save the repository first.');
  const [commits, pulls, runs] = await Promise.all([api('/commits?per_page=1'), api('/pulls?state=open&per_page=20'), api('/actions/runs?per_page=1&status=completed').catch(() => null)]);
  const last = commits[0];
  const running = g.__esimCommit || '';
  const compared = running && running !== last.sha ? await api(`/compare/${running}...${last.sha}`).catch(() => null) : null;
  const run = runs?.workflow_runs?.[0];
  return {
    repo: repo(),
    url: `https://github.com/${repo()}`,
    running: running.slice(0, 7),
    latest: { sha: last.sha.slice(0, 7), title: String(last.commit?.message || '').split('\n')[0].slice(0, 120), at: last.commit?.committer?.date || '' },
    waiting: running === last.sha ? 0 : compared ? Number(compared.ahead_by) : null,
    pulls: pulls.map((p: any) => ({ number: p.number, title: String(p.title).slice(0, 120), url: `https://github.com/${repo()}/pull/${Number(p.number)}` })),
    check: run ? { name: String(run.name), result: String(run.conclusion), url: `https://github.com/${repo()}/actions/runs/${Number(run.id)}` } : null,
  };
}

/** Every half hour: tell the owner once about each check that failed on GitHub. */
export async function githubTick(now = Date.now()): Promise<void> {
  if (!repo() || getSecret('GITHUB_ALERTS') === 'off' || now < (g.__esimGithubAt || 0)) return;
  g.__esimGithubAt = now + 30 * 60_000;
  const run = (await api('/actions/runs?per_page=1&status=completed')).workflow_runs?.[0];
  if (!run || run.conclusion !== 'failure' || getSecret('GITHUB_LAST_FAILED') === String(run.id)) return;
  setSecrets({ GITHUB_LAST_FAILED: String(run.id) });
  await alertOwner(`GitHub check failed: ${run.name}`, [`Commit: ${String(run.head_commit?.message || '').split('\n')[0]}`, `https://github.com/${repo()}/actions/runs/${Number(run.id)}`]);
}
