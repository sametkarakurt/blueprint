#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { linkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain, readState, runCli, slugPattern, stateDirectory, threadId, threadUsage } from './lib/state.mjs';

const slugFormat = new RegExp(`^${slugPattern}$`);

export function readClaim(root, id) {
  try {
    const dir = stateDirectory(root, ['sessions']);
    return JSON.parse(readState(join(dir, `${id}.json`)));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function publishClaim(dir, id, marker) {
  const path = join(dir, `${id}.json`);
  const temp = join(dir, `.${randomUUID()}.tmp`);
  writeFileSync(temp, JSON.stringify(marker) + '\n', { flag: 'wx', mode: 0o600 });
  try {
    linkSync(temp, path);
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  } finally { unlinkSync(temp); }
}

function existingClaim(marker, command, slug) {
  if (marker.command === command && marker.slug === slug) {
    return { body: { status: 'resumed', command, slug } };
  }
  return {
    status: 2,
    body: {
      status: 'blocked', command: marker.command, slug: marker.slug,
      reason: 'Bu Codex sohbeti başka bir Blueprint işi için kullanılıyor. Yeni iş için yeni sohbet aç.',
    },
  };
}

async function main(args, root = process.cwd()) {
  const [action, command, slug = null, ...extra] = args;
  if (action !== 'claim' || extra.length || !['build', 'feature', 'discover', 'flow-review', 'goals'].includes(command) ||
    (command === 'build' ? slug !== null : !slug || slug.length > 100 || !slugFormat.test(slug))) {
    throw new Error('Usage: session-lock.mjs claim build | claim feature <slug> | claim discover <run> | claim flow-review <run> | claim goals <run>');
  }
  const id = threadId();
  if (!id) return { body: { status: 'unavailable', reason: 'CODEX_THREAD_ID is unavailable.' } };

  const current = readClaim(root, id);
  if (current) return existingClaim(current, command, slug);

  const dir = stateDirectory(root, ['sessions'], true);
  const startedAt = new Date().toISOString();
  const baseline = command === 'build' ? null : await threadUsage(id);
  if (!publishClaim(dir, id, { command, slug, baseline, startedAt })) {
    return existingClaim(readClaim(root, id), command, slug);
  }
  return { body: { status: 'claimed', command, slug } };
}

if (isMain(import.meta.url)) await runCli(() => main(process.argv.slice(2)));
