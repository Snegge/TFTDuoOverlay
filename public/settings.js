const form = document.querySelector('#settings');
const message = document.querySelector('#message');
const mode = document.querySelector('#mode');
const partner = document.querySelector('#partner');
let obsUrl;
let hasKey = false;
let displaySave = Promise.resolve();
let savedDisplay = {};
function saveDisplay(patch) {
  if (!hasKey) {
    message.textContent = 'Preview updated. Save your players and token once to enable the live overlay.';
    return;
  }
  displaySave = displaySave.then(async () => {
    try {
      const saved = await post('/api/display', patch);
      savedDisplay = saved;
      message.textContent = 'Overlay updated.';
    } catch (error) {
      message.textContent = error.message;
      // Keep a requested Double Up mode open so a missing partner can be entered.
      for (const [key, id] of [['showPlacements', 'show-placements'], ['showAverage', 'show-average']]) {
        if (key in patch) document.querySelector(`#${id}`).checked = savedDisplay[key] ?? true;
      }
      if ('renderScale' in patch) {
        document.querySelector('#render-scale').value = savedDisplay.renderScale ?? 2;
        updateOutput();
      }
      if ('mode' in patch && !(patch.mode === 'double' && savedDisplay.players?.length < 2)) {
        mode.value = savedDisplay.mode;
        showMode();
      }
    }
    setPreview(document.querySelector('#demo').checked);
  });
}
function updateOutput() {
  const scale = Number(document.querySelector('#render-scale').value);
  obsUrl = `${location.origin}/overlay?scale=${scale}`;
  document.querySelector('#obs-url').textContent = obsUrl;
  document.querySelector('#source-size').textContent = `OBS Browser source: Width ${760 * scale} · Height ${300 * scale}`;
}
for (const id of ['show-placements', 'show-average', 'render-scale']) {
  document.querySelector(`#${id}`).addEventListener('change', () => {
    updateOutput();
    setPreview(document.querySelector('#demo').checked);
    const key = { 'show-placements': 'showPlacements', 'show-average': 'showAverage', 'render-scale': 'renderScale' }[id];
    saveDisplay({ [key]: id === 'render-scale' ? Number(document.querySelector(`#${id}`).value) : document.querySelector(`#${id}`).checked });
  });
}
updateOutput();
function showMode() {
  partner.hidden = mode.value !== 'double'; partner.disabled = partner.hidden;
  document.querySelectorAll('.mode-toggle button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === mode.value)));
}
document.querySelectorAll('.mode-toggle button').forEach(button => button.addEventListener('click', () => {
  if (mode.value === button.dataset.mode) return;
  mode.value = button.dataset.mode;
  showMode();
  setPreview(document.querySelector('#demo').checked);
  saveDisplay({ mode: mode.value });
}));
function showTokenEditor(editing) {
  document.querySelector('#token-saved').hidden = !hasKey;
  document.querySelector('#token-editor').hidden = !editing;
  document.querySelector('#change-token').hidden = editing;
  document.querySelector('#change-token').setAttribute('aria-expanded', String(editing));
  document.querySelector('#cancel-token').hidden = !hasKey;
  form.elements.apiKey.disabled = !editing;
  form.elements.apiKey.required = editing;
  form.elements.apiKey.value = '';
}
document.querySelector('#change-token').addEventListener('click', () => {
  showTokenEditor(true);
  form.elements.apiKey.focus();
});
document.querySelector('#cancel-token').addEventListener('click', () => {
  showTokenEditor(false);
  document.querySelector('#change-token').focus();
});
function showConfig(config) {
  savedDisplay = config;
  mode.value = config.mode;
  document.querySelector('#show-placements').checked = config.showPlacements ?? true;
  document.querySelector('#show-average').checked = config.showAverage ?? true;
  document.querySelector('#render-scale').value = config.renderScale ?? 2;
  updateOutput();
  form.elements.region.value = config.region;
  config.players.forEach((p, i) => { form.elements[`name${i + 1}`].value = p.name; form.elements[`tag${i + 1}`].value = p.tag; });
  hasKey = config.hasKey;
  showTokenEditor(!hasKey);
  document.querySelector('#key-hint').textContent = hasKey ? 'Enter a new token, then select Save & connect. Cancel to keep your saved token.' : 'Stored locally only. Development tokens expire after 24 hours.';
  document.querySelector('#session-label').textContent = config.startedAt ? `Active session since ${new Date(config.startedAt).toLocaleString('en-GB')}` : 'Save your players and token to start your first session.';
  document.querySelector('#new-session').disabled = !config.hasKey;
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
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await displaySave;
    const includePartner = mode.value === 'double' || (form.elements.name2.value.trim() && form.elements.tag2.value.trim());
    const players = [1, ...(includePartner ? [2] : [])].map(i => ({ name: form.elements[`name${i}`].value, tag: form.elements[`tag${i}`].value }));
    showConfig(await post('/api/config', { players, region: form.elements.region.value, mode: mode.value, apiKey: form.elements.apiKey.value, showPlacements: document.querySelector('#show-placements').checked, showAverage: document.querySelector('#show-average').checked, renderScale: Number(document.querySelector('#render-scale').value) }));
    message.textContent = 'Saved. Loading Riot data.';
    document.querySelector('#demo').checked = false;
    setPreview(false);
  } catch (error) { message.textContent = error.message; }
  finally { button.disabled = false; }
});
document.querySelector('#new-session').addEventListener('click', async event => {
  event.target.disabled = true;
  try {
    await displaySave;
    const value = document.querySelector('#session-time').value;
    showConfig(await post('/api/session', { startedAt: value ? new Date(value).toISOString() : null }));
    message.textContent = 'New session started.';
  } catch (error) { message.textContent = error.message; }
  finally { event.target.disabled = false; }
});
function setPreview(demo) {
  const frame = document.querySelector('#preview');
  const options = new URLSearchParams();
  if (demo) {
    options.set('placements', document.querySelector('#show-placements').checked ? '1' : '0');
    options.set('average', document.querySelector('#show-average').checked ? '1' : '0');
    options.set('demo', '1'); options.set('mode', mode.value);
  }
  frame.src = `/overlay?${options}`;
  frame.title = demo ? 'OBS overlay preview with demo data' : 'OBS overlay preview with Riot data';
}
document.querySelector('#demo').addEventListener('change', event => setPreview(event.target.checked));
document.querySelector('#copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(obsUrl); message.textContent = 'OBS URL copied.'; }
  catch { message.textContent = `Please copy this URL: ${obsUrl}`; }
});
async function poll() {
  try {
    const response = await fetch('/api/state');
    if (!response.ok) throw new Error();
    const state = await response.json();
    document.querySelector('#connection').textContent = state.error || (state.refreshing ? 'Loading Riot data …' : state.updatedAt ? `Connected · last updated ${new Date(state.updatedAt).toLocaleTimeString('en-GB')}` : 'Waiting for setup and initial data.');
  } catch { document.querySelector('#connection').textContent = 'The local service is unavailable.'; }
  setTimeout(poll, 3000);
}
try {
  const response = await fetch('/api/config');
  if (!response.ok) throw new Error('Unable to load settings.');
  const config = await response.json();
  showConfig(config);
  if (config.hasKey) { document.querySelector('#demo').checked = false; setPreview(false); }
} catch (error) { message.textContent = error.message; }
poll();
