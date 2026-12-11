export const REGIONS = {
  euw1: 'europe', eun1: 'europe', tr1: 'europe', ru: 'europe', me1: 'europe',
  na1: 'americas', br1: 'americas', la1: 'americas', la2: 'americas',
  kr: 'asia', jp1: 'asia', oc1: 'sea', sg2: 'sea', tw2: 'sea', vn2: 'sea',
};
export const MODES = {
  ranked: { queue: 1100, league: 'RANKED_TFT' },
  double: { queue: 1160, league: 'RANKED_TFT_DOUBLE_UP' },
};
export const TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];

export function validateConfig(input, previous = {}) {
  if (!input || !Object.hasOwn(REGIONS, input.region) || !Object.hasOwn(MODES, input.mode)) {
    throw new Error('Please select a valid region and game mode.');
  }
  const count = input.mode === 'double' ? 2 : 1;
  if (!Array.isArray(input.players) || input.players.length < count || input.players.length > 2) throw new Error('Please enter all players.');
  const players = input.players.map(player => {
    const name = typeof player?.name === 'string' ? player.name.trim() : '';
    const tag = typeof player?.tag === 'string' ? player.tag.trim().replace(/^#/, '') : '';
    if (!name || !tag || name.length > 64 || tag.length > 16 || /[\x00-\x1f#]/.test(name + tag)) {
      throw new Error('Each player needs a valid name and tag.');
    }
    return { name, tag };
  });
  if (players.length === 2 && `${players[0].name}#${players[0].tag}`.toLowerCase() === `${players[1].name}#${players[1].tag}`.toLowerCase()) {
    throw new Error('Please enter two different players.');
  }
  const apiKey = typeof input.apiKey === 'string' && input.apiKey.trim() ? input.apiKey.trim() : previous.apiKey;
  if (typeof apiKey !== 'string' || !/^RGAPI-[A-Za-z0-9-]{10,100}$/.test(apiKey)) throw new Error('Please enter a Riot API token.');
  const showPlacements = input.showPlacements ?? previous.showPlacements ?? true;
  const showAverage = input.showAverage ?? previous.showAverage ?? true;
  const renderScale = input.renderScale ?? previous.renderScale ?? 2;
  if (typeof showPlacements !== 'boolean' || typeof showAverage !== 'boolean' || ![1, 2, 3].includes(renderScale)) {
    throw new Error('Invalid overlay display settings.');
  }
  return { region: input.region, mode: input.mode, players, apiKey, showPlacements, showAverage, renderScale };
}

export function rankFrom(entries, mode) {
  if (!Array.isArray(entries)) throw new Error('Unexpected rank data from Riot.');
  const entry = entries.find(e => e.queueType === MODES[mode].league);
  if (!entry) return { tier: 'UNRANKED', division: '', lp: null };
  if (!TIERS.includes(entry.tier)) throw new Error('Unknown rank in the Riot response.');
  return { tier: entry.tier, division: entry.rank ?? '', lp: entry.leaguePoints ?? 0 };
}

export function sessionStats(matches, puuids, mode, startedAt) {
  const results = [];
  let unverified = 0;
  for (const match of new Map(matches.map(m => [m.metadata?.match_id, m])).values()) {
    const info = match.info;
    // A session includes games started after its boundary, not games already in progress.
    const start = info?.gameCreation ?? info?.game_datetime;
    if (!info || (info.queue_id ?? info.queueId) !== MODES[mode].queue || !Number.isFinite(start) || start < startedAt) continue;
    const players = puuids.map(id => info.participants?.find(p => p.puuid === id));
    if (players.some(p => !p || !Number.isInteger(p.placement) || p.placement < 1 || p.placement > 8)) continue;
    let placement = players[0].placement;
    if (mode === 'double') {
      if (players.length !== 2) continue;
      // Current Double Up data uses distinct individual places 1..8; adjacent places form a team.
      // Reject ambiguous response shapes rather than count opponents as a duo.
      const placements = info.participants.map(p => p.placement);
      if (placements.length !== 8 || new Set(placements).size !== 8 || placements.some(p => !Number.isInteger(p) || p < 1 || p > 8)) {
        unverified++;
        continue;
      }
      placement = Math.ceil(placement / 2);
      if (placement !== Math.ceil(players[1].placement / 2)) continue;
    }
    results.push({ id: match.metadata.match_id, placement, startedAt: start });
  }
  results.sort((a, b) => b.startedAt - a.startedAt || a.id.localeCompare(b.id));
  return {
    games: results.length,
    average: results.length ? results.reduce((sum, m) => sum + m.placement, 0) / results.length : null,
    recent: results.slice(0, 10), unverified,
  };
}
