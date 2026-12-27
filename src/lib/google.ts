import { getSecret } from './settings';

/** Google Analytics and Tag Manager, when the owner filled them in. Loaded only after the visitor agrees (Analytics.tsx). */
export function googleIds(): { analytics: string; tagManager: string } | null {
  const analytics = getSecret('GOOGLE_ANALYTICS_ID').trim();
  const tagManager = getSecret('GOOGLE_TAG_MANAGER_ID').trim();
  return analytics || tagManager ? { analytics, tagManager } : null;
}
