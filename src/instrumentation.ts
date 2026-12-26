// Runs once when the server starts: the app's own clock. Every minute it
// sends the daily report when it is due and makes the day's copy of the
// database, so there is no cron job to set up on the server.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const g = globalThis as unknown as { __esimClock?: ReturnType<typeof setInterval> };
  if (g.__esimClock) return;
  const { dailyReportTick } = await import('@/lib/firsty/report');
  const { backupDaily } = await import('@/lib/db');
  const tick = () => {
    try {
      backupDaily();
    } catch (e) {
      console.error('[backup]', e instanceof Error ? e.message : e);
    }
    dailyReportTick().catch((e) => console.error('[daily report]', e instanceof Error ? e.message : e));
  };
  g.__esimClock = setInterval(tick, 60_000);
  g.__esimClock.unref?.();
}
