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

db.exec(`
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    game_type TEXT NOT NULL,
    amount_risked REAL NOT NULL DEFAULT 0,
    amount_won REAL NOT NULL DEFAULT 0,
    amount_lost REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function serializeEntry(row) {
  return {
    id: row.id,
    date: row.date,
    gameType: row.game_type,
    amountRisked: row.amount_risked,
    amountWon: row.amount_won,
    amountLost: row.amount_lost,
    net: row.amount_won - row.amount_lost,
  };
}

app.get('/api/entries', (req, res) => {
  const rows = db.prepare('SELECT * FROM entries ORDER BY date DESC, id DESC').all();
  res.json(rows.map(serializeEntry));
});

app.post('/api/entries', (req, res) => {
  const { date, gameType, amountRisked, amountWon, amountLost } = req.body || {};

  if (!date || !gameType) {
    return res.status(400).json({ error: 'date and gameType are required' });
  }
  const risked = Number(amountRisked) || 0;
  const won = Number(amountWon) || 0;
  const lost = Number(amountLost) || 0;
  if (risked < 0 || won < 0 || lost < 0) {
    return res.status(400).json({ error: 'amounts must be non-negative' });
  }

  const info = db
    .prepare(
      'INSERT INTO entries (date, game_type, amount_risked, amount_won, amount_lost) VALUES (?, ?, ?, ?, ?)'
    )
    .run(date, gameType, risked, won, lost);

  const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(serializeEntry(row));
});

app.put('/api/entries/:id', (req, res) => {
  const { id } = req.params;
  const existing = db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'not found' });

  const { date, gameType, amountRisked, amountWon, amountLost } = req.body || {};
  const risked = amountRisked !== undefined ? Number(amountRisked) : existing.amount_risked;
  const won = amountWon !== undefined ? Number(amountWon) : existing.amount_won;
  const lost = amountLost !== undefined ? Number(amountLost) : existing.amount_lost;

  db.prepare(
    'UPDATE entries SET date = ?, game_type = ?, amount_risked = ?, amount_won = ?, amount_lost = ? WHERE id = ?'
  ).run(date || existing.date, gameType || existing.game_type, risked, won, lost, id);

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
         COALESCE(SUM(amount_won), 0) as totalWon,
         COALESCE(SUM(amount_lost), 0) as totalLost,
         COALESCE(SUM(amount_risked), 0) as totalRisked
       FROM entries`
    )
    .get();
  res.json({
    rounds: row.rounds,
    totalWon: row.totalWon,
    totalLost: row.totalLost,
    totalRisked: row.totalRisked,
    net: row.totalWon - row.totalLost,
  });
});

app.get('/health', (req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`Golf tracker running on port ${PORT}`);
});
