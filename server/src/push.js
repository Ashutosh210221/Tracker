import webpush from 'web-push';

const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_CONTACT_EMAIL } = process.env;

export const pushEnabled = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);

if (pushEnabled) {
  webpush.setVapidDetails(
    `mailto:${VAPID_CONTACT_EMAIL || 'admin@example.com'}`,
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY
  );
} else {
  console.warn(
    '[push] No VAPID keys found — background push notifications are disabled.\n' +
      '        The live in-app alarm still works normally. To enable background\n' +
      '        alerts, run "npm run generate-vapid" and copy the output into .env.'
  );
}

export function getPublicKey() {
  return VAPID_PUBLIC_KEY || null;
}

/**
 * Best-effort push send — this NEVER throws. A missing subscription, an
 * expired one, or push being disabled entirely should never interrupt the
 * real-time alarm, which already works over the live socket connection
 * whenever the app is open in the foreground or background tab.
 */
export async function sendPush(subscription, payload) {
  if (!pushEnabled || !subscription) return;
  try {
    await webpush.sendNotification(subscription, JSON.stringify(payload));
  } catch (err) {
    console.warn('[push] delivery failed (this is non-fatal):', err.message);
  }
}
