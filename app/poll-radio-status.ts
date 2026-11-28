// Wait for each response before scheduling the next poll on slow connections.
export function pollRadioStatus(
  refresh: (signal: AbortSignal) => Promise<void>,
  intervalMs: () => number,
  keepInBackground: () => boolean,
) {
  let closed = false;
  let timer = 0;
  let request: AbortController | null = null;
  const needed = () => !document.hidden || keepInBackground();

  async function poll() {
    window.clearTimeout(timer);
    if (closed || request || !needed()) return;
    request = new AbortController();
    const timeout = window.setTimeout(() => request?.abort(new DOMException("Radio status timed out", "TimeoutError")), 6500);
    try {
      await refresh(request.signal);
    } finally {
      window.clearTimeout(timeout);
      request = null;
      if (!closed && needed()) timer = window.setTimeout(poll, intervalMs());
    }
  }
  function visibilityChanged() {
    window.clearTimeout(timer);
    if (!document.hidden) void poll();
    else if (keepInBackground() && !request) timer = window.setTimeout(poll, intervalMs());
  }
  document.addEventListener("visibilitychange", visibilityChanged);
  void poll();
  return () => {
    closed = true;
    document.removeEventListener("visibilitychange", visibilityChanged);
    window.clearTimeout(timer);
    request?.abort();
  };
}
