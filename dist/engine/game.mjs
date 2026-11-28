export const TARGET_CARDS = ['Q', 'K', 'A'];
export const CARD_META = {
  Q: { id: 'Q', label: 'Q', name: '皇后牌', sub: 'Queen', tone: 'gold' },
  K: { id: 'K', label: 'K', name: '国王牌', sub: 'King', tone: 'amber' },
  A: { id: 'A', label: 'A', name: '王牌', sub: 'Ace', tone: 'emerald' },
  JOKER: { id: 'JOKER', label: '★', name: '小丑牌', sub: '万能真牌', tone: 'joker' },
  DEVIL: { id: 'DEVIL', label: '😈', name: '恶魔牌', sub: '质疑反噬全桌', tone: 'devil' },
};

export class EngineError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(items, rand) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function randomSeed() {
  if (globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}

const byId = (game, id) => game.players.find(p => p.id === id);
const alivePlayers = game => game.players.filter(p => p.alive);
const playersWithCards = game => game.players.filter(p => p.alive && p.hand.length > 0);

function buildDeck(aliveCount, targetCard, devilCard) {
  const scale = aliveCount <= 4 ? 1 : 1.5; // 20 cards for 2-4p, 30 cards for 5-6p
  const qCount = Math.round(6 * scale);
  const kCount = Math.round(6 * scale);
  const aCount = Math.round(6 * scale);
  const jokerCount = Math.round(2 * scale);

  const deck = [
    ...Array(qCount).fill('Q'),
    ...Array(kCount).fill('K'),
    ...Array(aCount).fill('A'),
    ...Array(jokerCount).fill('JOKER'),
  ];
  if (devilCard) {
    const idx = deck.indexOf(targetCard);
    if (idx >= 0) deck[idx] = 'DEVIL';
  }
  return deck;
}

function nextTurnIndex(game, fromIndex) {
  const n = game.players.length;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (fromIndex + offset) % n;
    const p = game.players[idx];
    if (p.alive && p.hand.length > 0) return idx;
  }
  return fromIndex;
}

function mustChallengeNow(game) {
  if (!game.lastPlay) return false;
  const withCards = playersWithCards(game);
  const current = game.players[game.turnIndex];
  return withCards.length === 1 && withCards[0].id === current?.id;
}

function dealNewRound(game, starterIndex, seed) {
  const rand = mulberry32(seed);
  const targetCard = TARGET_CARDS[Math.floor(rand() * TARGET_CARDS.length)];
  const alive = alivePlayers(game);
  const deck = shuffle(buildDeck(alive.length, targetCard, game.options.devilCard), rand);

  let cursor = 0;
  for (const p of game.players) {
    if (p.alive) {
      p.hand = deck.slice(cursor, cursor + 5);
      cursor += 5;
    } else {
      p.hand = [];
    }
  }

  let validStarter = starterIndex % game.players.length;
  if (!game.players[validStarter]?.alive) {
    validStarter = nextTurnIndex(game, validStarter);
  }

  game.round += 1;
  game.phase = 'play';
  game.targetCard = targetCard;
  game.turnIndex = validStarter;
  game.pileCount = 0;
  game.lastPlay = null; // { playerId, count, cards }
  game.roundPlays = []; // Array<{ playerId, count, cards }>
  game.showdown = null;

  const starter = game.players[validStarter];
  game.lastEvent = `第 ${game.round} 轮开始！本轮桌面真牌为「${CARD_META[targetCard].name} (${targetCard})」，由 ${starter.seat}号 ${starter.name} 先出牌。`;
}

export function createGame({
  players,
  options = {},
  mode = 'online', // 'online' | 'ai'
  seed = randomSeed(),
}) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 6) {
    throw new EngineError('骗子酒馆需要 2 至 6 名玩家。', 400);
  }

  const rand = mulberry32(seed);
  const gamePlayers = players.map((p, index) => ({
    id: p.id,
    name: p.name,
    seat: index + 1,
    isAI: Boolean(p.isAI),
    alive: true,
    // Hidden 6-chamber revolver: 1 live bullet in slot 1..6
    bulletSlot: Math.floor(rand() * 6) + 1,
    chambersFired: 0,
    eliminatedRound: null,
    hand: [],
  }));

  const firstIndex = Math.floor(rand() * gamePlayers.length);

  const game = {
    mode,
    startedAt: Date.now(),
    options: {
      devilCard: Boolean(options.devilCard),
    },
    players: gamePlayers,
    round: 0,
    phase: 'play', // 'play' | 'showdown' | 'gameover'
    targetCard: 'A',
    turnIndex: firstIndex,
    pileCount: 0,
    lastPlay: null,
    roundPlays: [],
    showdown: null,
    roundHistory: [], // Completed rounds with full showdown details for replay
    totalShots: 0,
    totalChallenges: 0,
    liarsCaught: 0,
    winnerId: null,
    isGameOver: false,
    lastEvent: '',
    nextSeed: Math.floor(rand() * 0xffffffff) >>> 0,
  };

  dealNewRound(game, firstIndex, game.nextSeed);
  game.nextSeed = (game.nextSeed + 0x9e3779b9) >>> 0;
  return game;
}

function pullTrigger(game, player) {
  player.chambersFired += 1;
  game.totalShots += 1;
  const bang = player.chambersFired >= player.bulletSlot;
  if (bang) {
    player.alive = false;
    player.eliminatedRound = game.round;
  }
  return {
    playerId: player.id,
    seat: player.seat,
    name: player.name,
    chamberNumber: player.chambersFired,
    bang,
  };
}

export function applyAction(prevGame, actorId, action) {
  if (!prevGame) throw new EngineError('当前没有进行中的对局。', 409);
  if (prevGame.phase === 'gameover') throw new EngineError('本局游戏已经结束。', 409);
  if (!action || typeof action.type !== 'string') throw new EngineError('无效的操作。', 400);

  const actor = byId(prevGame, actorId);
  if (!actor) throw new EngineError('你不是本局参与者。', 403);

  const game = structuredClone(prevGame);
  const me = byId(game, actorId);

  if (action.type === 'NEXT_ROUND') {
    if (game.phase !== 'showdown') throw new EngineError('当前不在开牌结算阶段。', 409);
    const alive = alivePlayers(game);
    if (alive.length <= 1) {
      game.phase = 'gameover';
      game.isGameOver = true;
      game.winnerId = alive[0]?.id ?? null;
      return game;
    }
    const nextStart = game.showdown?.nextStarterIndex ?? 0;
    dealNewRound(game, nextStart, game.nextSeed);
    game.nextSeed = (game.nextSeed + 0x9e3779b9) >>> 0;
    return game;
  }

  if (game.phase !== 'play') throw new EngineError('当前不是出牌阶段。', 409);
  const current = game.players[game.turnIndex];
  if (current.id !== me.id) throw new EngineError('还没轮到你行动。', 409);

  if (action.type === 'PLAY_CARDS') {
    if (mustChallengeNow(game)) {
      throw new EngineError('你是最后一名持牌玩家，必须拍桌喊「骗子」开牌！', 400);
    }
    const indices = Array.isArray(action.indices)
      ? [...new Set(action.indices.map(Number))].filter(i => Number.isInteger(i))
      : [];
    if (indices.length < 1 || indices.length > 3) {
      throw new EngineError('每次必须打出 1 至 3 张牌。', 400);
    }
    if (indices.some(i => i < 0 || i >= me.hand.length)) {
      throw new EngineError('所选手牌无效。', 400);
    }

    const playedCards = indices.map(i => me.hand[i]);
    if (playedCards.includes('DEVIL') && playedCards.length > 1) {
      throw new EngineError('恶魔牌必须单独打出（一次仅能出 1 张）。', 400);
    }

    // Remove played cards from highest index down
    const sortedDesc = [...indices].sort((a, b) => b - a);
    for (const idx of sortedDesc) me.hand.splice(idx, 1);

    const playEntry = {
      playerId: me.id,
      count: playedCards.length,
      cards: playedCards,
    };
    game.lastPlay = playEntry;
    game.pileCount += playedCards.length;
    game.roundPlays.push(playEntry);

    const nextIdx = nextTurnIndex(game, game.turnIndex);
    game.turnIndex = nextIdx;
    const nextPlayer = game.players[nextIdx];

    const forced = mustChallengeNow(game);
    game.lastEvent = forced
      ? `${me.seat}号 ${me.name} 盖下了 ${playedCards.length} 张「${game.targetCard}」并打空手牌！${nextPlayer.seat}号 ${nextPlayer.name} 必须开牌质疑！`
      : `${me.seat}号 ${me.name} 声称打出了 ${playedCards.length} 张「${game.targetCard}」，轮到 ${nextPlayer.seat}号 ${nextPlayer.name}。`;
    return game;
  }

  if (action.type === 'CALL_LIAR') {
    if (!game.lastPlay) throw new EngineError('桌上还没有牌，无法喊「骗子」。', 400);

    const accused = byId(game, game.lastPlay.playerId);
    const cards = game.lastPlay.cards;
    const isDevil = cards.length === 1 && cards[0] === 'DEVIL';
    const isTruth = isDevil || cards.every(c => c === game.targetCard || c === 'JOKER');
    const isLiar = !isTruth;

    game.totalChallenges += 1;
    if (isLiar) game.liarsCaught += 1;

    let punishedPlayers = [];
    if (isDevil) {
      punishedPlayers = alivePlayers(game).filter(p => p.id !== accused.id);
    } else if (isLiar) {
      punishedPlayers = [accused];
    } else {
      punishedPlayers = [me];
    }

    const rouletteResults = punishedPlayers.map(p => pullTrigger(game, p));
    const deadNames = rouletteResults.filter(r => r.bang).map(r => `${r.seat}号 ${r.name}`);
    const survivedNames = rouletteResults.filter(r => !r.bang).map(r => `${r.seat}号 ${r.name}`);

    const revealedLabel = cards.map(c => CARD_META[c]?.name || c).join('、');
    let verdictText;
    if (isDevil) {
      verdictText = `${me.seat}号 ${me.name} 质疑了「恶魔牌」！全桌除 ${accused.seat}号 ${accused.name} 外皆受罚扣动扳机！`;
    } else if (isLiar) {
      verdictText = `${me.seat}号 ${me.name} 抓包成功！${accused.seat}号 ${accused.name} 摊开【${revealedLabel}】，撒谎受罚！`;
    } else {
      verdictText = `${me.seat}号 ${me.name} 质疑失败！${accused.seat}号 ${accused.name} 摊开【${revealedLabel}】全为真牌，质疑者受罚！`;
    }

    const shotText = [
      deadNames.length ? `💥 砰！${deadNames.join('、')} 中弹出局！` : '',
      survivedNames.length ? `🔫 咔哒！${survivedNames.join('、')} 逃过一劫。` : '',
    ].filter(Boolean).join(' ');

    // Choose next starter: accused if alive else next alive after accused
    const accusedIdx = game.players.findIndex(p => p.id === accused.id);
    const nextStarterIndex = accused.alive ? accusedIdx : nextTurnIndex(game, accusedIdx);

    const showdown = {
      round: game.round,
      targetCard: game.targetCard,
      challengerId: me.id,
      accusedId: accused.id,
      revealedCards: [...cards],
      isLiar,
      isDevil,
      rouletteResults,
      verdictText,
      shotText,
      nextStarterIndex,
    };

    game.showdown = showdown;
    game.roundHistory.push({
      round: game.round,
      targetCard: game.targetCard,
      plays: game.roundPlays.map(pl => ({ playerId: pl.playerId, count: pl.count, cards: [...pl.cards] })),
      challengerId: me.id,
      accusedId: accused.id,
      revealedCards: [...cards],
      isLiar,
      isDevil,
      rouletteResults,
    });

    const survivors = alivePlayers(game);
    if (survivors.length <= 1) {
      const winner = survivors[0] || accused;
      game.phase = 'gameover';
      game.isGameOver = true;
      game.winnerId = winner.id;
      game.lastEvent = `${verdictText} ${shotText} 🏆 ${winner.seat}号 ${winner.name} 成为酒馆最后的赢家！`;
    } else {
      game.phase = 'showdown';
      game.lastEvent = `${verdictText} ${shotText}`;
    }
    return game;
  }

  throw new EngineError('不支持的操作类型。', 400);
}

/**
 * Strictly redacted per-player view.
 * NEVER exposes other players' cards, hidden face-down cards, or bulletSlot!
 */
export function viewForPlayer(game, viewerId) {
  if (!game) return null;
  const viewer = byId(game, viewerId);
  const revealed = game.phase === 'gameover';

  const players = game.players.map(p => ({
    id: p.id,
    name: p.name,
    seat: p.seat,
    isAI: p.isAI,
    alive: p.alive,
    chambersFired: p.chambersFired,
    eliminatedRound: p.eliminatedRound,
    handCount: p.hand.length,
    // NEVER reveal bulletSlot until gameover!
    bulletSlot: revealed ? p.bulletSlot : null,
  }));

  const currentPlayer = game.players[game.turnIndex] || null;
  const isYourTurn = Boolean(viewer && game.phase === 'play' && currentPlayer?.id === viewer.id);
  const mustChallenge = isYourTurn && mustChallengeNow(game);

  return {
    mode: game.mode,
    options: game.options,
    round: game.round,
    phase: game.phase,
    targetCard: game.targetCard,
    turnPlayerId: currentPlayer?.id ?? null,
    isYourTurn,
    mustChallenge,
    pileCount: game.pileCount,
    lastPlay: game.lastPlay
      ? {
          playerId: game.lastPlay.playerId,
          count: game.lastPlay.count,
        }
      : null,
    players,
    self: viewer
      ? {
          id: viewer.id,
          name: viewer.name,
          seat: viewer.seat,
          alive: viewer.alive,
          chambersFired: viewer.chambersFired,
          hand: [...viewer.hand],
        }
      : null,
    showdown: game.showdown,
    roundHistory: game.roundHistory,
    totalShots: game.totalShots,
    totalChallenges: game.totalChallenges,
    liarsCaught: game.liarsCaught,
    winnerId: game.winnerId,
    isGameOver: game.isGameOver,
    lastEvent: game.lastEvent,
  };
}
