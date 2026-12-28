// Public landing page only. Account records and authentication settings are unchanged.
export const SERVICE_END = Date.parse("2027-01-01T00:00:00+07:00");
const ONE_DAY = 86_400_000;

async function currentTime() {
  // Use the site's HTTP clock so the display doesn't depend on device time or zone.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch("/build-meta.json", {
      method: "HEAD",
      cache: "no-store",
      signal: controller.signal,
    });
    const time = Date.parse(response.headers.get("Date"));
    if (Number.isFinite(time)) return time;
  } catch {
    // The static site can still render if this request times out.
  } finally {
    clearTimeout(timeout);
  }
  return Date.now();
}

export async function showDashboardOrNotice(showDashboard, showNotice) {
  let timer;
  let started = false;
  let checking = false;
  let closed = false;

  function finish() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("pageshow", resume);
    showNotice();
  }

  async function check() {
    if (closed || checking) return;
    checking = true;
    const remaining = SERVICE_END - await currentTime();
    checking = false;
    if (closed) return;
    if (remaining <= 0) return finish();
    clearTimeout(timer);
    timer = remaining > ONE_DAY ? setTimeout(check, ONE_DAY) : setTimeout(finish, remaining);
    if (!started) {
      started = true;
      return showDashboard();
    }
  }

  function resume(event) {
    if (document.hidden || (event.type === "pageshow" && !event.persisted)) return;
    void check();
  }

  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pageshow", resume);
  await check();
}
