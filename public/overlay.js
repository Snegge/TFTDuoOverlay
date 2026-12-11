const tiers = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
const params = new URLSearchParams(location.search);
const demo = params.get('demo') === '1';
const scale = Number(params.get('scale') ?? 1);
document.documentElement.dataset.scale = [1, 2, 3].includes(scale) ? scale : 1;
const element = (tag, className, text) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
function render(state) {
  document.querySelector('#mode-label').textContent = state.mode === 'double' ? 'DOUBLE UP' : 'RANKED';
  const players = document.querySelector('#players');
  players.replaceChildren();
  for (const player of state.players) {
    const row = element('article', 'player');
    if (tiers.includes(player.tier)) {
      const image = element('img', 'rank-emblem');
      image.src = `/ranks/${player.tier.toLowerCase()}.png`;
      image.alt = player.tier;
      const window = element('div', 'emblem-window');
      window.append(image);
      row.append(window);
    } else row.append(element('span', 'unranked-emblem', '◇'));
    const info = element('div', 'player-info');
    const name = element('div', 'player-name', player.name);
    name.append(element('span', 'player-tag', ` #${player.tag}`));
    const apex = ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(player.tier);
    info.append(element('div', 'player-rank', player.tier === 'UNRANKED' ? 'UNRANKED' : `${player.tier}${apex ? '' : ` ${player.division}`}`));
    const details = element('div', 'player-details');
    details.append(name, element('span', 'lp', player.lp === null ? '—' : `${player.lp} LP`));
    info.append(details);
    row.append(info);
    players.append(row);
  }
  if (!state.players.length) players.append(element('p', 'empty-players', 'Your next session awaits.'));
  const showAverage = params.has('average') ? params.get('average') !== '0' : state.showAverage !== false;
  if (showAverage && state.players.length) {
    const average = element('div', 'session-average');
    average.append(element('span', 'average-label', 'AVG. PLACE'), element('strong', 'average-value', Number.isFinite(state.average) ? state.average.toFixed(2) : '—'));
    average.title = state.mode === 'double' ? 'Session average team placement (1–4)' : 'Session average placement (1–8)';
    players.append(average);
  }
  const placements = document.querySelector('#placements');
  placements.dataset.mode = state.mode;
  placements.hidden = params.has('placements') ? params.get('placements') === '0' : state.showPlacements === false;
  placements.replaceChildren();
  for (const match of state.recent) {
    const badge = element('span', 'placement', match.placement);
    badge.dataset.placement = match.placement;
    badge.title = `Placement ${match.placement} · ${new Date(match.startedAt).toLocaleString('en-GB')}`;
    placements.append(badge);
  }
  const stale = state.updatedAt && Date.now() - state.updatedAt > 180000;
  document.querySelector('#overlay-status').textContent = demo ? '' : state.error ? 'Data is out of date · Check the connection in Studio' : state.unverified ? `${state.unverified} game(s) skipped due to unclear team assignments` : stale ? 'Data is out of date · Updating' : state.updatedAt ? '' : state.configured ? 'Loading Riot data …' : 'Set up your players in Overlay Studio.';
}
async function poll() {
  try {
    const response = await fetch('/api/state');
    if (!response.ok) throw new Error();
    render(await response.json());
  } catch { document.querySelector('#overlay-status').textContent = 'Local service offline · Showing last known values'; }
  setTimeout(poll, 3000);
}
if (demo) {
  const solo = new URLSearchParams(location.search).get('mode') === 'ranked';
  const players = [{ name: 'Little Legend', tag: 'DUO', tier: 'DIAMOND', division: 'II', lp: 64 }, { name: 'Perfect Pair', tag: 'DUO', tier: 'EMERALD', division: 'I', lp: 82 }];
  render({ mode: solo ? 'ranked' : 'double', players: solo ? players.slice(0, 1) : players, average: solo ? 4.5 : 2.5, recent: (solo ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2, 3, 4]).map(placement => ({ placement, startedAt: Date.now() })), updatedAt: Date.now() });
}
else poll();
