const form = document.querySelector('#settings');
const message = document.querySelector('#message');
const mode = document.querySelector('#mode');
const partner = document.querySelector('#partner');
const obsUrl = `${location.origin}/overlay`;
document.querySelector('#obs-url').textContent = obsUrl;
function showMode() { partner.hidden = mode.value !== 'double'; partner.disabled = partner.hidden; }
mode.addEventListener('change', showMode);
function showConfig(config) {
  mode.value = config.mode;
  form.elements.region.value = config.region;
  config.players.forEach((p, i) => { form.elements[`name${i + 1}`].value = p.name; form.elements[`tag${i + 1}`].value = p.tag; });
  form.elements.apiKey.value = '';
  form.elements.apiKey.required = !config.hasKey;
  document.querySelector('#key-hint').textContent = config.hasKey ? 'Token gespeichert. Leer lassen zum Beibehalten; neuen Token eingeben zum Ersetzen.' : 'Wird nur lokal gespeichert. Nach 24 Stunden hier ersetzen.';
  document.querySelector('#session-label').textContent = config.startedAt ? `Aktive Session seit ${new Date(config.startedAt).toLocaleString('de-DE')}` : 'Noch keine Session eingerichtet.';
  showMode();
}
async function post(route, data) {
  const response = await fetch(route, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Overlay-Request': '1' }, body: JSON.stringify(data) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const players = [1, ...(mode.value === 'double' ? [2] : [])].map(i => ({ name: form.elements[`name${i}`].value, tag: form.elements[`tag${i}`].value }));
    showConfig(await post('/api/config', { players, region: form.elements.region.value, mode: mode.value, apiKey: form.elements.apiKey.value }));
    message.textContent = 'Gespeichert. Riot-Daten werden geladen.';
    document.querySelector('#demo').checked = false;
    setPreview(false);
  } catch (error) { message.textContent = error.message; }
  finally { button.disabled = false; }
});
document.querySelector('#new-session').addEventListener('click', async event => {
  event.target.disabled = true;
  try {
    const value = document.querySelector('#session-time').value;
    showConfig(await post('/api/session', { startedAt: value ? new Date(value).toISOString() : null }));
    message.textContent = 'Neue Session gestartet.';
  } catch (error) { message.textContent = error.message; }
  finally { event.target.disabled = false; }
});
function setPreview(demo) {
  const frame = document.querySelector('#preview');
  frame.src = demo ? '/overlay?demo=1' : '/overlay';
  frame.title = demo ? 'OBS Overlay Vorschau mit Demodaten' : 'OBS Overlay Vorschau mit Riot-Daten';
}
document.querySelector('#demo').addEventListener('change', event => setPreview(event.target.checked));
document.querySelector('#copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(obsUrl); message.textContent = 'OBS-URL kopiert.'; }
  catch { message.textContent = `Bitte diese URL kopieren: ${obsUrl}`; }
});
async function poll() {
  try {
    const response = await fetch('/api/state');
    if (!response.ok) throw new Error();
    const state = await response.json();
    document.querySelector('#connection').textContent = state.error || (state.refreshing ? 'Riot-Daten werden geladen …' : state.updatedAt ? `Verbunden · zuletzt aktualisiert ${new Date(state.updatedAt).toLocaleTimeString('de-DE')}` : 'Warte auf Konfiguration und erste Daten.');
  } catch { document.querySelector('#connection').textContent = 'Lokaler Dienst ist nicht erreichbar.'; }
  setTimeout(poll, 3000);
}
try {
  const response = await fetch('/api/config');
  if (!response.ok) throw new Error('Einstellungen konnten nicht geladen werden.');
  const config = await response.json();
  showConfig(config);
  if (config.hasKey) { document.querySelector('#demo').checked = false; setPreview(false); }
} catch (error) { message.textContent = error.message; }
poll();
