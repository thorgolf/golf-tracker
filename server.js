const express = require('express');
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const app = express();
const PORT = process.env.PORT || 3000;

// Persist the DB in a data dir so it survives deploys with a mounted volume.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'golf.db'));

// If an older version of this app created the previous schema (game_type,
// amount_risked, etc.), drop it — the new schema below is not compatible.
const existingTable = db
  .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='entries'")
  .get();
if (existingTable && /game_type/.test(existingTable.sql)) {
  db.exec('DROP TABLE entries');
}

db.exec(`
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    cost REAL NOT NULL DEFAULT 0,
    scrip REAL NOT NULL DEFAULT 0,
    vegas REAL NOT NULL DEFAULT 0,
    side_games REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function serializeEntry(row) {
  const total = row.cost + row.scrip + row.vegas + row.side_games;
  return {
    id: row.id,
    date: row.date,
    cost: row.cost,
    scrip: row.scrip,
    vegas: row.vegas,
    sideGames: row.side_games,
    total,
  };
}

app.get('/api/entries', (req, res) => {
  const rows = db.prepare('SELECT * FROM entries ORDER BY date DESC, id DESC').all();
  res.json(rows.map(serializeEntry));
});

app.post('/api/entries', (req, res) => {
  const { date, cost, scrip, vegas, sideGames } = req.body || {};

  if (!date) {
    return res.status(400).json({ error: 'date is required' });
  }
  const costVal = Number(cost) || 0;
  const scripVal = Number(scrip) || 0;
  const vegasVal = Number(vegas) || 0;
  const sideGamesVal = Number(sideGames) || 0;

  const info = db
    .prepare(
      'INSERT INTO entries (date, cost, scrip, vegas, side_games) VALUES (?, ?, ?, ?, ?)'
    )
    .run(date, costVal, scripVal, vegasVal, sideGamesVal);

  const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(serializeEntry(row));
});

app.put('/api/entries/:id', (req, res) => {
  const { id } = req.params;
  const existing = db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'not found' });

  const { date, cost, scrip, vegas, sideGames } = req.body || {};
  const costVal = cost !== undefined ? Number(cost) : existing.cost;
  const scripVal = scrip !== undefined ? Number(scrip) : existing.scrip;
  const vegasVal = vegas !== undefined ? Number(vegas) : existing.vegas;
  const sideGamesVal = sideGames !== undefined ? Number(sideGames) : existing.side_games;

  db.prepare(
    'UPDATE entries SET date = ?, cost = ?, scrip = ?, vegas = ?, side_games = ? WHERE id = ?'
  ).run(date || existing.date, costVal, scripVal, vegasVal, sideGamesVal, id);

  const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  res.json(serializeEntry(row));
});

app.delete('/api/entries/:id', (req, res) => {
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
         COALESCE(SUM(side_games), 0) as totalSideGames
       FROM entries`
    )
    .get();
  res.json({
    rounds: row.rounds,
    totalCost: row.totalCost,
    totalScrip: row.totalScrip,
    totalVegas: row.totalVegas,
    totalSideGames: row.totalSideGames,
    net: row.totalCost + row.totalScrip + row.totalVegas + row.totalSideGames,
  });
});

app.get('/health', (req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`Golf tracker running on port ${PORT}`);
});
