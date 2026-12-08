// 10% — salvataggio e sincronizzazione su Google Drive (cartella privata dell'app)
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const DATA_NAME = '10percento-dati.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

let tokenClient = null;
let token = null; // { access_token, expires_at }
let pending = null;

try {
  const t = JSON.parse(sessionStorage.getItem('10p-token') || 'null');
  if (t && t.expires_at > Date.now() + 60000) token = t;
} catch { /* niente */ }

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

// Va chiamata da un tocco dell'utente (Google apre una finestrella)
export async function connect(clientId, { first = false } = {}) {
  if (!clientId) throw new Error("Manca l'identificativo Google dell'app (Client ID). Vedi Impostazioni → Google Drive.");
  await loadGIS();
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    if (!tokenClient || tokenClient._cid !== clientId) {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPE,
        callback: resp => {
          const p = pending; pending = null;
          if (resp.error) { p?.reject(new Error('Accesso a Google non riuscito: ' + resp.error)); return; }
          token = { access_token: resp.access_token, expires_at: Date.now() + (Number(resp.expires_in) || 3600) * 1000 };
          try { sessionStorage.setItem('10p-token', JSON.stringify(token)); } catch { /* niente */ }
          p?.resolve(token);
        },
        error_callback: err => {
          const p = pending; pending = null;
          p?.reject(new Error(err?.type === 'popup_closed' ? 'Finestra di Google chiusa.' : 'Accesso a Google non riuscito.'));
        },
      });
      tokenClient._cid = clientId;
    }
    tokenClient.requestAccessToken({ prompt: first ? 'consent' : '' });
  });
}

export function disconnect() {
  if (token && globalThis.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token.access_token, () => {});
  token = null;
  try { sessionStorage.removeItem('10p-token'); } catch { /* niente */ }
}

async function api(url, opts = {}) {
  if (!hasToken()) throw Object.assign(new Error('Serve riconnettersi a Google'), { needAuth: true });
  const res = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + token.access_token, ...(opts.headers || {}) } });
  if (res.status === 401) { token = null; throw Object.assign(new Error('Serve riconnettersi a Google'), { needAuth: true }); }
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
