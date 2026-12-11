import { REGIONS, validateConfig, rankFrom, sessionStats } from './stats.js';
import { RiotClient, RiotError } from './riot.js';

export class Tracker {
  constructor({ config = null, save, client = new RiotClient(), now = Date.now }) {
    this.config = config;
    this.save = save;
    this.client = client;
    this.now = now;
    this.revision = 0;
    this.accounts = new Map();
    this.matches = new Map();
    this.leagues = new Map();
    this.nextRefresh = 0;
    this.running = null;
    this.state = this.emptyState();
  }
  emptyState() {
    return { configured: Boolean(this.config), mode: this.config?.mode ?? 'double', players: [], games: 0, average: null, recent: [], updatedAt: null, error: null, unverified: 0 };
  }
  publicConfig() {
    if (!this.config) return { region: 'euw1', mode: 'double', players: [], hasKey: false, startedAt: null };
    const { apiKey, ...safe } = this.config;
    return { ...safe, hasKey: Boolean(apiKey) };
  }
  snapshot() {
    return { ...this.state, showPlacements: this.config?.showPlacements ?? true, showAverage: this.config?.showAverage ?? true, startedAt: this.config?.startedAt ?? null, refreshing: Boolean(this.running), nextRefresh: Number.isFinite(this.nextRefresh) ? this.nextRefresh : null };
  }
  configure(input) {
    const next = validateConfig(input, this.config ?? {});
    const identityChanged = !this.config || JSON.stringify([next.region, next.players]) !== JSON.stringify([this.config.region, this.config.players]);
    next.startedAt = identityChanged ? this.now() : this.config.startedAt;
    this.save(next);
    const modeChanged = next.mode !== this.config?.mode;
    this.config = next;
    this.revision++;
    if (identityChanged) { this.accounts.clear(); this.matches.clear(); this.leagues.clear(); }
    if (identityChanged || modeChanged) this.state = this.emptyState();
    this.nextRefresh = 0;
  }
  updateDisplay(input) {
    if (!this.config) throw new Error('Save your players and token first.');
    if (!input || Object.keys(input).some(key => !['mode', 'showPlacements', 'showAverage', 'renderScale'].includes(key))) throw new Error('Invalid display settings.');
    if (input.mode === 'double' && this.config.players.length < 2) throw new Error('Enter your duo partner and select Save & connect once before switching to Double Up.');
    const next = { ...validateConfig({ ...this.config, ...input }), startedAt: this.config.startedAt };
    this.save(next);
    const modeChanged = next.mode !== this.config.mode;
    this.config = next;
    if (modeChanged) {
      this.revision++;
      const players = next.players.slice(0, next.mode === 'double' ? 2 : 1);
      const accounts = players.map(p => this.accounts.get(`${p.name}#${p.tag}`));
      if (accounts.every(a => a && this.leagues.has(a.puuid))) {
        this.state = { ...this.state, mode: next.mode,
          players: players.map((p, i) => ({ ...p, ...rankFrom(this.leagues.get(accounts[i].puuid), next.mode) })),
          ...sessionStats([...this.matches.values()], accounts.map(a => a.puuid), next.mode, next.startedAt),
        };
      } else this.state = this.emptyState();
      this.nextRefresh = 0;
    }
  }
  startSession(value) {
    if (!this.config) throw new Error('Please save your players and API token first.');
    const startedAt = value ? Date.parse(value) : this.now();
    if (!Number.isFinite(startedAt) || startedAt > this.now() || startedAt < this.now() - 7 * 86400000) throw new Error('The session start must be within the last seven days.');
    const config = { ...this.config, startedAt };
    this.save(config);
    this.config = config;
    this.revision++;
    this.state = this.emptyState();
    this.nextRefresh = 0;
  }
  refresh() {
    if (this.running) return this.running;
    if (!this.config || this.now() < this.nextRefresh) return Promise.resolve();
    const revision = this.revision;
    this.running = this.collect(revision).catch(error => {
      if (revision !== this.revision) return;
      this.state.error = error instanceof RiotError ? error.message : 'Unable to process data. Retrying automatically.';
      this.nextRefresh = error.status === 401 || error.status === 403 ? Infinity : Math.max(this.now() + 60000, error.retryAt ?? 0);
    }).finally(() => { this.running = null; });
    return this.running;
  }
  async collect(revision) {
    const config = this.config;
    const current = () => revision === this.revision;
    const regional = REGIONS[config.region];
    const get = (host, path) => this.client.get(host, path, config.apiKey, current);
    const players = [];
    for (const player of config.players.slice(0, config.mode === 'double' ? 2 : 1)) {
      const id = `${player.name}#${player.tag}`;
      let account = this.accounts.get(id);
      if (!account) {
        account = await get(regional === 'sea' ? 'asia' : regional, `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(player.name)}/${encodeURIComponent(player.tag)}`);
        if (typeof account.puuid !== 'string' || !account.puuid) throw new Error('Missing PUUID');
        if (!current()) return;
        this.accounts.set(id, account);
      }
      const entries = await get(config.region, `/tft/league/v1/by-puuid/${encodeURIComponent(account.puuid)}`);
      if (!current()) return;
      this.leagues.set(account.puuid, entries);
      players.push({ name: player.name, tag: player.tag, puuid: account.puuid, ...rankFrom(entries, config.mode) });
    }
    if (new Set(players.map(p => p.puuid)).size !== players.length) throw new RiotError('Both entries refer to the same Riot account. Please select two different players.', 400);
    // One player's history is sufficient: require both PUUIDs in the same team below.
    for (let start = 0; ; start += 100) {
      const ids = await get(regional, `/tft/match/v1/matches/by-puuid/${encodeURIComponent(players[0].puuid)}/ids?start=${start}&count=100&startTime=${Math.floor(config.startedAt / 1000)}`);
      if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) throw new Error('Invalid match list');
      for (const id of ids) {
        if (this.matches.has(id)) continue;
        const match = await get(regional, `/tft/match/v1/matches/${encodeURIComponent(id)}`);
        if (!match.info || match.metadata?.match_id !== id || !Array.isArray(match.info.participants)) throw new Error('Invalid match');
        if (!current()) return;
        this.matches.set(id, match);
      }
      if (ids.length < 100) break;
    }
    if (!current()) return;
    this.state = {
      configured: true, mode: config.mode,
      players: players.map(({ puuid, ...publicPlayer }) => publicPlayer),
      ...sessionStats([...this.matches.values()], players.map(p => p.puuid), config.mode, config.startedAt),
      updatedAt: this.now(), error: null,
    };
    this.nextRefresh = this.now() + 60000;
  }
}
