# 10% — rendiconto personale

App web installabile (iPhone, Android, Mac, Windows) per registrare entrate e uscite e preparare il rendiconto annuale per l'economo (modello CSFC: libro giornale, rendiconto, preventivo, nota al rendiconto).

- Funziona anche senza connessione; i dati restano sul dispositivo.
- Sincronizzazione e copie di sicurezza nella cartella privata dell'app su Google Drive.
- Importa la lista movimenti di Banco BPM (Excel) e gli estratti American Express (Excel o CSV); propone le categorie e impara dalle conferme.
- Movimenti ricorrenti con pausa e ripresa.
- Esporta il rendiconto in Excel con le formule (corrette rispetto al modello originale).

---

## Guida alla pubblicazione (una volta sola)

### 1. GitHub: mettere l'app online

1. Crea un account gratuito su <https://github.com/signup>. Il nome utente comparirà nell'indirizzo dell'app (es. `tcatellani` → `https://tcatellani.github.io/10percento/`).
2. In alto a destra **+ → New repository**. Nome: `10percento`. Lascia **Public** (necessario per la pubblicazione gratuita: è pubblico il codice, non i dati). Tocca **Create repository**.
3. Nella pagina che si apre, tocca **uploading an existing file**. Trascina **tutto il contenuto** della cartella `10percento` (i file e le cartelle `js`, `icons`, `vendor`), non la cartella stessa. Usa Chrome se Safari non accetta le cartelle. In basso, **Commit changes**.
4. **Settings → Pages**. In *Build and deployment*: Source **Deploy from a branch**, Branch **main** e **/ (root)**, poi **Save**.
5. Dopo uno o due minuti l'app è su `https://NOMEUTENTE.github.io/10percento/`.

### 2. Google Cloud: permettere il salvataggio su Drive

1. Vai su <https://console.cloud.google.com/> con il tuo account Google e accetta i termini.
2. In alto, selettore dei progetti → **Nuovo progetto** → nome `10percento` → **Crea**, poi selezionalo.
3. Menu ☰ → **API e servizi → Libreria** → cerca **Google Drive API** → **Abilita**.
4. Menu ☰ → **Google Auth Platform** (o *Schermata consenso OAuth*) → **Inizia**:
   - Nome app: `10%`; email di assistenza: la tua.
   - Pubblico: **Esterno**.
   - Email di contatto: la tua → **Crea**.
5. **Accesso ai dati → Aggiungi o rimuovi ambiti**: cerca e spunta `.../auth/drive.appdata` → **Aggiorna** → **Salva**.
6. **Pubblico → Utenti di test → Add users**: aggiungi il tuo indirizzo Gmail (e quello di chi prova l'app con te, fino a 100).
7. **Client → Crea client**: tipo **Applicazione web**, nome `10% web`. In **Origini JavaScript autorizzate** aggiungi `https://NOMEUTENTE.github.io` (senza `/10percento` e senza barra finale) → **Crea**. Copia l'**ID client** (finisce con `.apps.googleusercontent.com`).
8. Su GitHub apri `config.js` → icona della matita → incolla l'ID tra gli apici di `googleClientId: ''` → **Commit changes**. Dopo un minuto l'app usa Drive.

### 3. Installare l'app

- **iPhone**: apri l'indirizzo con **Safari** → **Condividi** → **Aggiungi alla schermata Home**. Apri 10% dall'icona e solo lì fai la configurazione iniziale: su iPhone i dati dell'icona sono separati da quelli di Safari.
- **Mac**: Safari → **File → Aggiungi al Dock** (oppure Chrome → icona di installazione nella barra dell'indirizzo).
- **Android**: Chrome → menu ⋮ → **Installa app**.
- **Windows**: Chrome o Edge → icona di installazione nella barra dell'indirizzo.

Sul secondo dispositivo: configurazione iniziale con il nome, poi **Altro → Google Drive → Collega e sincronizza**: i dati arrivano dal primo.

### 4. Condividere con altri

Basta mandare l'indirizzo. Ognuno ha i propri dati, sul proprio dispositivo e nel proprio Drive.
Finché il progetto Google è *in test*, Drive funziona solo per gli utenti aggiunti al punto 2.6. Per aprirlo a tutti: **Google Auth Platform → Pubblico → Pubblica app**, indicando come informativa sulla privacy `https://NOMEUTENTE.github.io/10percento/privacy.html`.

### Aggiornare l'app

Carica di nuovo i file modificati su GitHub (stessa procedura del punto 1.3). Gli utenti ricevono l'aggiornamento alla successiva apertura con connessione.

### 5. Sincronizzazione automatica (servizio su Cloudflare)

Senza un piccolo servizio, Google concede a un'app solo browser un accesso di circa un'ora. Il file `cloudflare/worker.js` (fuori da questa cartella) è un servizio gratuito su Cloudflare Workers che custodisce, cifrata sul dispositivo dell'utente, la chiave di rinnovo e procura un nuovo accesso quando serve. Non salva dati.

1. Google Cloud → Google Auth Platform → **Client** → `10% web` → copia (o aggiungi) il **client secret**.
2. Google Auth Platform → **Pubblico** → **Pubblica app** (in prova la chiave di rinnovo scade dopo 7 giorni).
3. Cloudflare → Workers & Pages → crea un Worker `10percento-auth`, incolla `worker.js`, Deploy.
4. Nel Worker, Settings → Variables and Secrets: `GOOGLE_CLIENT_ID` (testo), `GOOGLE_CLIENT_SECRET` (segreto), `ENC_KEY` (segreto, una frase lunga a caso), `ALLOWED_ORIGINS` (testo: `https://tommycatte.github.io`).
5. In `config.js` metti l'indirizzo del Worker in `authServer`.
