# SafeZone

SafeZone pairs a Receiver with a Sender using a short code. The Sender opts in to sharing their live location; the Receiver monitors a chosen radius and gets an in-app alarm when the Sender enters it.

## Stack

- React, Vite, and Tailwind for the website.
- Supabase anonymous Auth for per-browser identities, Postgres for session membership and settings, and private Realtime Broadcast for live updates.
- Vercel for the static website and client-side route rewrites.

The app does not write GPS coordinates to Postgres. Only the Sender broadcasts coordinates; the Receiver combines those with their own GPS fix and calculates distance in the browser. This keeps coordinates ephemeral, but means the Receiver's browser is responsible for the geofence calculation. Background Web Push is not included in this Supabase migration; in-app alarms and browser notifications while the page is active remain available.

## Set up Supabase

1. Create a Supabase project.
2. In **Authentication → Sign In / Providers**, enable **Anonymous Sign-Ins**.
3. Run [`supabase/migrations/20261201000000_safezone.sql`](supabase/migrations/20261201000000_safezone.sql) in the Supabase SQL Editor. It creates protected session RPCs, membership policies, short session expiry, and private Realtime channel policies.
4. Copy `client/.env.example` to `client/.env.local` and set the project URL and publishable key from the Supabase project.

The publishable key belongs in the frontend. Never put a Supabase secret/service-role key in a `VITE_` variable or commit it to Git.

## Run locally

```bash
npm install --prefix client
npm run dev
```

Open the local Vite URL printed in the terminal. Browser geolocation requires HTTPS in production (localhost is permitted for development).

## Deploy to Vercel

Import the Git repository into Vercel with the repository root as the project root. The root [`vercel.json`](vercel.json) installs and builds `client/`, serves `client/dist`, and rewrites deep links to the SPA entry point. Add these Vercel environment variables for Production and Preview:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Then deploy. No Express server or separate realtime host is required.

## Privacy and limitations

- The Receiver and Sender each have an anonymous Supabase Auth identity. Database functions bind that identity to one role in a session.
- A session channel is private and its Realtime policies require session membership.
- GPS coordinates travel through Realtime Broadcast and are not inserted into application tables.
- Session codes expire after one hour. Join attempts are throttled per anonymous identity.
- The Sender can stop sharing at any time; either participant can end the session.
- Geofence calculation runs in the Receiver's browser after it receives the Sender's location. As with any client-side location feature, a modified client or inaccurate device GPS can affect the result.
- Browser notification and background behavior varies by device and browser. SafeZone does not promise delivery when the app is closed.
