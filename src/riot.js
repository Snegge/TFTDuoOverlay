import { setTimeout as sleep } from 'node:timers/promises';

export class RiotError extends Error {
  constructor(message, status, retryAt = 0) {
    super(message);
    this.status = status;
    this.retryAt = retryAt;
  }
}

export class RiotClient {
  constructor({ fetcher = fetch, now = Date.now, wait = sleep } = {}) {
    this.fetcher = fetcher;
    this.now = now;
    this.wait = wait;
    this.nextRequestAt = 0;
    this.blockedUntil = 0;
  }

  async get(host, path, key, isCurrent = () => true) {
    if (this.blockedUntil > this.now()) throw new RiotError('Riot rate limit reached. Retrying automatically.', 429, this.blockedUntil);
    await this.wait(Math.max(0, this.nextRequestAt - this.now()));
    if (!isCurrent()) throw new Error('Settings have changed.');
    // Stay below 100 requests / 120 seconds even while backfilling history.
    this.nextRequestAt = this.now() + 1300;
    let response;
    try {
      response = await this.fetcher(`https://${host}.api.riotgames.com${path}`, {
        headers: { 'X-Riot-Token': key }, signal: AbortSignal.timeout(10000), redirect: 'error',
      });
    } catch {
      throw new RiotError('Riot is unavailable. Retrying the connection automatically.', 503);
    }
    if (response.status === 429) {
      const retry = response.headers.get('retry-after');
      const delay = /^\d+(\.\d+)?$/.test(retry ?? '') ? Number(retry) * 1000 : Date.parse(retry) - this.now();
      this.blockedUntil = this.now() + Math.max(1000, Number.isFinite(delay) ? delay : 120000);
      throw new RiotError('Riot rate limit reached. Retrying automatically.', 429, this.blockedUntil);
    }
    if ([401, 403].includes(response.status)) throw new RiotError('Riot denied access. Renew your token or check API permissions.', response.status);
    if (response.status === 404) throw new RiotError('Riot data not found. Check the name, tag and region; new matches may take time to appear.', 404);
    if (!response.ok) throw new RiotError(`Riot returned HTTP ${response.status}. Retrying automatically.`, response.status);
    try { return await response.json(); }
    catch { throw new RiotError('Riot returned invalid data.', 502); }
  }
}
