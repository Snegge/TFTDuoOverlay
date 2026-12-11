import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import http from 'node:http';
import { validateConfig, sessionStats, rankFrom } from '../src/stats.js';
import { RiotClient } from '../src/riot.js';
import { Tracker } from '../src/tracker.js';
import { createApp } from '../server.js';

const token = 'RGAPI-local-test-placeholder';
const config = () => ({ region: 'euw1', mode: 'double', players: [{ name: 'One', tag: 'EUW' }, { name: 'Two', tag: 'EUW' }], apiKey: token, startedAt: 1000 });
test('display settings migrate, validate and preserve session and token', () => {
  const migrated = validateConfig(config());
  assert.equal(migrated.showAverage, true);
  assert.equal(migrated.showPlacements, true);
  assert.equal(migrated.renderScale, 2);
  assert.throws(() => validateConfig({ ...config(), showAverage: 'false' }));
  assert.throws(() => validateConfig({ ...config(), renderScale: 9 }));
  let saved;
  const tracker = new Tracker({ config: config(), save: value => { saved = value; } });
  tracker.configure({ ...config(), apiKey: '', showAverage: false, showPlacements: false, renderScale: 3 });
  assert.equal(saved.startedAt, 1000);
  assert.equal(saved.apiKey, token);
  const restarted = new Tracker({ config: { ...validateConfig(saved), startedAt: saved.startedAt }, save() {} });
  assert.equal(restarted.snapshot().showAverage, false);
  assert.equal(restarted.snapshot().showPlacements, false);
  assert.equal(restarted.publicConfig().renderScale, 3);
  assert.equal(validateConfig(config(), saved).showAverage, false);
});
function match(id, { queue = 1160, start = 2000, first = 1, second = 2 } = {}) {
  const participants = Array.from({ length: 8 }, (_, i) => ({ placement: i + 1, puuid: i + 1 === first ? 'one' : i + 1 === second ? 'two' : `other-${i}` }));
  return { metadata: { match_id: id }, info: { queue_id: queue, gameCreation: start, participants } };
}
test('config validates region, identity, token and preserves existing key', () => {
  assert.equal(validateConfig({ ...config(), apiKey: '' }, config()).apiKey, token);
  assert.throws(() => validateConfig({ ...config(), region: 'evil.example' }));
  assert.throws(() => validateConfig({ ...config(), region: '__proto__' }));
  assert.throws(() => validateConfig({ ...config(), players: [config().players[0], config().players[0]] }));
  assert.throws(() => validateConfig({ ...config(), apiKey: 'secret\nheader' }));
  assert.throws(() => validateConfig({ ...config(), players: [{ name: ' ', tag: 'EUW' }] }));
});
test('selects separate ladders, missing rank is unranked, zero LP is valid', () => {
  const entries = [{ queueType: 'RANKED_TFT', tier: 'GOLD', rank: 'I', leaguePoints: 52 }, { queueType: 'RANKED_TFT_DOUBLE_UP', tier: 'DIAMOND', rank: 'II' }];
  assert.equal(rankFrom(entries, 'ranked').lp, 52);
  assert.deepEqual(rankFrom(entries, 'double'), { tier: 'DIAMOND', division: 'II', lp: 0 });
  assert.equal(rankFrom([], 'double').tier, 'UNRANKED');
});
test('Double Up counts each shared team game once, normalizes 1..8 to 1..4 and excludes opponents', () => {
  const first = match('a');
  const stats = sessionStats([first, first, match('b', { first: 7, second: 8 }), match('opponents', { first: 1, second: 3 }), match('old', { start: 999 }), match('solo', { queue: 1100 })], ['one', 'two'], 'double', 1000);
  assert.equal(stats.games, 2);
  assert.equal(stats.average, 2.5);
  assert.deepEqual(stats.recent.map(m => m.placement), [1, 4]);
});
test('ambiguous Double Up placements are reported, not silently counted', () => {
  const data = match('a');
  data.info.participants.forEach(p => { p.placement = Math.ceil(p.placement / 2); });
  const stats = sessionStats([data], ['one', 'two'], 'double', 1000);
  assert.equal(stats.games, 0);
  assert.equal(stats.unverified, 1);
});
test('solo keeps eighth place and averages entire session, not only last ten', () => {
  const matches = Array.from({ length: 12 }, (_, i) => match(`m${i}`, { queue: 1100, first: i === 0 ? 8 : 1, second: 2, start: 2000 + i }));
  const stats = sessionStats(matches, ['one'], 'ranked', 1000);
  assert.equal(stats.games, 12);
  assert.equal(stats.recent.length, 10);
  assert.equal(stats.average, 19 / 12);
  assert.equal(stats.recent[0].id, 'm11');
  assert.equal(sessionStats([], ['one'], 'ranked', 0).average, null);
});
test('API key is sent only in header; requests are spaced and 429 honors Retry-After', async () => {
  let time = 0;
  const calls = [];
  const client = new RiotClient({ now: () => time, wait: async ms => { time += ms; }, fetcher: async (url, options) => {
    calls.push({ url, options, time });
    return calls.length === 2 ? new Response('', { status: 429, headers: { 'Retry-After': '180' } }) : Response.json([]);
  } });
  await client.get('euw1', '/tft/league/v1/by-puuid/one', token);
  await assert.rejects(client.get('euw1', '/tft/league/v1/by-puuid/two', token), e => e.status === 429 && e.retryAt === 181300);
  assert.equal(calls[1].time, 1300);
  assert.equal(calls[0].options.headers['X-Riot-Token'], token);
  assert.ok(!calls[0].url.includes(token));
  await assert.rejects(client.get('euw1', '/anything', token), e => e.status === 429);
  assert.equal(calls.length, 2);
});
test('403 and non-JSON upstream failures do not expose response bodies', async () => {
  for (const status of [403, 500]) {
    const client = new RiotClient({ wait: async () => {}, fetcher: async () => new Response(token, { status }) });
    await assert.rejects(client.get('euw1', '/test', token), error => error.status === status && !error.message.includes(token));
  }
});
function fakeRiot() {
  const calls = [];
  return { calls, async get(host, route) {
    calls.push({ host, route });
    if (route.includes('/by-riot-id/')) return { puuid: route.includes('/One/') ? 'one' : 'two' };
    if (route.includes('/league/')) return [{ queueType: 'RANKED_TFT_DOUBLE_UP', tier: 'GOLD', rank: 'II', leaguePoints: 42 }];
    if (route.includes('/ids?')) return ['game'];
    return match('game');
  } };
}
test('live display changes preserve accounts, session, token and cached mode data', async () => {
  let saved;
  const client = fakeRiot();
  const tracker = new Tracker({ config: config(), client, save: value => { saved = value; } });
  await tracker.refresh();
  const requests = client.calls.length;
  const revision = tracker.revision;
  tracker.updateDisplay({ showAverage: false, showPlacements: false });
  assert.equal(tracker.revision, revision);
  assert.equal(client.calls.length, requests);
  assert.equal(tracker.snapshot().showAverage, false);
  tracker.updateDisplay({ mode: 'ranked' });
  assert.equal(tracker.snapshot().mode, 'ranked');
  assert.equal(tracker.snapshot().players.length, 1);
  assert.equal(tracker.snapshot().players[0].tier, 'UNRANKED');
  assert.equal(tracker.snapshot().games, 0);
  assert.equal(saved.players.length, 2);
  tracker.updateDisplay({ mode: 'double' });
  assert.equal(tracker.snapshot().players.length, 2);
  assert.equal(tracker.snapshot().games, 1);
  assert.equal(saved.startedAt, 1000);
  assert.equal(saved.apiKey, token);
  assert.throws(() => tracker.updateDisplay({ apiKey: 'replacement' }));
  assert.throws(() => tracker.updateDisplay({ showAverage: 'yes' }));
  assert.throws(() => tracker.updateDisplay({ mode: 'invalid' }));
  const solo = new Tracker({ config: { ...config(), mode: 'ranked', players: config().players.slice(0, 1) }, save() {} });
  assert.throws(() => solo.updateDisplay({ mode: 'double' }), /duo partner/);
  assert.equal(solo.config.mode, 'ranked');
});
test('tracker caches matches, redacts token and persists session across key changes', async () => {
  const client = fakeRiot();
  let saved;
  let time = 5000;
  const tracker = new Tracker({ config: config(), client, now: () => time, save: next => { saved = next; } });
  await tracker.refresh();
  assert.equal(tracker.snapshot().games, 1);
  assert.equal(tracker.snapshot().players.length, 2);
  assert.ok(!JSON.stringify(tracker.publicConfig()).includes(token));
  time += 60001;
  await tracker.refresh();
  assert.equal(client.calls.filter(c => c.route.endsWith('/game')).length, 1);
  tracker.configure({ ...config(), apiKey: 'RGAPI-replacement-placeholder' });
  assert.equal(saved.startedAt, 1000);
  tracker.startSession();
  assert.equal(saved.startedAt, time);
  assert.equal(tracker.snapshot().games, 0);
});
test('auth failures pause retries until configuration changes', async () => {
  let count = 0;
  const client = new RiotClient({ wait: async () => {}, fetcher: async () => { count++; return new Response('', { status: 403 }); } });
  const tracker = new Tracker({ config: config(), client, save() {} });
  await tracker.refresh();
  await tracker.refresh();
  assert.equal(count, 1);
  tracker.configure(config());
  await tracker.refresh();
  assert.equal(count, 2);
});
test('configuration changed during fetch cannot publish old results', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const client = { async get() { await gate; return { puuid: 'old' }; } };
  const tracker = new Tracker({ config: config(), client, save() {} });
  const pending = tracker.refresh();
  tracker.configure({ ...config(), players: [{ name: 'New', tag: 'EUW' }, { name: 'Partner', tag: 'EUW' }] });
  release();
  await pending;
  assert.equal(tracker.snapshot().players.length, 0);
  assert.equal(tracker.accounts.size, 0);
});
test('history paginates beyond 100 IDs and follows regional routing', async () => {
  const ids = Array.from({ length: 101 }, (_, i) => `id${i}`);
  const routes = [];
  const client = { async get(host, route) {
    routes.push({ host, route });
    if (route.includes('/by-riot-id/')) return { puuid: route.includes('/One/') ? 'one' : 'two' };
    if (route.includes('/league/')) return [];
    if (route.includes('/ids?')) return route.includes('start=100&') ? ids.slice(100) : ids.slice(0, 100);
    return match(route.split('/').pop());
  } };
  const tracker = new Tracker({ config: { ...config(), region: 'sg2' }, client, save() {} });
  await tracker.refresh();
  assert.equal(tracker.snapshot().games, 101);
  assert.equal(routes.filter(r => r.route.includes('/ids?')).length, 2);
  assert.equal(routes.find(r => r.route.includes('/by-riot-id/')).host, 'asia');
  assert.equal(routes.find(r => r.route.includes('/league/')).host, 'sg2');
  assert.equal(routes.find(r => r.route.includes('/ids?')).host, 'sea');
});
test('HTTP setup, persistence, static images, secret isolation and local-origin protection', async t => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'tft-overlay-test-'));
  const { server, tracker } = createApp({ dataDir, client: fakeRiot() });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); rmSync(dataDir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, extra = {}) => fetch(`${base}/api/config`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Overlay-Request': '1', ...extra }, body: JSON.stringify(body) });
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await fetch(base + '/ranks/diamond.png')).headers.get('content-type'), 'image/png');
  assert.equal((await fetch(base + '/.data/config.json')).status, 404);
  assert.equal((await post(config(), { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(config(), { 'X-Overlay-Request': '0' })).status, 403);
  const foreignHostStatus = await new Promise((resolve, reject) => {
    http.get(base, { headers: { Host: 'evil.example' } }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject);
  });
  assert.equal(foreignHostStatus, 403);
  const response = await post(config());
  assert.equal(response.status, 200);
  assert.ok(!(await response.text()).includes(token));
  await tracker.refresh();
  const safe = await (await fetch(base + '/api/state')).text();
  assert.ok(!safe.includes(token));
  const saved = JSON.parse(readFileSync(path.join(dataDir, 'config.json')));
  assert.equal(saved.apiKey, token);
  const live = await fetch(base + '/api/display', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Overlay-Request': '1' }, body: JSON.stringify({ mode: 'ranked', showAverage: false }) });
  assert.equal(live.status, 200);
  assert.ok(!(await live.text()).includes(token));
  const restarted = createApp({ dataDir, client: fakeRiot() });
  restarted.server.emit('close');
  assert.equal(restarted.tracker.publicConfig().startedAt, saved.startedAt);
  assert.equal(restarted.tracker.publicConfig().mode, 'ranked');
  assert.equal(restarted.tracker.publicConfig().players.length, 2);
  assert.equal(restarted.tracker.snapshot().showAverage, false);
});
