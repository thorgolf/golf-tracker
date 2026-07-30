const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const app = express();
const PORT = process.env.PORT || 3000;

// Basic Auth gate for write operations (add/edit/delete). Viewing stays public.
// Credentials come from environment variables only — never hardcode them here,
// since this file lives in a public GitHub repo. Set AUTH_USER and AUTH_PASS
// in Railway's Variables tab.
function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  // Pad to equal length so timingSafeEqual doesn't throw on length mismatch,
  // without leaking length via an early return.
  const len = Math.max(bufA.length, bufB.length, 1);
  const paddedA = Buffer.concat([bufA], len);
  const paddedB = Buffer.concat([bufB], len);
  return crypto.timingSafeEqual(paddedA, paddedB) && bufA.length === bufB.length;
}

function requireAuth(req, res, next) {
  const expectedUser = process.env.AUTH_USER;
  const expectedPass = process.env.AUTH_PASS;

  if (!expectedUser || !expectedPass) {
    // No credentials configured (e.g. local dev) — skip the gate.
    return next();
  }

  const header = req.headers.authorization || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme === 'Basic' && encoded) {
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    const sepIndex = decoded.indexOf(':');
    const reqUser = sepIndex === -1 ? decoded : decoded.slice(0, sepIndex);
    const reqPass = sepIndex === -1 ? '' : decoded.slice(sepIndex + 1);
    if (safeEqual(reqUser, expectedUser) && safeEqual(reqPass, expectedPass)) {
      return next();
    }
  }

  res.set('WWW-Authenticate', 'Basic realm="Golf Tracker"');
  return res.status(401).send('Authentication required to make changes.');
}

// Persist the DB in a data dir so it survives deploys with a mounted volume.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'golf.db'));

// Migrate older schema versions in place so existing data isn't lost.
const existingTable = db
  .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='entries'")
  .get();
if (existingTable && /game_type/.test(existingTable.sql)) {
  // Oldest schema (game_type, amount_risked, etc.) is not compatible — reset.
  db.exec('DROP TABLE entries');
} else if (existingTable && /side_games/.test(existingTable.sql)) {
  // Previous version of the new schema used "side_games" — rename in place.
  db.exec('ALTER TABLE entries RENAME COLUMN side_games TO side_bets');
}

db.exec(`
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    cost REAL NOT NULL DEFAULT 0,
    scrip REAL NOT NULL DEFAULT 0,
    vegas REAL NOT NULL DEFAULT 0,
    side_bets REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function serializeEntry(row) {
  const total = row.cost + row.scrip + row.vegas + row.side_bets;
  return {
    id: row.id,
    date: row.date,
    cost: row.cost,
    scrip: row.scrip,
    vegas: row.vegas,
    sideBets: row.side_bets,
    total,
  };
}

app.get('/api/entries', (req, res) => {
  const rows = db.prepare('SELECT * FROM entries ORDER BY date DESC, id DESC').all();
  res.json(rows.map(serializeEntry));
});

app.post('/api/entries', requireAuth, (req, res) => {
  const { date, cost, scrip, vegas, sideBets } = req.body || {};

  if (!date) {
    return res.status(400).json({ error: 'date is required' });
  }
  const costVal = -Math.abs(Number(cost) || 0);
  const scripVal = Number(scrip) || 0;
  const vegasVal = Number(vegas) || 0;
  const sideBetsVal = Number(sideBets) || 0;

  const info = db
    .prepare(
      'INSERT INTO entries (date, cost, scrip, vegas, side_bets) VALUES (?, ?, ?, ?, ?)'
    )
    .run(date, costVal, scripVal, vegasVal, sideBetsVal);

  const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(serializeEntry(row));
});

app.put('/api/entries/:id', requireAuth, (req, res) => {
  const { id } = req.params;
  const existing = db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'not found' });

  const { date, cost, scrip, vegas, sideBets } = req.body || {};
  const costVal = cost !== undefined ? -Math.abs(Number(cost) || 0) : existing.cost;
  const scripVal = scrip !== undefined ? Number(scrip) : existing.scrip;
  const vegasVal = vegas !== undefined ? Number(vegas) : existing.vegas;
  const sideBetsVal = sideBets !== undefined ? Number(sideBets) : existing.side_bets;

  db.prepare(
    'UPDATE entries SET date = ?, cost = ?, scrip = ?, vegas = ?, side_bets = ? WHERE id = ?'
  ).run(date || existing.date, costVal, scripVal, vegasVal, sideBetsVal, id);

  const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  res.json(serializeEntry(row));
});

app.delete('/api/entries/:id', requireAuth, (req, res) => {
  const { id } = req.params;
  const info = db.prepare('DELETE FROM entries WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'not found' });
  res.status(204).end();
});

app.get('/api/summary', (req, res) => {
  const row = db
    .prepare(
      `SELECT
         COUNT(*) as rounds,
         COALESCE(SUM(cost), 0) as totalCost,
         COALESCE(SUM(scrip), 0) as totalScrip,
         COALESCE(SUM(vegas), 0) as totalVegas,
         COALESCE(SUM(side_bets), 0) as totalSideBets
       FROM entries`
    )
    .get();
  res.json({
    rounds: row.rounds,
    totalCost: row.totalCost,
    totalScrip: row.totalScrip,
    totalVegas: row.totalVegas,
    totalSideBets: row.totalSideBets,
    net: row.totalCost + row.totalScrip + row.totalVegas + row.totalSideBets,
  });
});

app.get('/health', (req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`Golf tracker running on port ${PORT}`);
});
