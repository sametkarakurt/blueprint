#!/usr/bin/env node
import { isMain, runCli, threadId, threadSettings } from './lib/state.mjs';

if (isMain(import.meta.url)) {
  await runCli(async () => ({ body: await threadSettings(threadId()) }));
}
