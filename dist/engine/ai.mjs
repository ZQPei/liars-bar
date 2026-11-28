// Tavern AI decision-making for solo Liar's Bar games.

export function chooseAiAction(game, botId) {
  const bot = game.players.find(p => p.id === botId);
  if (!bot || !bot.alive || game.phase !== 'play') return null;

  const withCards = game.players.filter(p => p.alive && p.hand.length > 0);
  const mustChallenge = Boolean(game.lastPlay && withCards.length === 1 && withCards[0].id === bot.id);
  if (mustChallenge) return { type: 'CALL_LIAR' };

  const target = game.targetCard;
  const hand = bot.hand;
  const truthIndices = [];
  const bluffIndices = [];
  let devilIndex = -1;

  for (let i = 0; i < hand.length; i++) {
    if (hand[i] === 'DEVIL') devilIndex = i;
    else if (hand[i] === target || hand[i] === 'JOKER') truthIndices.push(i);
    else bluffIndices.push(i);
  }

  // Decide whether to call LIAR on previous play
  if (game.lastPlay) {
    const claimed = game.lastPlay.count;
    const prevPlayer = game.players.find(p => p.id === game.lastPlay.playerId);
    const prevEmptied = prevPlayer && prevPlayer.hand.length === 0;
    const totalClaimedPlusMine = game.pileCount + truthIndices.length;

    let callProb = 0.14;
    if (claimed === 3) callProb += 0.34;
    else if (claimed === 2) callProb += 0.14;
    if (totalClaimedPlusMine >= 7) callProb += 0.32;
    else if (totalClaimedPlusMine >= 5) callProb += 0.16;
    if (prevEmptied) callProb += 0.25;
    if (truthIndices.length === 0 && hand.length <= 2) callProb += 0.2;
    // Slightly more cautious if bot already fired 4+ chambers
    if (bot.chambersFired >= 4 && callProb < 0.75) callProb -= 0.12;

    if (Math.random() < Math.max(0.05, Math.min(0.92, callProb))) {
      return { type: 'CALL_LIAR' };
    }
  }

  // Play Devil card as a spicy trap when holding it and not the last card
  if (devilIndex >= 0 && (Math.random() < 0.45 || hand.length === 1)) {
    return { type: 'PLAY_CARDS', indices: [devilIndex] };
  }

  // Prefer playing 1-2 truth cards if available
  if (truthIndices.length > 0) {
    const count = truthIndices.length >= 2 && Math.random() < 0.55 ? 2 : 1;
    // Occasionally mix 1 bluff card with 1 truth card to thin hand
    if (count === 1 && bluffIndices.length > 0 && Math.random() < 0.22) {
      return { type: 'PLAY_CARDS', indices: [truthIndices[0], bluffIndices[0]] };
    }
    return { type: 'PLAY_CARDS', indices: truthIndices.slice(0, count) };
  }

  // Pure bluff: play 1 (usually) or 2 cards
  const count = bluffIndices.length >= 2 && Math.random() < 0.32 ? 2 : 1;
  return { type: 'PLAY_CARDS', indices: bluffIndices.slice(0, count) };
}
