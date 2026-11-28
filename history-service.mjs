import { beijingDateKey } from './stats-service.mjs';

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

export function beijingTimeText(timestamp = Date.now()) {
  const d = new Date(timestamp + BEIJING_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export function buildMatchRecord(room, finishedAt = Date.now()) {
  const g = room?.game;
  if (!g || !g.isGameOver) return null;

  const id = `lb_${finishedAt.toString(36)}_${room.id.toLowerCase()}`;
  const startedAt = g.startedAt || null;
  const durationSec = startedAt ? Math.max(1, Math.round((finishedAt - startedAt) / 1000)) : null;
  const winner = g.players.find(p => p.id === g.winnerId);

  const players = g.players.map(p => ({
    id: p.id,
    seat: p.seat,
    name: p.name,
    alive: p.alive,
    chambersFired: p.chambersFired,
    bulletSlot: p.bulletSlot,
    eliminatedRound: p.eliminatedRound,
  }));

  return {
    id,
    gameType: 'liars-bar',
    roomId: room.id,
    date: beijingDateKey(finishedAt),
    timeText: beijingTimeText(finishedAt),
    startedAt,
    finishedAt,
    durationSec,
    playerCount: players.length,
    rounds: g.round,
    devilCard: Boolean(g.options?.devilCard),
    winnerId: g.winnerId,
    winnerName: winner?.name || '',
    totalShots: g.totalShots,
    totalChallenges: g.totalChallenges,
    liarsCaught: g.liarsCaught,
    players,
    roundHistory: g.roundHistory,
  };
}

export function matchSummaryItem(record) {
  return {
    id: record.id,
    roomId: record.roomId,
    date: record.date,
    timeText: record.timeText,
    durationSec: record.durationSec,
    playerCount: record.playerCount,
    rounds: record.rounds,
    devilCard: record.devilCard,
    winnerName: record.winnerName,
    totalShots: record.totalShots,
    liarsCaught: record.liarsCaught,
    players: record.players.map(({ seat, name, alive, chambersFired }) => ({
      seat,
      name,
      alive,
      chambersFired,
    })),
  };
}

export function ensureHistoryTable(sql) {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      finished_at INTEGER NOT NULL,
      date TEXT NOT NULL,
      summary TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_matches_finished_at ON matches (finished_at DESC);
  `);
}

export function saveMatchSqlite(sql, record) {
  ensureHistoryTable(sql);
  sql.exec(
    `INSERT OR REPLACE INTO matches (id, finished_at, date, summary, payload) VALUES (?, ?, ?, ?, ?)`,
    record.id,
    record.finishedAt,
    record.date,
    JSON.stringify(matchSummaryItem(record)),
    JSON.stringify(record),
  );
}

export function listMatchesSqlite(sql, { limit = 30, offset = 0 } = {}) {
  ensureHistoryTable(sql);
  const lim = Math.max(1, Math.min(100, Number(limit) || 30));
  const off = Math.max(0, Number(offset) || 0);
  const totalRow = [...sql.exec(`SELECT COUNT(*) AS cnt FROM matches`)][0];
  const rows = [...sql.exec(
    `SELECT summary FROM matches ORDER BY finished_at DESC LIMIT ? OFFSET ?`,
    lim,
    off,
  )];
  return {
    total: Number(totalRow?.cnt ?? 0),
    matches: rows.map(r => JSON.parse(r.summary)),
  };
}

export function getMatchSqlite(sql, id) {
  ensureHistoryTable(sql);
  const rows = [...sql.exec(`SELECT payload FROM matches WHERE id = ?`, id)];
  if (!rows.length) return null;
  return JSON.parse(rows[0].payload);
}
