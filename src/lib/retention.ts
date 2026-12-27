// Personal details are removed when their time is up (GDPR, storage limitation).
// The periods are in firsty/store.ts and are named on the privacy page.
import { forgetExpired } from './customers';
import { applyRetention } from './firsty/store';
import { legal } from './settings';

const g = globalThis as unknown as { __esimRetentionDay?: string };

/** Called every minute by the app's clock; does its work once a day, and once after a start. */
export function retentionTick(now = new Date()): void {
  const day = now.toISOString().slice(0, 10);
  if (g.__esimRetentionDay === day) return;
  forgetExpired(now.getTime());
  const n = applyRetention(legal().recordYears, now.getTime());
  g.__esimRetentionDay = day;
  if (n) console.log(`[retention] personal details removed from ${n} old records`);
}
