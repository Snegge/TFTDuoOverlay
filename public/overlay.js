const tiers = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
const demo = new URLSearchParams(location.search).get('demo') === '1';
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
  if (!state.players.length) players.append(element('p', 'empty-players', 'Deine nächste Session wartet.'));
  const placements = document.querySelector('#placements');
  placements.replaceChildren();
  for (const match of state.recent) {
    const win = match.placement <= (state.mode === 'double' ? 2 : 4);
    const badge = element('span', `placement ${match.placement === 1 ? 'first' : win ? 'top' : ''}`, match.placement);
    badge.title = `${match.placement}. Platz · ${new Date(match.startedAt).toLocaleString('de-DE')}`;
    placements.append(badge);
  }
  const stale = state.updatedAt && Date.now() - state.updatedAt > 180000;
  document.querySelector('#overlay-status').textContent = demo ? '' : state.error ? 'Daten nicht aktuell · Verbindung im Studio prüfen' : state.unverified ? `${state.unverified} Spiel(e) mit unklarer Teamzuordnung ausgelassen` : stale ? 'Daten nicht aktuell · Aktualisierung läuft' : state.updatedAt ? '' : state.configured ? 'Riot-Daten werden geladen …' : 'Spieler im Overlay Studio einrichten.';
}
async function poll() {
  try {
    const response = await fetch('/api/state');
    if (!response.ok) throw new Error();
    render(await response.json());
  } catch { document.querySelector('#overlay-status').textContent = 'Lokaler Dienst offline · letzte Werte werden angezeigt'; }
  setTimeout(poll, 3000);
}
if (demo) render({ mode: 'double', players: [{ name: 'Little Legend', tag: 'DUO', tier: 'DIAMOND', division: 'II', lp: 64 }, { name: 'Perfect Pair', tag: 'DUO', tier: 'EMERALD', division: 'I', lp: 82 }], games: 6, average: 2, recent: [1, 2, 1, 3, 2, 3].map(placement => ({ placement, startedAt: Date.now() })), updatedAt: Date.now() });
else poll();
