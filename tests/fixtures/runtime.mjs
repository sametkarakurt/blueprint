import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

export function runtime(t) {
  const sandbox = mkdtempSync(join(tmpdir(), 'blueprint-test-'));
  t.after(() => rmSync(sandbox, { recursive: true, force: true }));
  const project = join(sandbox, 'project');
  const home = join(sandbox, 'codex-home');
  const state = join(project, '.codex', 'blueprint');
  mkdirSync(project);

  const options = (id) => ({
    cwd: project,
    env: { ...process.env, CODEX_HOME: home, CODEX_THREAD_ID: id ?? '' },
    encoding: 'utf8',
  });
  const args = (script, argv) => [join(root, 'plugins', 'blueprint', 'scripts', script), ...argv];
  const decode = ({ status, stdout }) => ({ status, body: JSON.parse(stdout) });
  const cli = (script, id, ...argv) => decode(spawnSync(process.execPath, args(script, argv), options(id)));

  const concurrent = (script, id, ...argv) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args(script, argv), options(id));
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.on('error', reject);
    child.on('close', (status) => {
      try { resolve(decode({ status, stdout })); } catch (error) { reject(error); }
    });
  });

  function rollout(id, { archived = false, metaId = id } = {}) {
    const folder = archived ? join(home, 'archived_sessions') : join(home, 'sessions', '2026', '12', '19');
    mkdirSync(folder, { recursive: true });
    const path = join(folder, `rollout-2026-12-19T12-00-00-${id}.jsonl`);
    writeFileSync(path, JSON.stringify({ type: 'session_meta', payload: { id: metaId } }) + '\n');
    return {
      path,
      tokens(input, cached, output, reasoning, cacheWrite = 0) {
        const usage = {
          input_tokens: input, cached_input_tokens: cached, output_tokens: output,
          reasoning_output_tokens: reasoning, total_tokens: input + output, cache_write_input_tokens: cacheWrite,
        };
        appendFileSync(path, JSON.stringify({
          type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: usage } },
        }) + '\n');
      },
    };
  }

  function result(slug, extra = {}) {
    const path = join('features', slug, 'result.json');
    const fullPath = join(state, path);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, JSON.stringify({ slug, outcome: 'done', ...extra }));
    return path;
  }

  return { project, state, cli, concurrent, rollout, result };
}
