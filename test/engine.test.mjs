import test from 'node:test';
import assert from 'node:assert/strict';

import { applyAction, createGame, viewForPlayer } from '../dist/engine/game.mjs';
import { chooseAiAction } from '../dist/engine/ai.mjs';
import { createRoom, newRoomId, roomCodePattern, roomRequest } from '../room-service.mjs';
import { applyStatsEvent, buildStatsReport, createEmptyStats } from '../stats-service.mjs';

function makePlayers(n) {
  return Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `赌徒${i + 1}` }));
}

test('privacy redaction: players cannot see others hands, face-down cards, or bulletSlot before gameover', () => {
  const game = createGame({ players: makePlayers(4), seed: 101 });
  const p1 = game.players[game.turnIndex];
  const p2 = game.players[(game.turnIndex + 1) % 4];

  const v2Before = viewForPlayer(game, p2.id);
  assert.equal(v2Before.self.hand.length, 5);
  assert.ok(v2Before.players.every(p => p.bulletSlot === null));

  const afterPlay = applyAction(game, p1.id, { type: 'PLAY_CARDS', indices: [0, 1] });
  const v2After = viewForPlayer(afterPlay, p2.id);
  assert.equal(v2After.lastPlay.count, 2);
  assert.equal(v2After.lastPlay.cards, undefined);
});

test('truth vs bluff challenge & 6-chamber Russian roulette elimination to winner', () => {
  // 2 players with forced deterministic bulletSlot=1 so first penalty kills immediately!
  let game = createGame({ players: makePlayers(2), seed: 2026 });
  const pA = game.players[game.turnIndex];
  const pB = game.players[(game.turnIndex + 1) % 2];
  pA.bulletSlot = 1;
  pB.bulletSlot = 1;
  // Give pA a guaranteed non-target bluff card at index 0
  const fake = game.targetCard === 'A' ? 'Q' : 'A';
  pA.hand = [fake, fake, fake, fake, fake];

  game = applyAction(game, pA.id, { type: 'PLAY_CARDS', indices: [0] });
  game = applyAction(game, pB.id, { type: 'CALL_LIAR' });

  assert.equal(game.isGameOver, true);
  assert.equal(game.winnerId, pB.id);
  assert.equal(game.liarsCaught, 1);
  assert.equal(game.totalShots, 1);
});

test('devil card must be played alone and punishes all other alive players on challenge', () => {
  let game = createGame({ players: makePlayers(3), options: { devilCard: true }, seed: 77 });
  const p1 = game.players[game.turnIndex];
  const p2 = game.players[(game.turnIndex + 1) % 3];
  const p3 = game.players[(game.turnIndex + 2) % 3];
  p1.bulletSlot = 6;
  p2.bulletSlot = 6;
  p3.bulletSlot = 6;
  p1.hand = ['DEVIL', 'Q', 'K', 'A', 'Q'];

  // Playing DEVIL with another card must fail
  assert.throws(
    () => applyAction(game, p1.id, { type: 'PLAY_CARDS', indices: [0, 1] }),
    /恶魔牌必须单独打出/,
  );

  game = applyAction(game, p1.id, { type: 'PLAY_CARDS', indices: [0] });
  game = applyAction(game, p2.id, { type: 'CALL_LIAR' });

  assert.equal(game.phase, 'showdown');
  assert.equal(game.showdown.isDevil, true);
  assert.equal(game.showdown.rouletteResults.length, 2);
  // Both p2 and p3 fired 1 chamber, p1 fired 0!
  assert.equal(game.players.find(p => p.id === p1.id).chambersFired, 0);
  assert.equal(game.players.find(p => p.id === p2.id).chambersFired, 1);
  assert.equal(game.players.find(p => p.id === p3.id).chambersFired, 1);

  // Next round deals fresh 5 cards to all survivors
  game = applyAction(game, p1.id, { type: 'NEXT_ROUND' });
  assert.equal(game.phase, 'play');
  assert.equal(game.round, 2);
  assert.ok(game.players.every(p => p.hand.length === 5));
});

test('mustChallenge rule triggers when only 1 player has cards left', () => {
  let game = createGame({ players: makePlayers(2), seed: 55 });
  const p1 = game.players[game.turnIndex];
  const p2 = game.players[(game.turnIndex + 1) % 2];
  p1.hand = ['A', 'K'];
  p2.hand = ['Q', 'Q'];

  game = applyAction(game, p1.id, { type: 'PLAY_CARDS', indices: [0, 1] });
  const v2 = viewForPlayer(game, p2.id);
  assert.equal(v2.mustChallenge, true);
  assert.throws(
    () => applyAction(game, p2.id, { type: 'PLAY_CARDS', indices: [0] }),
    /必须拍桌喊/,
  );
});

test('AI can play a complete 4-player game to completion without error', () => {
  let game = createGame({
    players: makePlayers(4).map(p => ({ ...p, isAI: true })),
    options: { devilCard: true },
    mode: 'ai',
    seed: 999,
  });
  let steps = 0;
  while (!game.isGameOver && steps < 200) {
    steps++;
    if (game.phase === 'showdown') {
      game = applyAction(game, game.players[0].id, { type: 'NEXT_ROUND' });
    } else {
      const cur = game.players[game.turnIndex];
      const act = chooseAiAction(game, cur.id);
      assert.ok(act);
      game = applyAction(game, cur.id, act);
    }
  }
  assert.equal(game.isGameOver, true);
  assert.ok(game.winnerId);
});

test('room-service archives completed match record and updates stats', () => {
  const code = newRoomId();
  assert.match(code, roomCodePattern);
  const created = createRoom(code, { name: '老王' }, 'https://zqlab.top/game/liars-bar/', 'v1');
  const room = created.room;
  const auth1 = 'Bearer ' + created.body.token;
  const j2 = roomRequest(room, {
    method: 'POST',
    endpoint: 'join',
    data: { name: '老李' },
    publicOrigin: 'https://zqlab.top/game/liars-bar/',
    visitorHash: 'v2',
  });
  const auth2 = 'Bearer ' + j2.body.token;

  const started = roomRequest(room, {
    method: 'POST',
    endpoint: 'start',
    data: {},
    authorization: auth1,
    publicOrigin: 'https://zqlab.top/game/liars-bar/',
  });
  assert.equal(started.statsEvents[0].type, 'game_started');

  // Force 1-bullet sudden death to verify match archive
  room.game.players[0].bulletSlot = 1;
  room.game.players[1].bulletSlot = 1;
  const firstIdx = room.game.turnIndex;
  const firstAuth = firstIdx === 0 ? auth1 : auth2;
  const secondAuth = firstIdx === 0 ? auth2 : auth1;

  roomRequest(room, {
    method: 'POST',
    endpoint: 'action',
    data: { action: { type: 'PLAY_CARDS', indices: [0] } },
    authorization: firstAuth,
    publicOrigin: 'https://zqlab.top/game/liars-bar/',
  });
  const endRes = roomRequest(room, {
    method: 'POST',
    endpoint: 'action',
    data: { action: { type: 'CALL_LIAR' } },
    authorization: secondAuth,
    publicOrigin: 'https://zqlab.top/game/liars-bar/',
  });
  assert.equal(endRes.body.room.state.isGameOver, true);
  assert.ok(endRes.matchRecord);
  assert.equal(endRes.matchRecord.roundHistory.length, 1);

  let stats = createEmptyStats();
  stats = applyStatsEvent(stats, { type: 'room_created', visitorHash: 'v1' });
  stats = applyStatsEvent(stats, started.statsEvents[0]);
  stats = applyStatsEvent(stats, endRes.statsEvents[0]);
  const report = buildStatsReport(stats, { days: 7 });
  assert.equal(report.today.uniquePlayers, 2);
  assert.equal(report.totals.gamesFinished, 1);
  assert.equal(report.totals.totalShots, 1);
});
