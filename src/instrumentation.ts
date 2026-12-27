// Runs once when the server starts: the app's own clock. Every minute it
// sends the daily report when it is due and makes the day's copy of the
// database, so there is no cron job to set up on the server.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const g = globalThis as unknown as { __esimClock?: ReturnType<typeof setInterval> };
  if (g.__esimClock) return;
  const { dailyReportTick } = await import('@/lib/firsty/report');
  const { ratesTick } = await import('@/lib/store-settings');
  const { accessTick, payMethodsTick, productsTick, resumeBatches } = await import('@/lib/firsty/payments');
  const { githubTick, markRunning } = await import('@/lib/github');
  markRunning();
  const { backupDaily } = await import('@/lib/db');
  const { retentionTick } = await import('@/lib/retention');
  const { crmTick } = await import('@/lib/crm');
  const { translateTick } = await import('@/lib/translate');
  const { heroTick } = await import('@/lib/hero');
  const tick = () => {
    try {
      backupDaily();
    } catch (e) {
      console.error('[backup]', e instanceof Error ? e.message : e);
    }
    try {
      retentionTick();
    } catch (e) {
      console.error('[retention]', e instanceof Error ? e.message : e);
    }
    ratesTick().catch((e) => console.error('[rates]', e instanceof Error ? e.message : e));
    payMethodsTick().catch((e) => console.error('[ways to pay]', e instanceof Error ? e.message : e));
    githubTick().catch((e) => console.error('[github]', e instanceof Error ? e.message : e));
    resumeBatches().catch((e) => console.error('[company orders]', e instanceof Error ? e.message : e));
    productsTick().catch((e) => console.error('[stripe products]', e instanceof Error ? e.message : e));
    accessTick().catch((e) => console.error('[esim access]', e instanceof Error ? e.message : e));
    translateTick().catch((e) => console.error('[translations]', e instanceof Error ? e.message : e));
    heroTick().catch((e) => console.error('[hero]', e instanceof Error ? e.message : e));
    crmTick().catch((e) => console.error('[crm]', e instanceof Error ? e.message : e));
    dailyReportTick().catch((e) => console.error('[daily report]', e instanceof Error ? e.message : e));
  };
  g.__esimClock = setInterval(tick, 60_000);
  g.__esimClock.unref?.();
  tick(); // the exchange rates are needed right away
}
