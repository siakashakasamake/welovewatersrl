# Pannello di gestione Love Water

Indirizzo: **https://lovewaterpiacenza.netlify.app/admin/**. Lo usa una sola persona: il titolare.

## Cosa fa

| Sezione | Cosa permette |
|---|---|
| Riepilogo | Richieste nuove, visitatori, contatti e moduli degli ultimi 7 giorni |
| Richieste | Messaggi arrivati da Contatti, Preventivo e Assistenza: stato (nuova / in lavorazione / chiusa), note interne, chiama, WhatsApp, rispondi, elimina. Per ogni richiesta: da dove arriva (Google, Facebook, accesso diretto, campagna…), prima pagina vista e pagina del modulo. Risposte pronte da inviare su WhatsApp o per email. Crea cliente dalla richiesta. Esporta in Excel |
| Clienti e manutenzioni | Schede clienti con impianti installati, intervalli di manutenzione e interventi fatti. Scadenzario delle manutenzioni dei prossimi 60 giorni con promemoria WhatsApp già scritto e pulsante «Fatta» che calcola la prossima data. Esporta in Excel |
| Testi e foto | Si apre una pagina del sito, si clicca sul testo e si scrive. Si clicca su una foto per sostituirla. Si aggiungono o tolgono domande FAQ e voci degli elenchi. Titolo e descrizione per Google |
| Prodotti | Modelli delle 8 pagine prodotto: nome, tipo, descrizione, caratteristiche, foto, scheda PDF (l'anteprima del PDF si crea da sola), ordine |
| Statistiche | Visitatori, pagine più viste, chiamate, WhatsApp, email, moduli, da dove arrivano (Google Analytics) |
| Impostazioni | Telefono, cellulare/WhatsApp, email, sede, orari, ragione sociale, P. IVA, ID Google Analytics: aggiornati in tutte le pagine. Testi delle risposte pronte |
| Storico modifiche | Ogni salvataggio, con il pulsante per annullarlo |

Il pannello si può installare sul telefono come un'app: su iPhone da Safari → Condividi → «Aggiungi alla schermata Home»; su Android da Chrome → menu → «Installa app» (oppure dal pulsante «Installa sul telefono» nel menu Altro).

## Come funziona

- **Salvataggi.** Ogni salvataggio diventa un commit su GitHub. Netlify ripubblica il sito da solo in circa un minuto, e lo storico permette di tornare indietro.
- **Richieste.** Ogni modulo inviato viene salvato in Netlify Blobs dalla funzione `submission-created`, insieme a stato e note. Nessuna chiave Netlify necessaria.
- **Statistiche.** Si leggono dall'API Google Analytics Data con un account di servizio in sola lettura.
- **Testi modificabili.** Gli elementi hanno l'attributo `data-k` (blocchi ripetibili: `data-r`). I modelli dei prodotti stanno tra `<!--modelli:start-->` e `<!--modelli:end-->` e i dati sono in `content/prodotti.json`. I contatti sono in `content/impostazioni.json`.

## Messa in funzione (una volta sola)

1. **Collegare il sito a GitHub.** Netlify → progetto *lovewaterpiacenza* → *Project configuration* → *Build & deploy* → *Link repository*. Scegli `siakashakasamake/welovewatersrl`, ramo `main`. Le impostazioni di build sono già in `netlify.toml`.
2. **Accendere i moduli** (fatto il 16/12/2026). Netlify → *Forms* → *Enable form detection*, e poi aggiungi la notifica email. Ogni modulo inviato viene salvato da solo nel pannello dalla funzione `submission-created`: non serve nessuna chiave Netlify. Le richieste arrivate prima dell'attivazione restano visibili solo in Netlify → *Forms*.
3. **Variabili d'ambiente.** Bastano `ADMIN_PASSWORD` e `GITHUB_TOKEN`; le altre sono facoltative. Netlify → *Project configuration* → *Environment variables*:

| Variabile | Valore |
|---|---|
| `ADMIN_PASSWORD` | password del pannello (almeno 12 caratteri) |
| `SESSION_SECRET` | facoltativo: testo casuale lungo. Se manca, la firma delle sessioni deriva dalla password |
| `GITHUB_TOKEN` | token *fine-grained* GitHub, solo per questo repository, permesso *Contents: Read and write* |
| `GITHUB_REPO` | facoltativo, predefinito `siakashakasamake/welovewatersrl` (da impostare solo se il repository cambia nome) |
| `GITHUB_BRANCH` | facoltativo, predefinito `main` |
| `GA_PROPERTY_ID` | facoltativo: ID numerico della proprietà GA4 (Amministrazione → Dettagli proprietà) |
| `GA_CLIENT_EMAIL` | facoltativo: email dell'account di servizio Google Cloud |
| `GA_PRIVATE_KEY` | facoltativo: chiave privata dell'account di servizio (dal file JSON) |

Per le statistiche, crea l'account di servizio in Google Cloud. Poi abilita la *Google Analytics Data API*. Infine aggiungi l'email dell'account in Google Analytics → Gestione accessi alla proprietà, con ruolo *Visualizzatore*.

Per le **sezioni viste dentro le pagine** crea una volta la dimensione personalizzata. Vai in Google Analytics → Amministrazione → *Definizioni personalizzate* → *Crea dimensione personalizzata*. Nome `Sezione`, ambito *Evento*, parametro `section_name`. I dati compaiono dal giorno dopo.

4. **Ripubblicare il sito** (Deploys → Trigger deploy) dopo aver inserito le variabili.

## Limiti

- **Dimensione dei file.** Foto e PDF arrivano al massimo a 4 MB ciascuno. Le foto vengono ridimensionate da sole nel browser.
- **Testi dei pulsanti.** Si modificano solo i pulsanti con la freccia, e i link restano quelli esistenti.
- **Anteprima.** Aggiungendo `?demo` all'indirizzo, il pannello si apre con dati di esempio e non salva nulla.
