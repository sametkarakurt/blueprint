#!/usr/bin/env node
// Fake `codex` for tests. FAKE_MODE: ok | limit | limit-in-2h | nomodel | notloggedin | crash
import { writeFileSync } from 'node:fs';
if (process.env.FAKE_MARKER) writeFileSync(process.env.FAKE_MARKER, process.argv.slice(2).join(' '));
const args = process.argv.slice(2);
const out = args[args.indexOf('-o') + 1];
let prompt = '';
for await (const c of process.stdin) prompt += c;
switch (process.env.FAKE_MODE) {
  case 'ok':
    writeFileSync(out, `done: ${prompt.trim()}`);
    process.exit(0);
  case 'limit':
    console.error("ERROR: You've hit your usage limit for Plus. Upgrade to Pro or try again at 11:30 PM.");
    process.exit(1);
  case 'limit-in-2h':
    console.error("ERROR: You've hit your usage limit. Try again in 2 hours.");
    process.exit(1);
  case 'nomodel':
    console.error('ERROR: {"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-6.2-sol\' model is not supported when using Codex with a ChatGPT account.","code":"model_not_found"}}');
    process.exit(1);
  case 'noisy-fail':
    console.log('exec: npm test');
    console.log('FAIL auth.test.ts:429 rate limit middleware returns 429 Too Many Requests');
    console.log('expected 401 unauthorized');
    console.error('ERROR: tests failed, giving up');
    process.exit(1);
  case 'slow':
    await new Promise((r) => setTimeout(r, 3000));
    process.exit(0);
  case 'notloggedin':
    console.error('Error: Not logged in. Run `codex login`.');
    process.exit(1);
  default:
    console.error('panic: something broke');
    process.exit(2);
}
