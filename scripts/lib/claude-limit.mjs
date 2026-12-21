// Detects a Claude usage limit from `claude -p --output-format stream-json` events.
// Only `result` errors and `assistant` error events count: tool output (tool_result
// blocks in `user` events) can mention "rate limit" without the account being limited.

const LIMIT_RE = /usage limit|limit reached|hit your limit|rate_limit|rate limit/i;
const EPOCH_RE = /\|(\d{10})\b/;
const RESETS_AMPM_RE = /resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i;
const RESETS_24H_RE = /resets?\s+(?:at\s+)?(\d{1,2}):(\d{2})\b(?!\s*(?:am|pm))/i;

export function parseEvents(text) {
  const events = [];
  for (const line of String(text ?? '').split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      const e = JSON.parse(t);
      if (e && typeof e === 'object') events.push(e);
    } catch {
      // skip broken lines
    }
  }
  return events;
}

function textOf(e) {
  if (e.type === 'result') return e.is_error === true ? String(e.result ?? '') : '';
  if (e.type === 'assistant' && e.error) {
    const content = e.message?.content;
    const blocks = Array.isArray(content) ? content : [];
    const text = blocks.filter((b) => b?.type === 'text').map((b) => String(b.text ?? '')).join('\n');
    return `${text}\n${typeof e.error === 'string' ? e.error : ''}`;
  }
  return '';
}

function nextLocal(now, h, m) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
  if (d <= now) d.setDate(d.getDate() + 1);
  return d;
}

function resetTime(text, now) {
  const ep = text.match(EPOCH_RE);
  if (ep) return new Date(Number(ep[1]) * 1000);
  const ap = text.match(RESETS_AMPM_RE);
  if (ap) {
    let h = Number(ap[1]) % 12;
    if (ap[3].toLowerCase() === 'pm') h += 12;
    return nextLocal(now, h, Number(ap[2] ?? 0));
  }
  const h24 = text.match(RESETS_24H_RE);
  if (h24 && Number(h24[1]) < 24 && Number(h24[2]) < 60) return nextLocal(now, Number(h24[1]), Number(h24[2]));
  return null;
}

export function detectClaudeLimit(events, now = new Date()) {
  const text = (events ?? []).map(textOf).filter(Boolean).join('\n');
  if (!LIMIT_RE.test(text)) return { limited: false, resetAt: null };
  return { limited: true, resetAt: resetTime(text, now) };
}

// Wait when the reset time cannot be read: 30 -> 60 -> 120 minutes, capped at 120.
export function backoffMinutes(attempt) {
  return attempt <= 0 ? 30 : attempt === 1 ? 60 : 120;
}

export function sessionIdOf(events) {
  const e = (events ?? []).find((x) => typeof x?.session_id === 'string' && x.session_id);
  return e ? e.session_id : null;
}
