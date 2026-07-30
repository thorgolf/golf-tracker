# Golf Winnings Tracker

A small web app for logging golf bets: date, game type, amount risked, amount won, and amount lost, with a running summary. Backend is Node/Express with a SQLite database (using Node's built-in `node:sqlite`, no native build step required). Frontend is a single static HTML page.

## Run locally

```
npm install
npm start
```

Then open http://localhost:3000. Requires Node.js 22.5+ (uses the built-in `node:sqlite` module).

The database file is created at `data/golf.db` on first run and persists between restarts.

## Deploy for free (Railway)

Railway gives the app a persistent disk, so the SQLite database survives restarts and redeploys — a good fit here since Vercel/Netlify serverless functions have a read-only, ephemeral filesystem and won't keep your data.

1. Push this folder to a GitHub repo (or use Railway's CLI to deploy directly from your machine).
2. In Railway, create a new project from that repo.
3. Add a **Volume** to the service, mounted at `/data`.
4. Set an environment variable `DATA_DIR=/data` so the database is written to the persistent volume.
5. Railway auto-detects `npm start` from `package.json` — no other config needed.
6. Deploy. Railway gives you a public URL you can open from any device.

## Alternative: Render

Render's free/standard web services also support a persistent disk:

1. New Web Service → connect the repo.
2. Build command: `npm install`. Start command: `npm start`.
3. Add a Disk mounted at `/data`, and set `DATA_DIR=/data`.
4. Deploy — Render gives you a public URL.

## Notes

- No login/auth — the app is meant for single-user personal use. Don't put anything sensitive in it beyond your own golf bets.
- To back up your data, just download the `golf.db` file from the persistent volume/disk.
