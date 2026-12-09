const idleLimit = 10 * 60_000;
const activityInterval = 15_000;

export function watchIdleSession({
  request,
  isExpired,
  onExpired,
  visible,
  refresh,
}: {
  request: (active: boolean) => Promise<{ idleMs: number }>;
  isExpired: (error: unknown) => boolean;
  onExpired: () => void;
  visible: () => boolean;
  refresh?: () => void;
}) {
  let stopped = false;
  let checking = false;
  let lastSent = 0;
  let pendingActivity = false;
  let deadline = Date.now() + idleLimit;
  let activityTimer: ReturnType<typeof setTimeout> | undefined;
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;

  function stop() {
    stopped = true;
    clearTimeout(activityTimer);
    clearTimeout(expiryTimer);
    clearInterval(refreshTimer);
  }

  async function check(renew = false, reload = false) {
    if (stopped || checking || !visible()) return;
    checking = true;
    if (renew) {
      pendingActivity = false;
      lastSent = Date.now();
    }
    try {
      const session = await request(renew);
      if (stopped) return;
      deadline = Date.now() + session.idleMs;
      clearTimeout(expiryTimer);
      expiryTimer = setTimeout(() => void check(), session.idleMs + 50);
      if (reload) refresh?.();
    } catch (error) {
      if (!stopped && (isExpired(error) || Date.now() >= deadline)) {
        stop();
        onExpired();
      }
    } finally {
      checking = false;
      if (!stopped && pendingActivity) queueActivity();
    }
  }

  function queueActivity() {
    clearTimeout(activityTimer);
    activityTimer = setTimeout(
      () => {
        if (!checking && pendingActivity) void check(true);
      },
      Math.max(0, lastSent + activityInterval - Date.now()),
    );
  }

  const refreshTimer = setInterval(() => void check(false, true), 60_000);
  void check();
  return {
    activity() {
      if (stopped || !visible()) return;
      pendingActivity = true;
      queueActivity();
    },
    resume() {
      void check(false, true);
    },
    stop,
  };
}

export function watchBrowserSession(
  options: Omit<Parameters<typeof watchIdleSession>[0], 'visible'>,
) {
  const session = watchIdleSession({ ...options, visible: () => !document.hidden });
  const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
  events.forEach((event) =>
    window.addEventListener(event, session.activity, { capture: true, passive: true }),
  );
  document.addEventListener('visibilitychange', session.resume);
  return () => {
    events.forEach((event) => window.removeEventListener(event, session.activity, true));
    document.removeEventListener('visibilitychange', session.resume);
    session.stop();
  };
}
