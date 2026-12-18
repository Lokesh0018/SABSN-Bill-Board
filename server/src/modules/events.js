/**
 * Lightweight Server-Sent Events (SSE) broadcaster for real-time updates:
 *   - subscription/events: pushes approval, rejection, manual grant/revoke, and UPI/plan updates to the shop user
 *   - admin/events: pushes new UPI payment notifications and cancellations to /admin
 */

const subClients = new Set();
const adminClients = new Set();
const MAX_SSE_PER_KIND = 50;

function send(res, event, data) {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch { /* client gone */ }
}

export function attachSse(kind, req, res, headers = {}) {
  const set = kind === 'admin' ? adminClients : subClients;
  res.writeHead(200, {
    ...headers,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  if (set.size >= MAX_SSE_PER_KIND) {
    const oldest = set.values().next().value;
    if (oldest) { set.delete(oldest); try { oldest.end(); } catch { /* ignore */ } }
  }
  set.add(res);
  const timer = setInterval(() => {
    try { res.write(': ping\n\n'); } catch { cleanup(); }
  }, 25_000);
  timer.unref?.();

  const cleanup = () => {
    clearInterval(timer);
    set.delete(res);
  };
  req.on('close', cleanup);
  req.on('error', cleanup);
}

export function emitSubscription(type, payload = {}) {
  const data = { type, ...payload, ts: Date.now() };
  for (const res of subClients) send(res, 'update', data);
}

export function emitAdmin(type, payload = {}) {
  const data = { type, ...payload, ts: Date.now() };
  for (const res of adminClients) send(res, 'update', data);
}

export function closeAllSse() {
  for (const set of [subClients, adminClients]) {
    for (const res of set) {
      try { res.end(); } catch { /* ignore */ }
    }
    set.clear();
  }
}
