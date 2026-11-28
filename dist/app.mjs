import {
  CARD_META,
  applyAction,
  createGame,
  viewForPlayer,
} from './engine/game.mjs';
import { chooseAiAction } from './engine/ai.mjs';
import { generateQrSvg } from './qr.mjs';

const appEl = document.querySelector('#app');
const modalEl = document.querySelector('#modal');
const toastEl = document.querySelector('#toast');
const topbarRoomBtn = document.querySelector('#topbar-room-btn');
const soundBtn = document.querySelector('#sound-btn');
const statsBtn = document.querySelector('#stats-btn');
const rulesBtn = document.querySelector('#rules-btn');
const themeBtn = document.querySelector('#theme-btn');
const brandHomeBtn = document.querySelector('#brand-home');

const ROOM_SERVER = document.querySelector('meta[name="room-server"]')?.content?.trim() || '';
const SESSION_KEY = 'liars-bar.online.session';
const VISITOR_KEY = 'liars-bar.visitor.id';
const NICK_KEY = 'liars-bar.nickname';
const THEME_KEY = 'play-hub-theme';
const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;

const esc = value =>
  String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);

const normalizeCode = raw => String(raw ?? '').trim().toUpperCase();

const state = {
  screen: 'home', // 'home' | 'lobby' | 'game'
  playMode: 'online', // 'online' | 'ai'
  onlineAvailable: null,
  serverError: '',
  room: null,
  token: '',
  requestedRoom: '',
  nickname: loadString(NICK_KEY, ''),
  createDevil: false,
  aiDevil: false,
  aiPlayersCount: 4,
  localGame: null,
  aiTimer: null,
  selectedIndices: [],
  soundEnabled: true,
  sending: false,
  disconnected: false,
  pollTimer: null,
  lastPhaseKey: '',
  lastShowdownKey: '',
  activeMatch: null,
};

function loadString(key, fallback = '') {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function saveString(key, value) {
  try { localStorage.setItem(key, value); } catch {}
}
function readSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
}
function getRoomToken(code) { return loadString(`${SESSION_KEY}.${code}`, ''); }
function saveRoomSession(code, token) {
  saveString(SESSION_KEY, JSON.stringify({ id: code }));
  saveString(`${SESSION_KEY}.${code}`, token);
}
function clearRoomSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch {}
}
function getVisitorId() {
  let id = loadString(VISITOR_KEY, '');
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    id = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    saveString(VISITOR_KEY, id);
  }
  return id;
}

let toastTimer = null;
function showToast(text, isError = false) {
  clearTimeout(toastTimer);
  toastEl.textContent = text;
  toastEl.classList.toggle('error', isError);
  toastEl.hidden = false;
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, isError ? 3400 : 2200);
}

// --- Synthesized Tavern Sound Effects (Zero External Assets) ---
let audioCtx = null;
function playSfx(kind) {
  if (!state.soundEnabled) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    const now = audioCtx.currentTime;

    if (kind === 'card') {
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.05);
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(g); g.connect(audioCtx.destination);
      osc.start(now); osc.stop(now + 0.065);
    } else if (kind === 'click') {
      // Metallic revolver dry-fire click
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1100, now);
      osc.frequency.exponentialRampToValueAtTime(280, now + 0.04);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(g); g.connect(audioCtx.destination);
      osc.start(now); osc.stop(now + 0.05);
    } else if (kind === 'bang') {
      // Revolver gunshot boom (filtered noise + low punch)
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(32, now + 0.28);
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(g); g.connect(audioCtx.destination);
      osc.start(now); osc.stop(now + 0.32);
    }
  } catch {}
}

function updateSoundBtn() {
  soundBtn.textContent = state.soundEnabled ? '音效:开' : '音效:关';
  soundBtn.setAttribute('aria-pressed', String(state.soundEnabled));
}
soundBtn.addEventListener('click', () => {
  state.soundEnabled = !state.soundEnabled;
  updateSoundBtn();
  if (state.soundEnabled) playSfx('card');
});
updateSoundBtn();

// --- Theme Sync ---
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
function isDarkTheme() {
  const explicit = document.documentElement.dataset.theme;
  if (explicit === 'dark') return true;
  if (explicit === 'light') return false;
  return systemDark.matches;
}
function updateThemeButton() {
  const dark = isDarkTheme();
  themeBtn.textContent = dark ? '浅色' : '深色';
  themeBtn.setAttribute('aria-pressed', String(dark));
}
themeBtn.addEventListener('click', () => {
  const next = isDarkTheme() ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  saveString(THEME_KEY, next);
  updateThemeButton();
});
systemDark.addEventListener('change', updateThemeButton);
updateThemeButton();

// --- Network ---
function apiOrigin() { return ROOM_SERVER || location.origin; }

async function apiRequest(path, body = null, seatToken = '') {
  const response = await fetch(new URL(path, apiOrigin()), {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body ? { 'Content-Type': 'application/json', 'X-Visitor-Id': getVisitorId() } : {}),
      ...(seatToken ? { Authorization: 'Bearer ' + seatToken } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(7000),
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('联机服务尚未启动。');
  }
  const data = await response.json();
  if (!response.ok) {
    const err = new Error(data.error || '请求失败，请重试。');
    err.status = response.status;
    throw err;
  }
  return data;
}

async function checkServerHealth() {
  try {
    const data = await apiRequest('/api/health');
    state.onlineAvailable = Boolean(data?.online);
    state.serverError = '';
  } catch {
    state.onlineAvailable = false;
    state.serverError = ROOM_SERVER
      ? '公网联机服务器暂时无法连通，请稍后重试。'
      : '当前为纯静态页面，尚未配置公网联机房间服务。';
  }
}

function inviteUrl(room = state.room) {
  if (!room) return '';
  const base = room.publicOrigin || (location.origin + location.pathname);
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', room.id);
  return url.href;
}

function setUrlRoom(code) {
  const url = new URL(location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  history.replaceState(null, '', url);
}

function stopPolling() { clearTimeout(state.pollTimer); state.pollTimer = null; }
function schedulePoll() {
  stopPolling();
  if (!state.room) return;
  state.pollTimer = setTimeout(pollRoom, document.hidden ? 4500 : 1100);
}

function stopAiTimer() { clearTimeout(state.aiTimer); state.aiTimer = null; }

function currentView() {
  if (state.playMode === 'online') return state.room?.state || null;
  if (state.localGame) return viewForPlayer(state.localGame, 'human');
  return null;
}

function triggerShowdownSound(g) {
  if (!g?.showdown) return;
  const key = `${g.showdown.round}:${g.showdown.challengerId}:${g.showdown.accusedId}`;
  if (key === state.lastShowdownKey) return;
  state.lastShowdownKey = key;
  const anyBang = g.showdown.rouletteResults?.some(r => r.bang);
  playSfx(anyBang ? 'bang' : 'click');
}

function applyRoomSnapshot(nextRoom) {
  if (!nextRoom) return;
  if (state.room && state.room.id === nextRoom.id && state.room.revision >= nextRoom.revision) return;

  const prevPile = state.room?.state?.pileCount ?? 0;
  const g = nextRoom.state;
  const nextPhaseKey = g ? `${g.phase}:${g.round}:${g.turnPlayerId}:${g.pileCount}` : 'lobby';

  state.room = nextRoom;
  state.playMode = 'online';
  state.screen = g ? 'game' : 'lobby';

  if (nextPhaseKey !== state.lastPhaseKey) {
    state.selectedIndices = [];
    state.lastPhaseKey = nextPhaseKey;
  }
  if (g) {
    if (g.phase === 'showdown' || g.phase === 'gameover') triggerShowdownSound(g);
    else if (g.pileCount > prevPile) playSfx('card');
  }
  render();
}

async function pollRoom() {
  const current = state.room;
  if (!current) return;
  try {
    const data = await apiRequest(`/api/rooms/${current.id}?since=${current.revision}`, null, state.token);
    if (state.room?.id !== current.id) return;
    if (state.disconnected) { state.disconnected = false; render(); }
    if (data.room) applyRoomSnapshot(data.room);
  } catch (err) {
    if (state.room?.id !== current.id) return;
    if (err.status === 404 || err.status === 401) {
      stopPolling();
      state.room = null;
      state.token = '';
      state.screen = 'home';
      setUrlRoom('');
      showToast(err.message || '房间已失效。', true);
      render();
      return;
    }
    if (!state.disconnected) { state.disconnected = true; render(); }
  } finally {
    if (state.room) schedulePoll();
  }
}

async function postRoom(endpoint, body = {}) {
  if (!state.room || state.sending) return;
  state.sending = true;
  render();
  try {
    const data = await apiRequest(`/api/rooms/${state.room.id}/${endpoint}`, body, state.token);
    if (data.left) {
      stopPolling();
      state.room = null;
      state.token = '';
      state.screen = 'home';
      clearRoomSession();
      setUrlRoom('');
      showToast('已退出房间。');
      return;
    }
    if (data.room) applyRoomSnapshot(data.room);
  } catch (err) {
    showToast(err.message || '操作失败，请重试。', true);
    if (err.status === 409) void pollRoom();
  } finally {
    state.sending = false;
    render();
  }
}

async function tryResumeRoom(code) {
  const normalized = normalizeCode(code);
  if (!ROOM_CODE_RE.test(normalized)) return false;
  const savedToken = getRoomToken(normalized);
  if (!savedToken) return false;
  try {
    const data = await apiRequest(`/api/rooms/${normalized}`, null, savedToken);
    if (data.room) {
      state.token = savedToken;
      state.requestedRoom = '';
      setUrlRoom(data.room.id);
      applyRoomSnapshot(data.room);
      schedulePoll();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

async function copyText(text, okMessage = '已复制到剪贴板') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMessage);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast(okMessage); }
    catch { showToast('请手动长按复制。', true); }
    ta.remove();
  }
}

// --- Solo AI Tavern Mode ---
const AI_CAST = ['狐狸老K(AI)', '牛头铁锤(AI)', '黑猫薇薇(AI)', '猎犬杰克(AI)', '乌鸦伯爵(AI)'];

function startAiTavern() {
  stopPolling();
  stopAiTimer();
  state.room = null;
  state.playMode = 'ai';
  state.screen = 'game';
  state.selectedIndices = [];
  state.lastShowdownKey = '';

  const myName = state.nickname.trim() || '酒馆赌徒';
  const total = Math.max(2, Math.min(6, state.aiPlayersCount));
  const players = [{ id: 'human', name: myName, isAI: false }];
  for (let i = 0; i < total - 1; i++) {
    players.push({ id: 'ai-' + (i + 1), name: AI_CAST[i], isAI: true });
  }
  state.localGame = createGame({
    players,
    options: { devilCard: state.aiDevil },
    mode: 'ai',
  });
  if (state.onlineAvailable) {
    void apiRequest('/api/stats/offline', { mode: 'ai' }).catch(() => {});
  }
  render();
  scheduleAiTurn();
}

function scheduleAiTurn() {
  stopAiTimer();
  if (state.playMode !== 'ai' || !state.localGame || state.localGame.phase !== 'play') return;
  const cur = state.localGame.players[state.localGame.turnIndex];
  if (!cur || !cur.isAI) return;

  state.aiTimer = setTimeout(() => {
    if (state.playMode !== 'ai' || !state.localGame || state.localGame.phase !== 'play') return;
    const actor = state.localGame.players[state.localGame.turnIndex];
    if (!actor?.isAI) return;
    const act = chooseAiAction(state.localGame, actor.id);
    if (!act) return;
    try {
      state.localGame = applyAction(state.localGame, actor.id, act);
      if (state.localGame.phase === 'showdown' || state.localGame.phase === 'gameover') {
        triggerShowdownSound(state.localGame);
      } else {
        playSfx('card');
      }
      render();
      scheduleAiTurn();
    } catch (err) {
      showToast(err.message, true);
    }
  }, 900);
}

async function performPlayerAction(action) {
  if (state.playMode === 'online') {
    await postRoom('action', { action });
    return;
  }
  if (!state.localGame) return;
  try {
    state.localGame = applyAction(state.localGame, 'human', action);
    state.selectedIndices = [];
    if (state.localGame.phase === 'showdown' || state.localGame.phase === 'gameover') {
      triggerShowdownSound(state.localGame);
    } else {
      playSfx('card');
    }
    render();
    scheduleAiTurn();
  } catch (err) {
    showToast(err.message || '操作失败', true);
  }
}

// --- Visual SVG Helpers ---
function renderCylinderSvg(fired, dead) {
  const holes = [];
  for (let i = 0; i < 6; i++) {
    const angle = (i * 60 - 90) * (Math.PI / 180);
    const cx = (18 + Math.cos(angle) * 8.2).toFixed(1);
    const cy = (18 + Math.sin(angle) * 8.2).toFixed(1);
    const isSpent = i < fired;
    const isFatal = dead && i === fired - 1;
    const fill = isFatal ? '#eb4656' : isSpent ? '#eba948' : 'rgba(255,255,255,0.16)';
    holes.push(`<circle cx="${cx}" cy="${cy}" r="2.7" fill="${fill}"/>`);
  }
  return `
    <svg class="cylinder-svg" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="15" fill="rgba(0,0,0,0.3)" stroke="${dead ? '#eb4656' : '#eba948'}" stroke-width="1.8"/>
      ${holes.join('')}
      <circle cx="18" cy="18" r="2.2" fill="#b39f8f"/>
    </svg>
  `;
}

function renderCardHtml(cardId, targetCard, { selectable = false, selected = false, index = -1, mini = false } = {}) {
  const meta = CARD_META[cardId] || { label: cardId, name: cardId, sub: '' };
  const isTruth = cardId === targetCard || cardId === 'JOKER';
  const cls = [
    'play-card',
    mini ? 'mini' : '',
    cardId === 'JOKER' ? 'is-joker' : cardId === 'DEVIL' ? 'is-devil' : isTruth ? 'is-truth' : '',
    selected ? 'selected' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const tag = selectable ? 'button' : 'div';
  const attrs = selectable ? `type="button" data-action="toggle-card" data-idx="${index}"` : '';
  return `
    <${tag} ${attrs} class="${cls}">
      <span class="card-corner">${esc(meta.label)}</span>
      <span class="card-center">${esc(meta.label)}</span>
      <span class="card-foot">${esc(cardId === 'JOKER' ? '万能' : cardId === 'DEVIL' ? '恶魔' : meta.name.slice(0, 2))}</span>
    </${tag}>
  `;
}

// --- Modals (Invite, Rules, Stats + Match History) ---
function openInviteModal() {
  if (!state.room) return;
  const url = inviteUrl();
  const qr = generateQrSvg(url);
  modalEl.innerHTML = `
    <div class="modal-header">
      <h2 id="modal-title">邀请好友来酒馆开局</h2>
      <button type="button" class="btn btn-sm" data-modal-close>关闭</button>
    </div>
    <div class="form-stack">
      <div class="room-code-box">
        <div>
          <div class="muted small">6 位房间号</div>
          <div class="room-code-value">${esc(state.room.id)}</div>
        </div>
        <button type="button" class="btn btn-sm" data-copy-code="${esc(state.room.id)}">复制号码</button>
      </div>
      ${qr ? `<div class="qr-wrap">${qr}<span class="muted small">微信扫码即可入座（2–6 人）</span></div>` : ''}
      <div class="field">
        <label>邀请链接</label>
        <input class="input" type="url" readonly value="${esc(url)}">
      </div>
      <button type="button" class="btn btn-primary btn-block" data-copy-url="${esc(url)}">复制邀请链接发到微信群</button>
    </div>
  `;
  modalEl.showModal();
}

function openRulesModal() {
  modalEl.innerHTML = `
    <div class="modal-header">
      <h2 id="modal-title">骗子酒馆 · 骗子扑克规则</h2>
      <button type="button" class="btn btn-sm" data-modal-close>关闭</button>
    </div>
    <div class="rules-section">
      <h3>牌堆与真牌</h3>
      <div class="muted small">
        • 2–4 人使用标准 <strong>20 张牌</strong>（6Q / 6K / 6A / 2 小丑）；5–6 人自动扩充为 <strong>30 张牌</strong>（9Q / 9K / 9A / 3 小丑）。每人每轮发 <strong>5 张暗牌</strong>。<br>
        • 每轮随机指定 <strong>Q、K 或 A</strong> 之一作为「本轮真牌」；<strong>小丑牌（★）</strong>永远可以当作真牌使用。
      </div>
    </div>
    <div class="rules-section">
      <h3>出牌、质疑与左轮轮盘</h3>
      <div class="muted small">
        • 轮到你时，可暗盖打出 <strong>1–3 张牌</strong> 并宣告它们都是本轮真牌（可说真话，也可吹牛掺假！）。<br>
        • 也可以直接拍桌喊 <strong>「抓骗子！LIAR!」</strong> 翻开上一家刚打出的牌：<br>
        &nbsp;&nbsp;- 只要混入至少 1 张假牌 → <strong>抓包成功</strong>，撒谎的出牌者对自己扣一次左轮扳机！<br>
        &nbsp;&nbsp;- 如果全都是真牌或小丑 → <strong>质疑失败</strong>，质疑者对自己扣一次左轮扳机！<br>
        • <strong>6 发左轮</strong>：每人手枪里暗藏 <strong>1 发实弹</strong>（位置随机 1–6）。空枪（咔哒）幸存进入下一轮；中弹（砰）立即淘汰！活到最后的唯一玩家赢得整局！
      </div>
    </div>
    <div class="rules-section" style="margin-bottom: 0;">
      <h3>恶魔牌模式（可选扩展）</h3>
      <div class="muted small">
        • 开启后，牌堆中 1 张真牌会被替换成 <strong>😈 恶魔牌</strong>。恶魔牌只能<strong>单独打出 1 张</strong>。<br>
        • 若下家对恶魔牌喊「骗子」，不仅质疑失败，而是<strong>除出牌者外全桌所有存活玩家同时扣动一次扳机</strong>！
      </div>
    </div>
  `;
  modalEl.showModal();
}

function formatDuration(sec) {
  if (!sec || sec < 1) return '';
  if (sec < 60) return `${sec} 秒`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m} 分 ${s} 秒` : `${m} 分钟`;
}

function buildCopyText(m) {
  const lines = [
    `【骗子酒馆战报】${m.timeText} · ${m.playerCount}人局（共 ${m.rounds} 轮${m.devilCard ? ' · 含恶魔牌' : ''}）`,
    `🏆 最终赢家：${m.winnerName}`,
    `累计扣扳机 ${m.totalShots} 次 · 抓包骗子 ${m.liarsCaught}/${m.totalChallenges} 次`,
    '',
    '玩家战况：',
    ...m.players.map(p => `${p.seat}号 ${p.name} - ${p.alive ? '🏆 幸存夺冠' : `R${p.eliminatedRound} 中弹`}（扣扳机 ${p.chambersFired}/6，实弹在第${p.bulletSlot}发）`),
  ];
  return lines.join('\n');
}

function renderModalTabs(activeTab) {
  return `
    <div class="modal-tabs" role="tablist">
      <button type="button" class="modal-tab ${activeTab === 'stats' ? 'active' : ''}" data-modal-tab="stats">数据统计</button>
      <button type="button" class="modal-tab ${activeTab === 'history' ? 'active' : ''}" data-modal-tab="history">对局记录</button>
    </div>
  `;
}

function renderStatsContent(report) {
  const t = report.totals || {};
  const today = report.today || {};
  const catchRate = t.totalChallenges > 0 ? Math.round(((t.liarsCaught || 0) / t.totalChallenges) * 100) : null;

  const recent14 = (report.daily || []).slice(0, 14).reverse();
  const maxGames = Math.max(1, ...recent14.map(d => d.gamesStarted || 0));
  const barsHtml = recent14
    .map(d => {
      const val = d.gamesStarted || 0;
      const pct = val > 0 ? Math.max(12, Math.round((val / maxGames) * 100)) : 0;
      return `
        <div class="bar-col" title="${esc(d.date)}：${val} 盘，${d.uniquePlayers} 人">
          <div class="bar-fill ${val === 0 ? 'zero' : ''}" style="height: ${val === 0 ? 4 : Math.round(pct * 0.78)}px;"></div>
          <span class="bar-day">${esc(d.date.slice(8))}</span>
        </div>
      `;
    })
    .join('');

  const tableRows = (report.daily || [])
    .filter((d, idx) => idx < 7 || d.gamesStarted > 0 || d.roomsCreated > 0 || d.uniquePlayers > 0)
    .map(d => `
      <tr>
        <td><strong>${esc(d.date)}</strong>${d.date === report.todayDate ? ' <span class="tag amber">今日</span>' : ''}</td>
        <td>${d.uniquePlayers}</td>
        <td><strong>${d.gamesStarted}</strong> <span class="muted small">(${d.onlineGamesStarted}/${d.aiGamesStarted})</span></td>
        <td>${d.roomsCreated}</td>
        <td>${d.totalShots} 枪 <span class="muted small">(抓包${d.liarsCaught})</span></td>
      </tr>
    `)
    .join('');

  return `
    <div class="stats-kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">独立使用人数（今日 / 累积）</span>
        <div class="kpi-main">${today.uniquePlayers ?? 0} / ${t.uniquePlayers ?? 0}</div>
        <span class="kpi-sub">累积参战座次 ${t.gamePlayerSeats ?? 0} 人次</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">开局盘数（今日 / 累积）</span>
        <div class="kpi-main">${today.gamesStarted ?? 0} / ${t.gamesStarted ?? 0}</div>
        <span class="kpi-sub">联机 ${t.onlineGamesStarted ?? 0} · 酒馆 AI ${t.aiGamesStarted ?? 0}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">联机建房数（今日 / 累积）</span>
        <div class="kpi-main">${today.roomsCreated ?? 0} / ${t.roomsCreated ?? 0}</div>
        <span class="kpi-sub">联机完赛 ${t.gamesFinished ?? 0} 盘</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">左轮扳机 & 抓包成功率</span>
        <div class="kpi-main">${t.totalShots ?? 0} 枪</div>
        <span class="kpi-sub">${catchRate !== null ? `质疑 ${t.totalChallenges} 次 · 抓包 ${t.liarsCaught} 次 (${catchRate}%)` : '暂无开牌记录'}</span>
      </div>
    </div>
    <div class="rules-section">
      <h3>近 14 天每日开局盘数趋势</h3>
      <div class="stats-bars">${barsHtml}</div>
    </div>
    <div class="rules-section" style="margin-bottom: 0;">
      <h3>每日明细（北京时间 · 盘数括号内为 联机/AI）</h3>
      <div class="table-scroll">
        <table class="history-table">
          <thead><tr><th>日期</th><th>独立人数</th><th>开局盘数</th><th>建房数</th><th>左轮/抓包</th></tr></thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderMatchListContent(data) {
  if (!data.matches || data.matches.length === 0) {
    return `<div class="banner"><span>暂无已完赛的联机酒馆战报。完整打完一局在线对局后会自动永久归档在这里。</span></div>`;
  }
  return `
    <div class="muted small" style="margin-bottom: 0.65rem;">共归档 <strong>${data.total}</strong> 局完整酒馆战报，点击任意一局查看每轮开牌与左轮回放：</div>
    <div class="match-list">
      ${data.matches
        .map(m => {
          const names = m.players.map(p => `${p.seat}号${p.name}${p.alive ? '🏆' : `(${p.chambersFired}/6)`}`).join(' · ');
          return `
            <button type="button" class="match-item" data-match-id="${esc(m.id)}">
              <div class="match-item-head">
                <strong>${esc(m.timeText)} · ${m.playerCount}人局 · 🏆 ${esc(m.winnerName)}</strong>
                <div class="btn-row"><span class="tag amber">${m.rounds} 轮</span><span class="tag">${m.totalShots} 枪</span></div>
              </div>
              <div class="muted small">${esc(names)}</div>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderMatchDetailContent(m) {
  const pName = id => {
    const p = m.players.find(x => x.id === id);
    return p ? `${p.seat}号${p.name}` : id;
  };
  const dur = formatDuration(m.durationSec);
  const playerCards = m.players
    .map(p => `
      <div class="tavern-seat ${p.alive ? 'winner' : 'dead'}">
        <div class="seat-top">
          <strong>${p.seat}号 ${esc(p.name)}</strong>
          <span class="tag ${p.alive ? 'emerald' : 'danger'}">${p.alive ? '🏆 赢家' : `R${p.eliminatedRound} 中弹`}</span>
        </div>
        <div class="seat-meta">
          <span>已扣 ${p.chambersFired} / 6 枪</span>
          <span>实弹位置：第 ${p.bulletSlot} 发</span>
        </div>
      </div>
    `)
    .join('');

  const roundRows = (m.roundHistory || [])
    .map(r => {
      const cardsText = (r.revealedCards || []).map(c => CARD_META[c]?.label || c).join(' ');
      const shots = (r.rouletteResults || [])
        .map(s => `${s.seat}号${s.name}(${s.chamberNumber}/6 ${s.bang ? '💥中弹' : '咔哒'})`)
        .join('、');
      const verdict = r.isDevil ? '恶魔牌反噬' : r.isLiar ? '抓包成功' : '质疑失败';
      return `<tr>
        <td>R${r.round} (${esc(r.targetCard)})</td>
        <td>${esc(pName(r.challengerId))} 抓 ${esc(pName(r.accusedId))}</td>
        <td><strong>${esc(cardsText)}</strong> · ${verdict}</td>
        <td>${esc(shots)}</td>
      </tr>`;
    })
    .join('');

  return `
    <div class="btn-row" style="justify-content: space-between; margin-bottom: 0.8rem;">
      <button type="button" class="btn btn-sm" data-modal-tab="history">← 返回对局列表</button>
      <button type="button" class="btn btn-sm btn-primary" data-copy-match>复制微信战报</button>
    </div>
    <div class="banner emerald" style="margin-bottom: 0.9rem;">
      <div>
        <strong>🏆 赢家：${esc(m.winnerName)}</strong> · ${m.playerCount}人局 · 共 ${m.rounds} 轮${m.devilCard ? ' · 恶魔牌' : ''}
        <div class="small muted">${esc(m.timeText)}${dur ? ` · 用时 ${dur}` : ''} · 房间 ${esc(m.roomId)} · 共扣扳机 ${m.totalShots} 次</div>
      </div>
    </div>
    <div class="rules-section">
      <h3>全员命运与左轮实弹揭晓</h3>
      <div class="players-grid">${playerCards}</div>
    </div>
    ${
      roundRows
        ? `<div class="rules-section" style="margin-bottom: 0;">
            <h3>每轮开牌与左轮过程</h3>
            <div class="table-scroll">
              <table class="history-table">
                <thead><tr><th>轮次(真牌)</th><th>质疑双方</th><th>翻开牌面</th><th>左轮结果</th></tr></thead>
                <tbody>${roundRows}</tbody>
              </table>
            </div>
          </div>`
        : ''
    }
  `;
}

async function openStatsModal(tab = 'stats') {
  state.activeMatch = null;
  modalEl.innerHTML = `
    <div class="modal-header">
      <h2 id="modal-title">骗子酒馆战绩与复盘</h2>
      <button type="button" class="btn btn-sm" data-modal-close>关闭</button>
    </div>
    ${renderModalTabs(tab)}
    <p class="muted">正在加载数据…</p>
  `;
  if (!modalEl.open) modalEl.showModal();
  try {
    if (tab === 'history') {
      const data = await apiRequest('/api/matches?limit=30');
      modalEl.innerHTML = `
        <div class="modal-header">
          <h2 id="modal-title">骗子酒馆战绩与复盘</h2>
          <div class="btn-row">
            <button type="button" class="btn btn-sm" data-modal-tab="history">刷新</button>
            <button type="button" class="btn btn-sm" data-modal-close>关闭</button>
          </div>
        </div>
        ${renderModalTabs('history')}
        ${renderMatchListContent(data)}
      `;
    } else {
      const report = await apiRequest('/api/stats?days=30');
      modalEl.innerHTML = `
        <div class="modal-header">
          <h2 id="modal-title">骗子酒馆战绩与复盘</h2>
          <div class="btn-row">
            <button type="button" class="btn btn-sm" data-modal-tab="stats">刷新</button>
            <button type="button" class="btn btn-sm" data-modal-close>关闭</button>
          </div>
        </div>
        ${renderModalTabs('stats')}
        ${renderStatsContent(report)}
      `;
    }
  } catch (err) {
    modalEl.innerHTML = `
      <div class="modal-header">
        <h2 id="modal-title">骗子酒馆战绩与复盘</h2>
        <button type="button" class="btn btn-sm" data-modal-close>关闭</button>
      </div>
      ${renderModalTabs(tab)}
      <div class="banner danger"><span>${esc(err.message || '暂时无法获取数据。')}</span></div>
    `;
  }
}

async function openMatchDetail(matchId) {
  modalEl.innerHTML = `
    <div class="modal-header">
      <h2 id="modal-title">酒馆对局复盘</h2>
      <button type="button" class="btn btn-sm" data-modal-close>关闭</button>
    </div>
    <p class="muted">正在加载对局详情…</p>
  `;
  if (!modalEl.open) modalEl.showModal();
  try {
    const data = await apiRequest('/api/matches/' + encodeURIComponent(matchId));
    state.activeMatch = data.match;
    modalEl.innerHTML = `
      <div class="modal-header">
        <h2 id="modal-title">酒馆对局复盘</h2>
        <button type="button" class="btn btn-sm" data-modal-close>关闭</button>
      </div>
      ${renderMatchDetailContent(data.match)}
    `;
  } catch (err) {
    modalEl.innerHTML = `
      <div class="modal-header">
        <h2 id="modal-title">酒馆对局复盘</h2>
        <button type="button" class="btn btn-sm" data-modal-close>关闭</button>
      </div>
      <div class="banner danger"><span>${esc(err.message || '加载对局详情失败。')}</span></div>
      <div style="margin-top:0.8rem;"><button type="button" class="btn btn-sm" data-modal-tab="history">← 返回列表</button></div>
    `;
  }
}

// --- Screens ---
function renderTopbar() {
  if (state.room) {
    topbarRoomBtn.hidden = false;
    topbarRoomBtn.textContent = `房间 ${state.room.id}`;
  } else {
    topbarRoomBtn.hidden = true;
  }
}

function renderHome() {
  const lastSession = readSession();
  const isLocalStatic =
    ['127.0.0.1', 'localhost'].includes(location.hostname) && location.port === '8765';
  const prefilledCode = state.requestedRoom || '';

  let serverBanner = '';
  if (state.onlineAvailable === false) {
    if (isLocalStatic) {
      serverBanner = `
        <div class="banner amber">
          <span>本地静态预览未包含联机 API，请通过本地联机服务打开（端口 8771）。</span>
          <a class="btn btn-sm btn-primary" href="http://127.0.0.1:8771/${prefilledCode ? '?room=' + prefilledCode : ''}">打开联机大厅</a>
        </div>
      `;
    } else {
      serverBanner = `<div class="banner"><span>${esc(state.serverError)} 你仍可立刻体验下方的<strong>单人酒馆 AI 对战</strong>。</span></div>`;
    }
  }

  const resumeBanner =
    state.onlineAvailable && lastSession?.id && getRoomToken(lastSession.id) && !prefilledCode
      ? `
        <div class="banner amber">
          <span>检测到你上次所在的酒馆房间 <strong>${esc(lastSession.id)}</strong></span>
          <button type="button" class="btn btn-sm btn-primary" data-action="resume-room" data-code="${esc(lastSession.id)}">快速回到房间</button>
        </div>
      `
      : '';

  const onlineDisabled = state.onlineAvailable === false ? 'disabled' : '';

  const joinCard = `
    <section class="card">
      <h2 class="card-title">
        <span>加入酒馆房间</span>
        <span class="tag amber">输入 6 位房间号</span>
      </h2>
      <form class="form-stack" id="join-form">
        <div class="field">
          <label for="join-code">房间号</label>
          <input id="join-code" name="room" class="input input-code" type="text" maxlength="6" placeholder="例如 L7B4K9" value="${esc(prefilledCode)}" autocomplete="off" required ${onlineDisabled}>
        </div>
        <div class="field">
          <label for="join-name">你的昵称</label>
          <input id="join-name" name="name" class="input" type="text" maxlength="16" placeholder="输入酒馆代号" value="${esc(state.nickname)}" autocomplete="nickname" required ${onlineDisabled}>
        </div>
        <button type="submit" class="btn btn-primary btn-block" ${onlineDisabled || state.sending ? 'disabled' : ''}>
          ${state.sending ? '正在进门…' : '推门加入牌桌'}
        </button>
      </form>
    </section>
  `;

  const createCard = `
    <section class="card">
      <h2 class="card-title">
        <span>开设酒馆牌桌</span>
        <span class="tag danger">2–6 人联机</span>
      </h2>
      <form class="form-stack" id="create-form">
        <div class="field">
          <label for="create-name">房主昵称</label>
          <input id="create-name" name="name" class="input" type="text" maxlength="16" placeholder="输入你的昵称" value="${esc(state.nickname)}" autocomplete="nickname" required ${onlineDisabled}>
        </div>
        <div>
          <button type="button" class="chip ${state.createDevil ? 'on' : ''}" data-action="toggle-create-devil">
            ${state.createDevil ? '✓ 启用' : '+ 开启'}：😈 恶魔牌扩展（质疑即反噬全桌）
          </button>
        </div>
        <button type="submit" class="btn btn-primary btn-block" ${onlineDisabled || state.sending ? 'disabled' : ''}>
          ${state.sending ? '正在开桌…' : '创建房间并生成邀请码'}
        </button>
      </form>
    </section>
  `;

  appEl.innerHTML = `
    <section class="hero">
      <div class="hero-badge">LIAR'S DECK · RUSSIAN ROULETTE</div>
      <h1>微醺博弈 · 骗子酒馆</h1>
      <p>2–6 人扑克吹牛与 6 发左轮轮盘心理战。真假莫辨、拍桌喊「骗子」，抓错或露馅就得拿起左轮扣动扳机！</p>
    </section>
    ${serverBanner}
    ${resumeBanner}
    <div class="home-grid">
      ${prefilledCode ? joinCard + createCard : createCard + joinCard}
    </div>
    <section class="card form-stack">
      <h2 class="card-title" style="margin-bottom: 0;">
        <span>单人酒馆 AI 对战</span>
        <span class="tag emerald">零网络随时飙戏</span>
      </h2>
      <p class="muted small" style="margin: 0;">一个人也能随时坐上牌桌，与狐狸老K、牛头铁锤、黑猫薇薇等酒馆赌徒互飙演技！</p>
      <div class="chip-grid">
        ${[2, 3, 4, 5, 6]
          .map(n => `<button type="button" class="chip ${state.aiPlayersCount === n ? 'on' : ''}" data-action="pick-ai-count" data-val="${n}">${n} 人桌</button>`)
          .join('')}
        <button type="button" class="chip ${state.aiDevil ? 'on' : ''}" data-action="toggle-ai-devil">${state.aiDevil ? '✓ 含恶魔牌' : '+ 恶魔牌'}</button>
      </div>
      <button type="button" class="btn btn-primary" data-action="start-ai">坐上单人酒馆牌桌 →</button>
    </section>
  `;
}

function renderLobby() {
  const room = state.room;
  const isOwner = room.you === room.owner;
  const count = room.members.length;
  const url = inviteUrl(room);
  const qr = generateQrSvg(url);
  const canStart = isOwner && count >= 2 && count <= 6 && !state.sending;

  const seatsHtml = room.members
    .map((m, idx) => {
      const isMe = m.id === room.you;
      const isHost = m.id === room.owner;
      return `
        <li class="seat-item ${isMe ? 'is-me' : ''}">
          <div class="seat-left">
            <span class="seat-num">${m.seat}</span>
            <span class="seat-name">${esc(m.name)}</span>
            ${isHost ? '<span class="tag amber">房主</span>' : ''}
            ${isMe ? '<span class="tag">你</span>' : ''}
          </div>
          ${
            isOwner
              ? `<div class="seat-controls">
                  <button type="button" class="icon-btn" title="向前调座" data-action="reorder" data-id="${esc(m.id)}" data-dir="up" ${idx === 0 || state.sending ? 'disabled' : ''}>↑</button>
                  <button type="button" class="icon-btn" title="向后调座" data-action="reorder" data-id="${esc(m.id)}" data-dir="down" ${idx === count - 1 || state.sending ? 'disabled' : ''}>↓</button>
                  ${!isHost ? `<button type="button" class="icon-btn" title="移除玩家" data-action="kick" data-id="${esc(m.id)}" ${state.sending ? 'disabled' : ''}>✕</button>` : ''}
                </div>`
              : ''
          }
        </li>
      `;
    })
    .join('');

  appEl.innerHTML = `
    ${state.disconnected ? '<div class="banner danger"><span>网络连接暂时中断，正在自动重连…</span></div>' : ''}
    <section class="card">
      <div class="lobby-top">
        <div class="form-stack">
          <div>
            <div class="muted small">把房间号或链接发给朋友，2–6 人到齐即可发牌开局</div>
            <div class="room-code-box" style="margin-top: 0.45rem;">
              <div>
                <div class="muted small">房间号</div>
                <div class="room-code-value">${esc(room.id)}</div>
              </div>
              <button type="button" class="btn btn-sm" data-copy-code="${esc(room.id)}">复制号码</button>
            </div>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" data-copy-url="${esc(url)}">复制邀请链接</button>
            <button type="button" class="btn" data-action="open-invite">放大二维码</button>
            <button type="button" class="btn btn-ghost" data-action="leave-room" ${state.sending ? 'disabled' : ''}>退出房间</button>
          </div>
        </div>
        ${qr ? `<div class="qr-wrap">${qr}<span class="muted small">面对面微信扫码入座</span></div>` : ''}
      </div>
    </section>

    <section class="card form-stack">
      <h2 class="card-title" style="margin-bottom: 0;">
        <span>酒馆牌桌座位（${count} / 6 人）</span>
        <span class="muted small">${count <= 4 ? '使用 20 张经典牌堆' : '自动扩充 30 张派对牌堆'}</span>
      </h2>
      <ul class="seat-list">${seatsHtml}</ul>
      <div>
        <button type="button" class="chip ${room.options.devilCard ? 'on' : ''}" data-action="room-devil" ${!isOwner || state.sending ? 'disabled' : ''}>
          ${room.options.devilCard ? '✓ 已开启' : '+ 开启'}：😈 恶魔牌扩展（单出被抓包时，全桌其余存活者同时扣扳机）
        </button>
      </div>
      ${
        isOwner
          ? `<button type="button" class="btn btn-primary btn-block" data-action="start-online" ${canStart ? '' : 'disabled'}>
              ${count < 2 ? '至少需要 2 名赌徒入座才能开局' : '洗牌上膛 · 开始牌局！'}
            </button>`
          : `<div class="banner"><span>等待房主发牌开局…</span></div>`
      }
    </section>
  `;
}

function renderGame() {
  const g = currentView();
  if (!g) return;
  const isOnline = state.playMode === 'online';
  const isOwner = isOnline ? state.room.you === state.room.owner : true;
  const targetMeta = CARD_META[g.targetCard];
  const lastPlayer = g.lastPlay ? g.players.find(p => p.id === g.lastPlay.playerId) : null;
  const turnPlayer = g.players.find(p => p.id === g.turnPlayerId);

  const seatsHtml = g.players
    .map(p => {
      const isTurn = g.phase === 'play' && g.turnPlayerId === p.id;
      const isWinner = g.isGameOver && g.winnerId === p.id;
      const cls = ['tavern-seat', isTurn ? 'active' : '', !p.alive ? 'dead' : '', isWinner ? 'winner' : '']
        .filter(Boolean)
        .join(' ');
      return `
        <div class="${cls}">
          <div class="seat-top">
            <strong class="seat-name">${p.seat}号 ${esc(p.name)}</strong>
            <div class="btn-row" style="gap:0.25rem;">
              ${p.id === g.self?.id ? '<span class="tag">你</span>' : ''}
              ${isWinner ? '<span class="tag emerald">🏆 赢家</span>' : !p.alive ? '<span class="tag danger">已出局</span>' : isTurn ? '<span class="tag amber">行动中</span>' : ''}
            </div>
          </div>
          <div class="seat-meta">
            <span>手牌：<strong>${p.handCount}</strong> 张</span>
            <span class="cylinder" title="6发左轮已扣扳机次数">
              ${renderCylinderSvg(p.chambersFired, !p.alive)}
              <strong>${p.chambersFired}/6</strong>
            </span>
          </div>
          ${g.isGameOver && p.bulletSlot ? `<div class="muted small">实弹位于第 ${p.bulletSlot} 发弹室</div>` : ''}
        </div>
      `;
    })
    .join('');

  // Center table / Showdown / Gameover area
  let stageHtml = '';
  if (g.phase === 'gameover') {
    const winner = g.players.find(p => p.id === g.winnerId);
    const sd = g.showdown;
    const revealedHtml = sd
      ? `<div class="revealed-row">${sd.revealedCards.map(c => renderCardHtml(c, sd.targetCard, { mini: true })).join('')}</div>`
      : '';
    stageHtml = `
      <section class="card form-stack">
        <div class="banner emerald">
          <div>
            <strong style="font-size: 1.12rem;">🏆 ${winner?.seat}号 ${esc(winner?.name)} 赢得酒馆终局！</strong>
            <div class="small" style="margin-top: 0.25rem;">${esc(g.lastEvent)}</div>
          </div>
        </div>
        ${revealedHtml}
        ${
          isOnline
            ? `<div class="btn-row">
                ${isOwner ? `<button type="button" class="btn btn-primary" style="flex:1;" data-action="reset-room" ${state.sending ? 'disabled' : ''}>返回酒馆大厅（再来一局）</button>` : '<span class="muted small">等待房主返回大厅开新局…</span>'}
                <button type="button" class="btn" data-action="open-history">查看战报复盘</button>
              </div>`
            : `<div class="btn-row">
                <button type="button" class="btn btn-primary" style="flex:1;" data-action="restart-ai">再来一局酒馆 AI</button>
                <button type="button" class="btn" data-action="go-home">返回首页</button>
              </div>`
        }
      </section>
    `;
  } else if (g.phase === 'showdown' && g.showdown) {
    const sd = g.showdown;
    const tone = sd.isDevil ? 'devil' : sd.isLiar ? 'emerald' : 'danger';
    const revealedHtml = sd.revealedCards.map(c => renderCardHtml(c, sd.targetCard, { mini: true })).join('');
    stageHtml = `
      <section class="card form-stack">
        <div class="banner ${tone}">
          <div>
            <strong>${esc(sd.verdictText)}</strong>
            <div class="small" style="margin-top: 0.25rem;">${esc(sd.shotText)}</div>
          </div>
        </div>
        <div class="revealed-row">${revealedHtml}</div>
        <button type="button" class="btn btn-primary btn-block" data-action="next-round" ${state.sending ? 'disabled' : ''}>继续下一轮发牌 →</button>
      </section>
    `;
  } else if (g.self && g.self.alive) {
    const myHand = g.self.hand || [];
    const handHtml = myHand.length
      ? myHand
          .map((card, i) =>
            renderCardHtml(card, g.targetCard, {
              selectable: g.isYourTurn && !g.mustChallenge,
              selected: state.selectedIndices.includes(i),
              index: i,
            }),
          )
          .join('')
      : '<div class="muted small">你的手牌已全部打出，静待本轮开牌结算！</div>';

    const selectedCount = state.selectedIndices.length;
    const canPlay = g.isYourTurn && !g.mustChallenge && selectedCount >= 1 && selectedCount <= 3 && !state.sending;
    const canCall = g.isYourTurn && Boolean(g.lastPlay) && !state.sending;

    stageHtml = `
      <section class="card form-stack">
        <div class="card-title" style="margin-bottom: 0;">
          <span>${g.isYourTurn ? (g.mustChallenge ? '🔥 最后持牌者 · 必须抓骗子！' : '轮到你出牌或抓骗子！') : `等待 ${turnPlayer?.seat}号 ${esc(turnPlayer?.name)} 行动…`}</span>
          <span class="tag amber">本轮真牌：${esc(targetMeta.name)} (${g.targetCard})</span>
        </div>
        <div class="hand-area">${handHtml}</div>
        ${
          g.isYourTurn
            ? `<div class="${g.mustChallenge ? '' : 'btn-row-2'}">
                ${
                  !g.mustChallenge
                    ? `<button type="button" class="btn btn-primary" data-action="play-cards" ${canPlay ? '' : 'disabled'}>
                        ${selectedCount > 0 ? `盖牌宣告 ${selectedCount} 张「${g.targetCard}」` : '请点选 1–3 张手牌'}
                      </button>`
                    : ''
                }
                <button type="button" class="btn btn-danger ${g.mustChallenge ? 'btn-block' : ''}" data-action="call-liar" ${canCall ? '' : 'disabled'}>
                  🚨 拍桌喊骗子！(LIAR!)
                </button>
              </div>`
            : `<div class="muted small" style="text-align:center;">轮到你时点击上方手牌即可选中 1–3 张打出，或直接拍桌抓骗子。</div>`
        }
      </section>
    `;
  } else {
    stageHtml = `
      <section class="card">
        <div class="banner danger"><span>你已在本局左轮中弹淘汰，正在牌桌旁观战其余幸存者决胜…</span></div>
      </section>
    `;
  }

  appEl.innerHTML = `
    ${state.disconnected ? '<div class="banner danger"><span>网络连接暂时中断，正在自动重连…</span></div>' : ''}
    <section class="tavern-table">
      <div class="target-showcase">
        <div class="target-badge">
          <div class="target-card-mini">${esc(g.targetCard)}</div>
          <div>
            <div class="muted small">第 ${g.round} 轮 · 桌面真牌${g.options.devilCard ? ' · 😈含恶魔牌' : ''}</div>
            <strong style="font-size: 1.15rem;">${esc(targetMeta.name)} (${g.targetCard})</strong>
            <div class="muted small">小丑牌(★)万能通用</div>
          </div>
        </div>
        <div class="btn-row">
          <span class="tag amber">牌堆已盖 ${g.pileCount} 张</span>
          ${lastPlayer ? `<span class="tag danger">上手：${lastPlayer.seat}号 声称 ${g.lastPlay.count} 张${g.targetCard}</span>` : '<span class="tag">本轮首手出牌</span>'}
        </div>
      </div>
      <div class="banner amber"><span>${esc(g.lastEvent)}</span></div>
      <div class="players-grid">${seatsHtml}</div>
    </section>

    ${stageHtml}

    ${
      isOnline && isOwner && !g.isGameOver
        ? `<div class="btn-row" style="justify-content: flex-end;">
            <button type="button" class="btn btn-sm btn-ghost" data-action="confirm-reset">房主重置返回大厅</button>
          </div>`
        : !isOnline && !g.isGameOver
          ? `<div class="btn-row" style="justify-content: flex-end;">
              <button type="button" class="btn btn-sm btn-ghost" data-action="go-home">退出单人局返回首页</button>
            </div>`
          : ''
    }
  `;
}

function render() {
  renderTopbar();
  if (state.screen === 'lobby' && state.room) renderLobby();
  else if (state.screen === 'game' && currentView()) renderGame();
  else renderHome();
}

// --- Events ---
brandHomeBtn.addEventListener('click', () => {
  if (state.room) { openInviteModal(); return; }
  stopAiTimer();
  state.screen = 'home';
  render();
});
topbarRoomBtn.addEventListener('click', openInviteModal);
statsBtn.addEventListener('click', () => { void openStatsModal('stats'); });
rulesBtn.addEventListener('click', openRulesModal);

modalEl.addEventListener('click', event => {
  if (event.target === modalEl || event.target.closest('[data-modal-close]')) { modalEl.close(); return; }
  const tabBtn = event.target.closest('[data-modal-tab]');
  if (tabBtn) { void openStatsModal(tabBtn.dataset.modalTab); return; }
  const matchBtn = event.target.closest('[data-match-id]');
  if (matchBtn) { void openMatchDetail(matchBtn.dataset.matchId); return; }
  if (event.target.closest('[data-copy-match]') && state.activeMatch) {
    void copyText(buildCopyText(state.activeMatch), '酒馆战报已复制，去微信群粘贴吧');
    return;
  }
  const copyCode = event.target.closest('[data-copy-code]');
  if (copyCode) void copyText(copyCode.dataset.copyCode, '已复制房间号');
  const copyUrl = event.target.closest('[data-copy-url]');
  if (copyUrl) void copyText(copyUrl.dataset.copyUrl, '已复制邀请链接，去微信群粘贴吧');
});

document.addEventListener('input', event => {
  if (event.target.id === 'create-name' || event.target.id === 'join-name') {
    state.nickname = event.target.value;
  } else if (event.target.id === 'join-code') {
    state.requestedRoom = normalizeCode(event.target.value);
  }
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (form.id !== 'create-form' && form.id !== 'join-form') return;
  event.preventDefault();
  if (state.sending) return;

  const fd = new FormData(form);
  const name = String(fd.get('name') ?? '').trim();
  if (!name) { showToast('请填写你的昵称。', true); return; }
  state.nickname = name;
  saveString(NICK_KEY, name);

  const isJoin = form.id === 'join-form';
  const code = isJoin ? normalizeCode(fd.get('room')) : '';
  if (isJoin && !ROOM_CODE_RE.test(code)) { showToast('请输入正确的 6 位房间号。', true); return; }

  state.sending = true;
  render();
  try {
    const existingToken = isJoin ? getRoomToken(code) : '';
    const data = isJoin
      ? await apiRequest(`/api/rooms/${code}/join`, { name }, existingToken)
      : await apiRequest('/api/rooms', { name, devilCard: state.createDevil });
    state.token = data.token;
    state.requestedRoom = '';
    saveRoomSession(data.room.id, data.token);
    setUrlRoom(data.room.id);
    applyRoomSnapshot(data.room);
    schedulePoll();
  } catch (err) {
    showToast(err.message || '连接房间失败，请重试。', true);
  } finally {
    state.sending = false;
    render();
  }
});

document.addEventListener('click', async event => {
  const copyCode = event.target.closest('[data-copy-code]');
  if (copyCode && !modalEl.contains(copyCode)) { void copyText(copyCode.dataset.copyCode, '已复制房间号'); return; }
  const copyUrl = event.target.closest('[data-copy-url]');
  if (copyUrl && !modalEl.contains(copyUrl)) { void copyText(copyUrl.dataset.copyUrl, '已复制邀请链接，去微信群粘贴吧'); return; }

  const btn = event.target.closest('[data-action]');
  if (!btn || btn.disabled) return;
  const action = btn.dataset.action;

  switch (action) {
    case 'toggle-create-devil': state.createDevil = !state.createDevil; render(); break;
    case 'toggle-ai-devil': state.aiDevil = !state.aiDevil; render(); break;
    case 'pick-ai-count': state.aiPlayersCount = Number(btn.dataset.val) || 4; render(); break;
    case 'start-ai': startAiTavern(); break;
    case 'restart-ai': startAiTavern(); break;
    case 'go-home': stopAiTimer(); state.screen = 'home'; state.localGame = null; render(); break;
    case 'open-invite': openInviteModal(); break;
    case 'open-history': void openStatsModal('history'); break;

    case 'resume-room': {
      const ok = await tryResumeRoom(btn.dataset.code);
      if (!ok) { clearRoomSession(); showToast('上次房间已过期或结束。', true); render(); }
      break;
    }

    case 'leave-room': await postRoom('leave', {}); break;
    case 'reorder': await postRoom('reorder', { memberId: btn.dataset.id, direction: btn.dataset.dir }); break;
    case 'kick': await postRoom('kick', { memberId: btn.dataset.id }); break;
    case 'room-devil': await postRoom('config', { devilCard: !state.room?.options?.devilCard }); break;
    case 'start-online': await postRoom('start', {}); break;
    case 'reset-room': await postRoom('reset', {}); break;
    case 'confirm-reset':
      if (window.confirm('确定结束当前牌局并返回酒馆大厅吗？')) {
        await postRoom('reset', {});
      }
      break;

    case 'toggle-card': {
      const idx = Number(btn.dataset.idx);
      const g = currentView();
      const hand = g?.self?.hand || [];
      const card = hand[idx];
      if (card === undefined) return;
      const pos = state.selectedIndices.indexOf(idx);
      if (pos >= 0) {
        state.selectedIndices.splice(pos, 1);
      } else if (card === 'DEVIL') {
        state.selectedIndices = [idx];
      } else {
        // Deselect DEVIL if previously selected
        state.selectedIndices = state.selectedIndices.filter(i => hand[i] !== 'DEVIL');
        if (state.selectedIndices.length >= 3) {
          showToast('每次最多只能打出 3 张牌。');
          return;
        }
        state.selectedIndices.push(idx);
      }
      render();
      break;
    }

    case 'play-cards':
      if (state.selectedIndices.length >= 1) {
        await performPlayerAction({ type: 'PLAY_CARDS', indices: [...state.selectedIndices] });
      }
      break;

    case 'call-liar':
      await performPlayerAction({ type: 'CALL_LIAR' });
      break;

    case 'next-round':
      await performPlayerAction({ type: 'NEXT_ROUND' });
      break;
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.room) void pollRoom();
});

async function init() {
  const params = new URLSearchParams(location.search);
  const urlCode = normalizeCode(params.get('room'));
  const wantStats = params.get('stats') === '1';
  const wantHistory = params.get('history') === '1';
  if (ROOM_CODE_RE.test(urlCode)) state.requestedRoom = urlCode;
  render();
  await checkServerHealth();
  if (state.onlineAvailable && state.requestedRoom) {
    const resumed = await tryResumeRoom(state.requestedRoom);
    if (resumed) return;
  }
  if (state.screen === 'home') render();
  if (state.onlineAvailable && (wantHistory || wantStats)) {
    void openStatsModal(wantHistory ? 'history' : 'stats');
  }
}

void init();
