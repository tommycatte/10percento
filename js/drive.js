// 10% — salvataggio e sincronizzazione su Google Drive (cartella privata dell'app)
//
// Due modi di ottenere l'accesso:
// - con il servizio di accesso (config.js → authServer): si dà il permesso una volta sola per dispositivo,
//   poi il servizio rinnova l'accesso da solo e la sincronizzazione è automatica;
// - senza servizio: Google concede un accesso di circa un'ora, poi va riconfermato con un tocco.
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const DATA_NAME = '10percento-dati.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const K_TOKEN = '10p-token', K_RT = '10p-rt';

let token = null; // { access_token, expires_at }
let refreshing = null;

const authServer = () => (window.APP_CONFIG && window.APP_CONFIG.authServer || '').replace(/\/+$/, '');
const lsGet = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* niente */ } };

{
  const t = lsGet(K_TOKEN) || (() => { try { return JSON.parse(sessionStorage.getItem(K_TOKEN) || 'null'); } catch { return null; } })();
  if (t && t.expires_at > Date.now() + 60000) token = t;
}

function setToken(access_token, expires_in) {
  token = { access_token, expires_at: Date.now() + (Number(expires_in) || 3600) * 1000 };
  lsSet(K_TOKEN, token);
}

function loadGIS() {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => res();
    s.onerror = () => rej(new Error('Non riesco a raggiungere Google. Sei connesso a internet?'));
    document.head.appendChild(s);
  });
}

export function hasToken() { return !!(token && token.expires_at > Date.now() + 60000); }
// collegato in modo permanente (il servizio può rinnovare l'accesso senza chiedere)
export function hasAutoAccess() { return !!(authServer() && lsGet(K_RT)); }
export function isLinked() { return hasToken() || hasAutoAccess(); }
export function autoMode() { return !!authServer(); }

async function callServer(path, body) {
  let res;
  try {
    res = await fetch(authServer() + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error('Senza connessione: riprovo più tardi.'); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (j.error === 'invalid_grant') { lsSet(K_RT, null); throw Object.assign(new Error("L'accesso a Google è scaduto o è stato revocato: ricollega Google Drive."), { needAuth: true }); }
    throw new Error('Servizio di accesso: ' + (j.message || j.error || res.status));
  }
  return j;
}

// Rinnova l'accesso senza chiedere nulla all'utente, se possibile
async function ensureToken() {
  if (hasToken()) return true;
  if (!hasAutoAccess()) return false;
  if (!refreshing) {
    refreshing = callServer('/refresh', { rt: lsGet(K_RT) })
      .then(j => { setToken(j.access_token, j.expires_in); return true; })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

// Collegamento: va chiamato da un tocco dell'utente (Google apre una finestrella)
export async function connect(clientId, { first = false } = {}) {
  if (!clientId) throw new Error("Manca l'identificativo Google dell'app (Client ID). Vedi Impostazioni → Google Drive.");
  if (await ensureToken().catch(() => false)) return token;
  await loadGIS();
  if (authServer()) {
    // accesso permanente: Google dà un codice, il servizio lo scambia con la chiave di rinnovo
    const code = await new Promise((resolve, reject) => {
      const c = google.accounts.oauth2.initCodeClient({
        client_id: clientId, scope: SCOPE, ux_mode: 'popup',
        callback: r => r.error ? reject(new Error('Accesso a Google non riuscito: ' + r.error)) : resolve(r.code),
        error_callback: err => reject(new Error(err?.type === 'popup_closed' ? 'Finestra di Google chiusa.' : 'Accesso a Google non riuscito.')),
      });
      c.requestCode();
    });
    const j = await callServer('/exchange', { code });
    lsSet(K_RT, j.rt);
    setToken(j.access_token, j.expires_in);
    return token;
  }
  // senza servizio: accesso di circa un'ora
  return new Promise((resolve, reject) => {
    const tc = google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPE,
      callback: r => { if (r.error) reject(new Error('Accesso a Google non riuscito: ' + r.error)); else { setToken(r.access_token, r.expires_in); resolve(token); } },
      error_callback: err => reject(new Error(err?.type === 'popup_closed' ? 'Finestra di Google chiusa.' : 'Accesso a Google non riuscito.')),
    });
    tc.requestAccessToken({ prompt: first ? 'consent' : '' });
  });
}

export async function disconnect() {
  const rt = lsGet(K_RT);
  if (rt && authServer()) { try { await callServer('/revoke', { rt }); } catch { /* niente */ } }
  else if (token && globalThis.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token.access_token, () => {});
  token = null;
  lsSet(K_RT, null); lsSet(K_TOKEN, null);
  try { sessionStorage.removeItem(K_TOKEN); } catch { /* niente */ }
}

async function api(url, opts = {}, retry = true) {
  if (!(await ensureToken())) throw Object.assign(new Error('Serve riconnettersi a Google'), { needAuth: true });
  let res;
  try {
    res = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + token.access_token, ...(opts.headers || {}) } });
  } catch { throw new Error('Senza connessione: riprovo più tardi.'); }
  if (res.status === 401) {
    token = null; lsSet(K_TOKEN, null);
    if (retry && hasAutoAccess()) return api(url, opts, false);
    throw Object.assign(new Error('Serve riconnettersi a Google'), { needAuth: true });
  }
  if (!res.ok) throw new Error('Errore di Google Drive (' + res.status + ')');
  return res;
}

async function findFile(name) {
  const q = encodeURIComponent(`name='${name}' and trashed=false`);
  const r = await api(`${API}/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)&pageSize=10`);
  const j = await r.json();
  return j.files?.[0] || null;
}

async function listBackups() {
  const q = encodeURIComponent(`name contains 'backup-' and trashed=false`);
  const r = await api(`${API}/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)&orderBy=name desc&pageSize=100`);
  return (await r.json()).files || [];
}

async function createFile(name, body) {
  const meta = { name, parents: ['appDataFolder'], mimeType: 'application/json' };
  const boundary = 'b10p' + Math.random().toString(36).slice(2);
  const payload = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
  const r = await api(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: payload,
  });
  return (await r.json()).id;
}

async function updateFile(id, body) {
  await api(`${UPLOAD}/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
}

export async function download() {
  const f = await findFile(DATA_NAME);
  if (!f) return { file: null, data: null };
  const r = await api(`${API}/files/${f.id}?alt=media`);
  return { file: f, data: await r.json() };
}

export async function upload(fileId, data) {
  const body = JSON.stringify(data);
  if (fileId) await updateFile(fileId, body); else fileId = await createFile(DATA_NAME, body);
  return fileId;
}

// Copia datata una volta a settimana; si tengono le ultime 12
export async function weeklyBackup(data) {
  const list = await listBackups();
  const d = new Date();
  const name = `backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const last = list[0];
  if (last && (Date.now() - new Date(last.modifiedTime).getTime()) < 7 * 86400000) return false;
  await createFile(name, JSON.stringify(data));
  for (const old of list.slice(11)) {
    try { await api(`${API}/files/${old.id}`, { method: 'DELETE' }); } catch { /* niente */ }
  }
  return true;
}

export async function backupsList() { return listBackups(); }
export async function readBackup(id) { const r = await api(`${API}/files/${id}?alt=media`); return r.json(); }

export async function whoAmI() {
  try { const r = await api(`${API}/about?fields=user(emailAddress,displayName)`); return (await r.json()).user; } catch { return null; }
}
