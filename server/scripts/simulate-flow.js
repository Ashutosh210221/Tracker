/**
 * A quick, no-browser check of the full create -> join -> move -> alert
 * flow. Good for confirming the server logic is wired correctly right
 * after setup, before you even open a browser.
 *
 * Usage:
 *   1. In one terminal: npm start          (or npm run dev)
 *   2. In another:      npm run simulate
 *
 * To test the Vite dev proxy instead of the server directly:
 *   SIMULATE_URL=http://localhost:5173 npm run simulate
 */
import { io as ioClient } from 'socket.io-client';

const BASE_URL = process.env.SIMULATE_URL || 'http://localhost:4000';

const log = (msg) => console.log(`[simulate] ${msg}`);
const fail = (msg) => {
  console.error(`\n❌ ${msg}\n`);
  process.exit(1);
};

async function postJSON(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${url} -> ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

function connectAndJoin(code, token) {
  return new Promise((resolve, reject) => {
    // forceNew is essential here: socket.io-client caches connections by
    // URL, so two plain io(BASE_URL) calls in the same process would
    // silently share one connection. Two real phones never share a
    // connection, so we force that same independence here.
    const socket = ioClient(BASE_URL, { transports: ['websocket', 'polling'], forceNew: true });
    socket.on('connect_error', reject);
    socket.on('connect', () => {
      socket.emit('session:join', { code, token }, (ack) => {
        if (!ack?.ok) return reject(new Error(`join ack failed: ${JSON.stringify(ack)}`));
        resolve(socket);
      });
    });
  });
}

// `state:update` fires for several different reasons (someone joining,
// a location update, a radius change, a dismiss) — so "just wait for the
// next one" is fragile: a broadcast from session:join can easily arrive
// right as we start waiting for one triggered by a location update we
// haven't even sent yet. Waiting for one that actually matches a
// predicate makes the test robust to that ordering instead of hoping
// timing works out. `geofence:alert` and `session:ended` don't have this
// problem (nothing else emits them), so they don't need a predicate.
function waitForEvent(socket, event, { timeoutMs = 5000, predicate = () => true } = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`timed out waiting for "${event}"`));
    }, timeoutMs);

    function handler(payload) {
      if (!predicate(payload)) return; // not the one we're after — keep listening
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }

    socket.on(event, handler);
  });
}

async function main() {
  log(`Checking server health at ${BASE_URL} ...`);
  const health = await fetch(`${BASE_URL}/api/health`).then((r) => r.json());
  if (!health.ok) fail('Server health check failed.');
  log('Server is up.');

  log('Creating session as the Receiver, with a 1000m radius ...');
  const created = await postJSON(`${BASE_URL}/api/sessions`, { radiusMeters: 1000 });
  log(`Got code ${created.code}`);

  log('Joining session as the Sender ...');
  const joined = await postJSON(`${BASE_URL}/api/sessions/${created.code}/join`, {});

  const watcherSocket = await connectAndJoin(created.code, created.token);
  const sharerSocket = await connectAndJoin(created.code, joined.token);
  log('Both sides authenticated over Socket.IO.');

  const home = { lat: 37.7955, lng: -122.3937 }; // SF Ferry Building
  const farAway = { lat: 37.8044, lng: -122.2712 }; // Oakland — ~10km away
  const veryClose = { lat: 37.7956, lng: -122.3938 }; // a few meters from "home"

  // Both parties start out right next to each other — the realistic case
  // (e.g. two phones in the same house) that used to cause a false,
  // instant alert the moment monitoring began.
  const watcherReadyPromise = waitForEvent(watcherSocket, 'state:update', {
    predicate: (s) => s.watcher?.location != null,
  });
  watcherSocket.emit('location:update', home);
  await watcherReadyPromise;

  const bothCloseStatePromise = waitForEvent(watcherSocket, 'state:update', {
    predicate: (s) => s.distanceMeters != null,
  });
  sharerSocket.emit('location:update', veryClose);
  await bothCloseStatePromise;
  log('Both parties are now close together, before monitoring has been armed.');

  log('Arming monitoring while already close together -> expecting NO alert to fire ...');
  const noAlertYetPromise = waitForEvent(watcherSocket, 'geofence:alert', { timeoutMs: 1500 })
    .then(() => true)
    .catch(() => false);
  watcherSocket.emit('monitoring:arm');
  if (await noAlertYetPromise) {
    fail('Arming while already inside the zone fired an alert — the instant-ring bug is back.');
  }
  log('Confirmed: arming while already close together did not fire a false alert.');

  log('Sharer moves far away -> expecting status "safe" and no alert ...');
  const earlyStatePromise = waitForEvent(watcherSocket, 'state:update', {
    predicate: (s) => s.distanceMeters != null && s.distanceMeters > 5000,
  });
  sharerSocket.emit('location:update', farAway);
  const earlyState = await earlyStatePromise;
  if (earlyState.status !== 'safe') fail(`Expected "safe" while far away, got "${earlyState.status}".`);
  log(`Distance while far away: ~${(earlyState.distanceMeters / 1000).toFixed(1)}km (safe, as expected).`);

  log('Sharer moves close -> expecting a geofence:alert (Receiver only) ...');
  const alertPromise = waitForEvent(watcherSocket, 'geofence:alert');
  // The Sender must never receive this event at all — resolves true if one
  // sneaks through (a failure), or false once a short window passes with
  // nothing arriving (the expected, passing outcome).
  const senderStayedQuietPromise = waitForEvent(sharerSocket, 'geofence:alert', { timeoutMs: 1500 })
    .then(() => true)
    .catch(() => false);
  sharerSocket.emit('location:update', veryClose);
  const alert = await alertPromise;
  log(`Received alert: distance ${Math.round(alert.distanceMeters)}m, radius ${alert.radiusMeters}m.`);
  if (alert.distanceMeters > 1000) fail('Alert fired but the reported distance was outside the radius.');

  if (await senderStayedQuietPromise) {
    fail('The Sender received a geofence:alert — it should never get any alert at all.');
  }
  log('Confirmed: the Sender received no alert of any kind.');

  log('Watcher dismisses the alarm ...');
  watcherSocket.emit('alarm:dismiss');
  await new Promise((r) => setTimeout(r, 150));

  log('Sharer leaves and re-enters the zone -> expecting a SECOND alert (re-arm works) ...');
  sharerSocket.emit('location:update', farAway);
  await waitForEvent(watcherSocket, 'state:update');
  const secondAlertPromise = waitForEvent(watcherSocket, 'geofence:alert');
  sharerSocket.emit('location:update', veryClose);
  await secondAlertPromise;
  log('Second alert received — re-arm logic works.');

  log('Sharer stops sharing -> expecting session:ended on the watcher side ...');
  const endedPromise = waitForEvent(watcherSocket, 'session:ended');
  sharerSocket.emit('session:stop');
  await endedPromise;

  watcherSocket.close();
  sharerSocket.close();

  await testArmWhileFarThenImmediatelyApproach();

  console.log(
    '\n✅ All checks passed: create, join, arm-without-false-alert, arm-while-far-then-approach, distance calculation, geofence trigger, re-arm, Sender silence, and session end all work.\n'
  );
  process.exit(0);
}

/**
 * Covers a real bug that only shows up with a specific timing: arming
 * while the Sender's last known position was already far away, then
 * having the Sender approach as the very next update. The baseline must
 * be taken from the distance already known at the moment of arming —
 * not from whatever location:update happens to arrive next — or a
 * genuine, alert-worthy approach silently gets absorbed as "the
 * baseline" instead of triggering anything.
 */
async function testArmWhileFarThenImmediatelyApproach() {
  log('--- Second scenario: arm while far away, then approach immediately ---');

  const created = await postJSON(`${BASE_URL}/api/sessions`, { radiusMeters: 1000 });
  const joined = await postJSON(`${BASE_URL}/api/sessions/${created.code}/join`, {});
  const watcherSocket = await connectAndJoin(created.code, created.token);
  const sharerSocket = await connectAndJoin(created.code, joined.token);

  const home = { lat: 37.7955, lng: -122.3937 };
  const farAway = { lat: 37.8044, lng: -122.2712 };
  const veryClose = { lat: 37.7956, lng: -122.3938 };

  const watcherReadyPromise = waitForEvent(watcherSocket, 'state:update', {
    predicate: (s) => s.watcher?.location != null,
  });
  watcherSocket.emit('location:update', home);
  await watcherReadyPromise;

  const sharerFarStatePromise = waitForEvent(watcherSocket, 'state:update', {
    predicate: (s) => s.distanceMeters != null,
  });
  sharerSocket.emit('location:update', farAway);
  await sharerFarStatePromise;

  log('Arming while the Sender is already known to be ~10km away ...');
  const armStatePromise = waitForEvent(watcherSocket, 'state:update', { predicate: (s) => s.armed === true });
  watcherSocket.emit('monitoring:arm');
  const armState = await armStatePromise;
  if (armState.status !== 'safe') fail(`Expected baseline "safe" while far away, got "${armState.status}".`);

  log('Sender approaches immediately (the very next update after arming) -> expecting a REAL alert ...');
  const alertPromise = waitForEvent(watcherSocket, 'geofence:alert', { timeoutMs: 3000 });
  sharerSocket.emit('location:update', veryClose);
  const alert = await alertPromise; // throws/fails the whole run if this never arrives
  log(`Alert correctly fired: ${Math.round(alert.distanceMeters)}m away.`);

  watcherSocket.close();
  sharerSocket.close();
}

main().catch((err) => {
  console.error(`\n❌ Simulation failed: ${err.message}\n`);
  process.exit(1);
});
