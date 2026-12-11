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
    if (this.blockedUntil > this.now()) throw new RiotError('Riot-Anfragelimit erreicht. Automatischer neuer Versuch folgt.', 429, this.blockedUntil);
    await this.wait(Math.max(0, this.nextRequestAt - this.now()));
    if (!isCurrent()) throw new Error('Einstellungen wurden geändert.');
    // Stay below 100 requests / 120 seconds even while backfilling history.
    this.nextRequestAt = this.now() + 1300;
    let response;
    try {
      response = await this.fetcher(`https://${host}.api.riotgames.com${path}`, {
        headers: { 'X-Riot-Token': key }, signal: AbortSignal.timeout(10000), redirect: 'error',
      });
    } catch {
      throw new RiotError('Riot ist nicht erreichbar. Verbindung wird automatisch erneut versucht.', 503);
    }
    if (response.status === 429) {
      const retry = response.headers.get('retry-after');
      const delay = /^\d+(\.\d+)?$/.test(retry ?? '') ? Number(retry) * 1000 : Date.parse(retry) - this.now();
      this.blockedUntil = this.now() + Math.max(1000, Number.isFinite(delay) ? delay : 120000);
      throw new RiotError('Riot-Anfragelimit erreicht. Automatischer neuer Versuch folgt.', 429, this.blockedUntil);
    }
    if ([401, 403].includes(response.status)) throw new RiotError('Riot verweigert den Zugriff. Token erneuern oder API-Berechtigung prüfen.', response.status);
    if (response.status === 404) throw new RiotError('Riot-Daten nicht gefunden. Name, Tag und Region prüfen; ein neues Match kann verzögert verfügbar sein.', 404);
    if (!response.ok) throw new RiotError(`Riot meldet HTTP ${response.status}. Neuer Versuch folgt.`, response.status);
    try { return await response.json(); }
    catch { throw new RiotError('Riot hat ungültige Daten geliefert.', 502); }
  }
}
