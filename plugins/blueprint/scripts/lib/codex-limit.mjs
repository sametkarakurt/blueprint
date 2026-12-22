// Pure parsing of Codex output: no file access, no Blueprint state.
export const LIMIT_RE = /usage limit|usage_limit_reached|rate_limit_reached|rate limit|too many requests|credits_depleted/i;
export const MODEL_REJECTED_RE = /model_not_found|model_not_in_accessible_catalog|not supported when using Codex/i;
const IN_RE = /try again in (\d+)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i;
const AT_RE = /try again at (\d{1,2}):(\d{2})\s*(AM|PM)?/i;

// Only Codex's own error lines count: its output also contains the session log
// (test output, source code), which can mention 429, "rate limit" or 401.
export function errorLines(output) {
  return String(output ?? '')
    .split('\n')
    .filter((l) => /^\s*error\b/i.test(l) || l.includes('"type":"error"'))
    .join('\n');
}

export function detectLimit(output, now = new Date()) {
  const text = errorLines(output);
  if (!LIMIT_RE.test(text)) return { limited: false, resetAt: null };
  const inM = text.match(IN_RE);
  if (inM) {
    const n = Number(inM[1]);
    const minutes = /^h/i.test(inM[2]) ? n * 60 : n;
    return { limited: true, resetAt: new Date(now.getTime() + minutes * 60000) };
  }
  const atM = text.match(AT_RE);
  if (atM) {
    let h = Number(atM[1]) % (atM[3] ? 12 : 24);
    if (atM[3] && atM[3].toUpperCase() === 'PM') h += 12;
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, Number(atM[2]));
    if (d <= now) d.setDate(d.getDate() + 1);
    return { limited: true, resetAt: d };
  }
  return { limited: true, resetAt: null };
}

export function modelRejected(output) {
  return MODEL_REJECTED_RE.test(errorLines(output));
}
