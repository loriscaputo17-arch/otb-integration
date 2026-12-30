// ============================================================
// Caricato dal sito con un solo tag:
//   <script src="...algho_integrazione_completa.js" defer></script>
// Tutto sta dentro una funzione: fuori restano SOLO le funzioni che i bottoni
// della chat chiamano per nome (window.marniVai, window.trasferisciAlCarrello,
// window.askGeoAndFindStore, window.chiediPosizione...), che sono gia'
// assegnate esplicitamente a window piu' sotto. Prima "var tag" e "var script"
// finivano nel namespace globale del sito: due nomi cosi' comuni, su una pagina
// che ne carica settantasei di script, prima o poi si scontrano.
// ============================================================
(function () {
// MCR-4851 (19/11/2026): se il tag finisce due volte nella pagina, la seconda
// copia non fa niente. Altrimenti due <algho-viewer>, due player e ogni
// ascoltatore registrato due volte.
if (window.__mrIntegrazioneAlgho) return;
window.__mrIntegrazioneAlgho = true;
// ============================================================
// INTEGRAZIONE ALGHO COMPLETA per il sito Marni
// - AJWT unsigned: solo "registrato" e genere, nessuna identita' (P254, 17/11)
// - Caricamento widget Algho
// - Snippet GPS per lo Store Locator
// ============================================================

// ---------- 0. REGISTRO DEGLI ERRORI (MCR-4860, P262) ----------
// Prima ogni fallimento finiva in un catch vuoto: il cliente vedeva una funzione
// che non faceva niente e chi sviluppa non aveva nessun segnale. Ora ogni errore
// si scrive in console con il nome del modulo ("[Marni chat][carrello] ...") e,
// se sul sito c'e' uno strumento di monitoring (Sentry, Datadog RUM, New Relic,
// Dynatrace), gli si manda. Lo stesso errore si scrive una volta sola (poi si
// conta): un timer che fallisce ogni mezzo secondo non riempie la console.
// Nei messaggi solo testo dell'errore, controller e codice HTTP: mai email,
// customerId, numeri d'ordine o testi del cliente.
// Diagnostica da console: window.__marniErrori()
var _mrErrori = null;
function segnala(modulo, e, dettaglio) {
  try {
    _mrErrori = _mrErrori || { visti: {}, elenco: [] };
    var msg = String((e && (e.message || e)) || 'errore').slice(0, 200);
    var testo = '[Marni chat][' + modulo + '] ' + msg + (dettaglio ? ' (' + dettaglio + ')' : '');
    var v = _mrErrori.visti[testo];
    if (v) { v.volte++; return; }
    if (_mrErrori.elenco.length >= 100) return;
    v = _mrErrori.visti[testo] = { modulo: modulo, errore: msg, dettaglio: dettaglio || '', volte: 1, prima: new Date().toISOString() };
    _mrErrori.elenco.push(v);
    if (typeof console !== 'undefined' && console.warn) console.warn(testo);
    var err = e instanceof Error ? e : new Error(msg);
    var dati = { fonte: 'marni-chat', modulo: modulo, dettaglio: dettaglio || '' };
    if (window.Sentry && typeof window.Sentry.captureException === 'function') window.Sentry.captureException(err, { tags: dati });
    else if (window.DD_RUM && typeof window.DD_RUM.addError === 'function') window.DD_RUM.addError(err, dati);
    else if (window.newrelic && typeof window.newrelic.noticeError === 'function') window.newrelic.noticeError(err, dati);
    else if (window.dtrum && typeof window.dtrum.reportError === 'function') window.dtrum.reportError(err);
  } catch (x) { /* il registro degli errori non deve mai rompere lo script */ }
}
window.__marniErrori = function () { return _mrErrori ? _mrErrori.elenco.slice() : []; };

// ---------- 1. Helper AJWT ----------
function b64url(obj) {
  var json = JSON.stringify(obj);
  var b64 = btoa(unescape(encodeURIComponent(json)));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function creaAJWTunsigned(utente) {
  var header = { alg: 'none', typ: 'JWT' };
  // P254 (17/11/2026, segnalazione di sicurezza OTB): questo token NON e' firmato,
  // quindi chiunque puo' scriverne uno uguale. Prima portava email, customerId,
  // il cookie cquid e un pezzo di dwsid (la sessione Salesforce), e il flusso
  // ordini lo usava come prova d'identita': chi conosceva email e customerId di
  // un cliente vedeva e annullava i suoi ordini. Ora porta solo cio' che non da'
  // accesso a niente: che il cliente e' registrato e il genere del profilo.
  // P255 (18/11/2026): lo script non legge piu' email e customerId: sa solo se
  // il cliente e' loggato. Gli ordini si verificano con numero + email lato server.
  // P260 (20/11/2026, MCR-4793, scelta del PM con il rischio noto): tornano email
  // e customerId, SOLO perche' il flusso ordini dica "non risultano ordini" a chi
  // non ne ha (lo conferma Salesforce, col customerId). Il token resta non
  // firmato: il flusso non ne ricava ne' elenco ne' ordini ne' annullo.
  var payload = {
    payload: {
      registrato: true,
      email: utente.email || '',
      customerId: utente.customerId || '',
      // P237 (16/10/2026): il genere del profilo, cosi' la ricerca non chiede
      // "È per donna, uomo o bambino?" a chi ha fatto l'accesso
      genere: genereProfilo(),
      emessoIl: Date.now()
    }
  };
  return b64url(header) + '.' + b64url(payload) + '.';
}
// P237: il genere del profilo. Il sito lo scrive in ogni pagina per Tealium
// (window.utag_data.customer_gender: "Male" / "Female"), solo da loggato.
function genereProfilo() {
  try {
    var u = window.utag_data || {};
    if (String(u.user_authenticated) !== 'true') return '';
    var g = String(u.customer_gender || '').trim().toLowerCase();
    if (/^(f|female|donna|woman|2)$/.test(g)) return 'donna';
    if (/^(m|male|uomo|man|1)$/.test(g)) return 'uomo';
  } catch (e) { /* utag_data assente o diverso: il genere resta vuoto e la ricerca chiede la linea */ }
  return '';
}
// legge un cookie per nome
function getCookie(nome) {
  var value = '; ' + document.cookie;
  var parts = value.split('; ' + nome + '=');
  if (parts.length === 2) return decodeURIComponent(parts.pop().split(';').shift());
  return '';
}
// verifica se l'utente e' REALMENTE loggato ORA (non un dato residuo).
// e sparisce al logout; 'user_info' invece resta (residuo) -> non affidabile da solo.
// ---------- RILEVAMENTO LOGIN ----------
// user_info pero' resta popolato anche dopo il logout (problema noto lato sito), quindi
// lo incrociamo con il cookie cquid, che Salesforce valorizza per i clienti autenticati.
function leggiCookie(nome) {
  try {
    var parti = document.cookie.split(';');
    for (var i = 0; i < parti.length; i++) {
      var p = parti[i].trim();
      if (p.indexOf(nome + '=') === 0) return decodeURIComponent(p.substring(nome.length + 1));
    }
  } catch (e) { /* cookie con codifica non valida: si tratta come assente */ }
  return '';
}

function datiUtente() {
  try {
    var raw = localStorage.getItem('user_info');
    if (!raw) return null;
    var u = JSON.parse(raw);
    if (!u || !u.customer_id) return null;
    return u;
  } catch (e) { return null; }
}

function isLoginAttivo() {
  var u = datiUtente();
  if (!u) return false;

  // user_info resta nel localStorage anche dopo il logout: da solo non prova
  // nulla. Serve un cookie di SESSIONE, che il sito cancella all'uscita.
  // Trattare da loggato chi non lo e' e' peggio del contrario: l'agente
  // parlerebbe di ordini e preferiti di una sessione che il sito non riconosce.

  // cquid: Salesforce lo valorizza per i clienti autenticati.
  // Attenzione: per i guest vale "||" (due barre), che NON e' una sessione.
  var cquid = leggiCookie('cquid');
  if (cquid && cquid.replace(/\|/g, '').trim().length > 1) return true;

  // NB: dwsid NON prova il login: Salesforce lo assegna a qualunque visita,
  // anche ospite. Usarlo faceva partire AJWT e proattivo "area riservata"
  // per tutti (MCR-4523 / MCR-4551). Conta solo cquid.
  // nessuna sessione autenticata: i dati in localStorage sono un residuo
  return false;
}

// recupera i dati dell'utente loggato dal sito Marni.
// P255 (18/11/2026, segnalazione di sicurezza OTB): solo loggato si/no e genere.
// P260 (20/11/2026, MCR-4793): per il loggato anche email e customerId di
// user_info, solo per il token di Algho (vedi creaAJWTunsigned).
function getUtenteLoggato() {
  if (!isLoginAttivo()) return { registrato: false, genere: '', email: '', customerId: '' };
  var u = datiUtente() || {};
  var email = String(u.customer_email || '').trim();
  if (email.indexOf('@') < 0) email = '';
  return { registrato: true, genere: genereProfilo(), email: email, customerId: String(u.customer_id || '') };
}
// imposta l'AJWT su Algho (se l'utente e' loggato)
var _ultimaIdentita = '';

function impostaIdentitaAlgho() {
  var u = getUtenteLoggato();
  if (!u.registrato) {
    // Guest: niente AJWT. Ma se prima era loggato ed e' uscito, bisogna
    // dirlo, altrimenti Algho continua a mandare l'identita' di prima.
    if (_ultimaIdentita && window.algho && window.algho.setAJWT) {
      window.algho.setAJWT('');
      _ultimaIdentita = '';
    }
    return false;
  }
  var firma = 'registrato|' + (u.genere || '') + '|' + u.customerId + '|' + u.email;
  // P245 (04/11/2026): si rimanda solo se l'identita' e' cambiata, come dice il
  // controllo ogni 5 s qui sotto. Prima il token partiva a ogni giro.
  if (firma === _ultimaIdentita) return true;
  var token = creaAJWTunsigned(u);
  if (window.algho && window.algho.setAJWT) {
    window.algho.setAJWT(token);
    _ultimaIdentita = firma;
    return true;
  }
  return false;
}

// ---------- 2. Snippet GPS per lo Store Locator ----------
// Funzione globale chiamata dal bottone "Usa la mia posizione" nelle card store.
// Chiede la geolocalizzazione al browser; se concessa imposta GPS:lat,lon nel
// context e invia un messaggio che attiva lo store locator; se negata ripiega
// sulla richiesta della citta'.
// P267 (MCR, 24/11/2026): i messaggi della chip erano fissi in italiano. Su /en-gb/ il cliente vedeva comparire
// "Cerca una boutique Marni" come sua domanda (conversazione 4177334): ora sono nella lingua della pagina.
// Se la posizione non arriva (permesso negato, timeout) non si rimanda piu' la domanda: il flusso rispondeva
// di nuovo con la stessa chip e il cliente girava in tondo. Si dice in chat cosa fare.
var TESTI_POSIZIONE = {
  it: { vicina: 'Cerca la boutique Marni più vicina a me', negata: 'Non riesco a rilevare la tua posizione: controlla che il browser possa usarla, oppure scrivimi il nome di una città.' },
  en: { vicina: 'Find the Marni boutique nearest to me', negata: 'I can’t detect your location: check that your browser is allowed to share it, or tell me the name of a city.' },
  fr: { vicina: 'Trouve la boutique Marni la plus proche de moi', negata: 'Je ne parviens pas à détecter votre position : vérifiez que votre navigateur peut la partager, ou indiquez-moi le nom d’une ville.' },
  de: { vicina: 'Finde die Marni-Boutique in meiner Nähe', negata: 'Ich kann Ihren Standort nicht ermitteln: Prüfen Sie, ob Ihr Browser ihn teilen darf, oder nennen Sie mir eine Stadt.' },
  es: { vicina: 'Busca la boutique Marni más cercana a mí', negata: 'No consigo detectar tu ubicación: comprueba que tu navegador pueda compartirla o dime el nombre de una ciudad.' },
  ja: { vicina: '近くのMarniブティックを探してください', negata: '現在地を取得できませんでした。ブラウザで位置情報の利用が許可されているかご確認いただくか、都市名を教えてください。' },
  ko: { vicina: '가까운 Marni 부티크를 찾아 주세요', negata: '현재 위치를 확인할 수 없습니다. 브라우저에서 위치 공유가 허용되어 있는지 확인하시거나 도시 이름을 알려 주세요.' }
};
window.askGeoAndFindStore = function () {
  var T = TESTI_POSIZIONE[linguaPagina()] || TESTI_POSIZIONE.en;
  function send(msg) {
    try { if (window.algho && window.algho.sendUserMessage) { window.algho.sendUserMessage(msg); } } catch (e) { segnala('algho', e, 'sendUserMessage'); }
  }
  function setCtx(v) {
    try { if (window.algho && window.algho.setContext) { window.algho.setContext(v); } } catch (e) { segnala('algho', e, 'setContext'); }
  }
  // avviso al cliente dentro la chat: mai un alert() del browser. Senza sendBotMessage si chiede la boutique
  // come prima: il flusso propone le citta'
  function avvisa() {
    try {
      if (window.algho && window.algho.sendBotMessage) { window.algho.sendBotMessage('<p>' + T.negata + '</p>'); return; }
    } catch (e) { segnala('algho', e, 'sendBotMessage'); }
    send(T.vicina);
  }
  // se abbiamo gia' il consenso, la posizione e' gia' nel widget: chiediamo e basta
  if (window.chiediPosizione) {
    window.chiediPosizione(function (ok) { if (ok) send(T.vicina); else avvisa(); });
    return;
  }
  // se la geolocalizzazione non e' supportata, avviso senza generare loop di messaggi
  if (!navigator.geolocation) {
    avvisa();
    return;
  }
  navigator.geolocation.getCurrentPosition(
    function (pos) {
      // SUCCESSO: metto le coordinate nel context e attivo lo store locator
      var lat = pos.coords.latitude.toFixed(6);
      var lon = pos.coords.longitude.toFixed(6);
      setCtx('GPS:' + lat + ',' + lon);
      send(T.vicina);
    },
    function () {
      // ERRORE/NEGATO: avviso in chat, NON rilancio la richiesta citta' (evito loop)
      avvisa();
    },
    { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
  );
};

// ---------- 3. Caricamento widget Algho ----------
// Lingua del widget = lingua della pagina (it-it, en-gb, fr-fr...). Senza questo
// attributo Algho riceve sempre userLang=it e risponde in italiano anche a chi
// scrive in inglese (SDA e flussi n8n leggono userLang). Lingue fuori lista -> en.
function linguaPagina() {
  var l = (document.documentElement.lang || '').toLowerCase().slice(0, 2);
  if (!l) { var m = window.location.pathname.match(/^\/([a-z]{2})-[a-z]{2}\//i); l = m ? m[1].toLowerCase() : 'it'; }
  // P197 (MCR-4644): il sito Marni ha 7 lingue (de, en, es, fr, it, ja, ko):
  // prima ja e ko ricadevano su 'en' e il cliente giapponese vedeva l'inglese.
  return /^(it|en|fr|de|es|ja|ko)$/.test(l) ? l : 'en';
}

// ---------- CONTROLLER SFCC: SITO E LOCALE DELLA PAGINA (MCR-4858, 19/11/2026) ----------
// Un solo punto da cui passano tutte le chiamate ai controller del sito
// (/on/demandware.store/Sites-<sito>-Site/<locale>/<Controller>): carrello,
// mini-carrello, contatore, preferiti. Prima ogni sezione aveva la sua copia
// di endpoint(), con base fissa Sites-MarniEU-Site/it_IT, presa dal primo link
// della pagina che conteneva /on/demandware.store/: se la lettura falliva, o il
// link era di un altro sito, le azioni di un cliente US o GB finivano sul sito
// EU italiano senza che nessuno se ne accorgesse.
// Ora, in ordine:
//  1. il contesto che SFCC scrive nella pagina (window.CQuotient.siteId e .locale);
//  2. il mercato dal segmento della URL (/en-us/ -> MarniUS, en_US), con la
//     stessa tabella dei flussi n8n (src/comune/mercati.js);
//  3. altrimenti nessun default: le funzioni di carrello e preferiti della chat
//     si spengono e in console resta un errore chiaro.
var ControllerSFCC = (function () {
  var SITI = {
    'it-it': 'MarniEU', 'fr-fr': 'MarniEU', 'de-de': 'MarniEU', 'es-es': 'MarniEU',
    'en-gb': 'MarniGB', 'en-us': 'MarniUS', 'en-ca': 'MarniCA', 'fr-ca': 'MarniCA',
    'ja-jp': 'MarniJP', 'ko-kr': 'MarniKR', 'en-hk': 'MarniHK', 'zh-hk': 'MarniHK',
    'en-ae': 'MarniMENA', 'ar-ae': 'MarniMENA'
  };
  var base = null, fonte = null, avvisato = false;
  function valido(sito, locale) {
    return /^Marni[A-Za-z]+$/.test(sito || '') && /^[a-z]{2}_[A-Z]{2}$/.test(locale || '');
  }
  function calcola() {
    // 1. contesto SFCC della pagina
    try {
      var cq = window.CQuotient;
      if (cq && valido(cq.siteId, cq.locale)) return { sito: cq.siteId, locale: cq.locale, fonte: 'CQuotient' };
    } catch (e) { /* window.CQuotient non leggibile: sito e locale si ricavano dalla URL, qui sotto */ }
    // 2. mercato dalla URL
    var m = String(location.pathname || '').match(/^\/([a-z]{2})-([a-z]{2})(\/|$)/i);
    if (m) {
      var seg = (m[1] + '-' + m[2]).toLowerCase();
      var loc = m[1].toLowerCase() + '_' + m[2].toUpperCase();
      if (SITI[seg]) return { sito: SITI[seg], locale: loc, fonte: 'url' };
    }
    return null;
  }
  function radice() {
    if (base) return base;
    var c = calcola();
    if (c) {
      base = '/on/demandware.store/Sites-' + c.sito + '-Site/' + c.locale + '/';
      fonte = c.fonte;
      return base;
    }
    if (!avvisato) {
      avvisato = true;
      try { console.error('[Marni chat] MCR-4858: sito e locale SFCC non trovati (niente window.CQuotient, mercato "' +
        location.pathname + '" non riconosciuto). Carrello, mini-carrello e preferiti dalla chat disattivati: nessuna chiamata parte verso un sito di ripiego.'); } catch (e) { /* console non disponibile: niente da fare */ }
    }
    return null;
  }
  return {
    // URL del controller, oppure null se il contesto manca
    url: function (nome) { var b = radice(); return b ? b + nome : null; },
    // fetch verso un controller: se il contesto manca la promessa viene rifiutata, senza chiamate
    fetch: function (nome, opzioni) {
      var u = this.url(nome);
      return u ? fetch(u, opzioni) : Promise.reject(new Error('MCR-4858: contesto SFCC assente'));
    },
    // per la diagnostica in console: window.__controllerSFCC()
    stato: function () { var b = radice(); return { base: b, fonte: fonte }; }
  };
})();
window.__controllerSFCC = function () { return ControllerSFCC.stato(); };

// ---------- WIDGET PRONTO: UN SOLO OSSERVATORE PER TUTTO LO SCRIPT (MCR-4859 passo 2, P263) ----------
// Prima ogni modulo aspettava il widget con un suo setInterval (26 in tutto), e otto continuavano a interrogare lo
// shadow DOM per 2-10 minuti anche dopo averlo trovato: misurato in locale col player vero, 607 giri in un minuto a
// chat chiusa e ferma. Ora:
//   Widget.quando(fn)        fn(radice) una volta, appena c'e' lo shadow DOM di <algho-viewer>
//   Widget.aOgniCambio(fn)   fn(radice) subito e poi a ogni cambiamento dentro il widget (nodi, classi, stile),
//                            raccolti in un giro solo ogni 50 ms. Le funzioni devono poter girare piu' volte
//   Widget.quandoAlgho(test, fn)  fn() appena test() e' vero (window.algho e i suoi metodi arrivano col player)
// Un solo timer, che si ferma quando widget e player ci sono (al massimo 2 minuti), e un solo MutationObserver sullo
// shadow DOM: a chat chiusa e ferma nel widget non cambia niente, quindi niente lavoro. Mentre girano le nostre
// funzioni l'osservatore e' staccato: le modifiche fatte da noi non lo fanno ripartire. Il bottone della chat che
// pulsa (life signal) cambia classe da solo: quei cambi si ignorano.
var Widget = (function () {
  var radice = null, mo = null, inCoda = false, giri = 0, timer = null;
  var subito = [], sempre = [], algho = [];
  var OPZ = { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] };
  function chiama(fn, x) { try { fn(x); } catch (e) { segnala('widget', e, fn.name || 'funzione'); } }
  function giro() {
    inCoda = false;
    if (!radice) return;
    if (mo) mo.disconnect();
    sempre.forEach(function (fn) { chiama(fn, radice); });
    if (mo) mo.observe(radice, OPZ);
  }
  function pianifica() { if (!inCoda) { inCoda = true; setTimeout(giro, 50); } }
  function soloBottone(lista) {
    for (var i = 0; i < lista.length; i++) {
      var m = lista[i];
      if (m.type !== 'attributes' || !(m.target.classList && m.target.classList.contains('chat-widget'))) return false;
    }
    return true;
  }
  function controlla() {
    giri++;
    if (!radice) {
      var h = document.querySelector('algho-viewer');
      if (h && h.shadowRoot) {
        radice = h.shadowRoot;
        var q = subito; subito = [];
        q.forEach(function (fn) { chiama(fn, radice); });
        try {
          mo = new MutationObserver(function (lista) { if (!soloBottone(lista)) pianifica(); });
          mo.observe(radice, OPZ);
        } catch (e) { segnala('widget', e, 'osservatore'); }
        pianifica();
      }
    }
    algho = algho.filter(function (x) {
      var ok = false;
      try { ok = !!x.test(); } catch (e) { segnala('widget', e, 'attesa player'); }
      if (ok) chiama(x.fn);
      return !ok;
    });
    if ((radice && !algho.length) || giri > 240) { clearInterval(timer); timer = null; algho = []; subito = []; }
  }
  function parti() { if (!timer && giri <= 240) timer = setInterval(controlla, 500); }
  parti();
  return {
    quando: function (fn) { if (radice) chiama(fn, radice); else { subito.push(fn); parti(); } },
    aOgniCambio: function (fn) { sempre.push(fn); if (radice) pianifica(); },
    quandoAlgho: function (test, fn) { var ok = false; try { ok = !!test(); } catch (e) { /* il player non ancora pronto: si riprova al prossimo giro */ } if (ok) chiama(fn); else { algho.push({ test: test, fn: fn }); parti(); } },
    radice: function () { return radice; },
    // per la diagnostica in console: window.__marniWidget()
    stato: function () { return { pronto: !!radice, osservatore: !!mo, timer: !!timer, giri: giri, inAttesa: algho.map(function (x) { return String(x.test).replace(/\s+/g, ' ').slice(0, 80); }), funzioni: sempre.length }; }
  };
})();
window.__marniWidget = function () { return Widget.stato(); };

// ---------- MEMORIA DELLE SCELTE IN CHAT (05/11/2026) ----------
// La taglia scelta nel pannello (e il bottone "Aggiungi al carrello") mettono il capo nel carrello del sito senza
// passare dalla chat: la chat non lo sa. Sulla pagina carrello ogni aggiunta ricarica la pagina, e la chat ridisegna
// la cronologia da zero: il pannello delle taglie si riapriva sul messaggio gia' usato, e il cliente aggiungeva lo
// stesso capo a ogni giro ("tutto il look" nel carrello, conversazione 4104817). Qui si ricorda, per questa scheda
// del browser, quali pannelli si sono gia' aperti e cosa si e' gia' aggiunto. La chiave di un blocco e' il suo
// contenuto (EAN e messaggi) piu' quanti blocchi uguali lo precedono nella chat: resta la stessa quando la
// cronologia si ridisegna. Vale per l'utente di Algho di adesso (Ricomincia lo cambia) e scade dopo tre ore ferma.
var MemoriaChat = (function () {
  var CHIAVE = 'marni_chat_memoria', DURATA = 3 * 60 * 60 * 1000;
  function utente() { return leggiCookie('_algho_user_id') || '-'; }
  function nuova() { return { u: utente(), t: Date.now(), visti: {}, fatti: {} }; }
  function leggi() {
    try {
      var m = JSON.parse(sessionStorage.getItem(CHIAVE) || 'null');
      return m && m.u === utente() && Date.now() - (m.t || 0) < DURATA ? m : nuova();
    } catch (e) { return nuova(); }
  }
  function scrivi(m) { try { m.t = Date.now(); sessionStorage.setItem(CHIAVE, JSON.stringify(m)); } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ } }
  function impronta(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function firma(x) {
    var dati = Array.prototype.map.call(x.querySelectorAll('[data-m], [data-ids]'), function (y) { return (y.getAttribute('data-ids') || '') + '|' + (y.getAttribute('data-m') || ''); });
    return impronta(dati.join(';') + '#' + (x.getAttribute('data-ids') || ''));
  }
  // selettore: i blocchi dello stesso tipo nella chat (senza le copie dentro il pannello)
  function chiave(radice, el, selettore) {
    var mia = firma(el), n = 0, tutti = radice.querySelectorAll(selettore);
    for (var i = 0; i < tutti.length && tutti[i] !== el; i++) if (firma(tutti[i]) === mia) n++;
    return mia + '.' + n;
  }
  // l'esito di un'aggiunta, come lo scrive il pannello: la frase e "Vai al carrello", prima di un elemento
  function mostra(prima, dati) {
    if (!prima || !prima.parentNode || !dati) return;
    var p = document.createElement('p');
    p.className = 'mr-intro mr-esito-taglia';
    p.textContent = dati.testo || '';
    prima.parentNode.insertBefore(p, prima);
    if (!dati.href) return;
    var a = document.createElement('a');
    a.className = 'mr-card-azione'; a.href = dati.href;
    a.innerHTML = '<span class="mr-card-azione-testo"></span><span class="mr-card-azione-freccia">↗</span>';
    a.firstChild.textContent = dati.vai || '';
    prima.parentNode.insertBefore(a, p.nextSibling);
  }
  return {
    chiave: chiave, mostra: mostra,
    visto: function (k) { return !!leggi().visti[k]; },
    vedi: function (k) { var m = leggi(); m.visti[k] = 1; scrivi(m); },
    fatto: function (k) { return leggi().fatti[k] || null; },
    fai: function (k, dati) { var m = leggi(); m.fatti[k] = dati; m.visti[k] = 1; scrivi(m); },
    scorda: function () { try { sessionStorage.removeItem(CHIAVE); } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ } }
  };
})();

// ---------- PLAYER ALGHO (P261, 20/11/2026) ----------
// Su indicazione di Algho si carica il caricatore senza versione
// (/algho-viewer.min.js): e' lui a iniettare /js/<versione corrente>/algho-viewer.min.js,
// cosi' arrivano le correzioni di Algho (accessibilita' compresa) senza toccare
// questo file. Prima (P256, MCR-4851) la versione era fissata a 2.1.605 e le
// modifiche di Algho non si vedevano.
var ALGHO_PLAYER = 'https://virtualassistant.alghoncloud.com/algho-viewer.min.js';

// ---------- AMBIENTE ----------
// Lo stesso file sta su staging e su produzione: lo decide il dominio, non chi
// lo incolla. Senza questo, chi mette il tag su www.marni.com si porta dietro
// il bot di prova - e il cliente parla con l'assistente sbagliato.
var AMBIENTE = (function () {
  var h = String(location.hostname || '').toLowerCase();
  var diProva = /(^|\.)staging\./.test(h) || /(^|\.)test\./.test(h) ||
                h === 'localhost' || h === '127.0.0.1' || /\.localhost$|\.test$/.test(h);
  return diProva
    ? { nome: 'staging',
        // P243 (2026-10-29): bot nuovo su staging, come richiesto.
        // Il precedente era d365d904d2357c42159c4ef242a86980 (prima ancora c1cf74305c4c42d8eaf9f2ec1d72375d).
        // P275 (2026-12-07): su staging il bot dell'agente OTB (Form verso /otb/v3/agente, il mercato lo ricava dall'indirizzo
        // della pagina). Il precedente era 78badb13afd5cd8c0430a07d90637545 (bot ITA con i flussi n8n)
        bot: '403f722c2ca2cdd66b02fb606764c848',
        // P251 (2026-11-12): l'autostart del bot di staging, la domanda 1430874 (attributo question-id del player,
        // come il parametro autostartQuestionId). Solo staging: in produzione nessun autostart
        // P278 (09/12/2026): autostart = intent 1439995 «Autostart privacy» del bot 403f722c (form dei consensi), indicato da
        // Loris e provato sull'API Algho (200, «Marni ti da il benvenuto... autorizzazioni»). Il 1441521 (P276) non era di
        // questo bot: 400 e widget fermo sui tre pallini
        autostart: '1439995',
        // P237b (2026-10-09): il bot d365d904 vive sul player di PRODUZIONE.
        // Verificato aprendo la stessa pagina sui due player: su staging-fe
        // esce una pagina vuota, su virtualassistant la chat si apre (il bot
        // si chiama "Marni_1"). Tenendo qui staging-fe, su staging.marni.com
        // il widget non comparirebbe affatto: il player e il bot devono
        // stare nello stesso ambiente.
        player: ALGHO_PLAYER }
    : { nome: 'produzione',
        bot: '4b3aed95d31a91a91e0b4d53e80abb93',
        player: ALGHO_PLAYER };
})();

// P273/P274 (27/11/2026): i bot UK (917c7ad50e55d91a816d8345084fc927, autostart 1432974) e USA (9621f873e554947913a54a0c3791e1a2,
// autostart 1432986) sono sospesi da P275: l'agente OTB serve tutti i mercati con lo stesso bot.

var tag = document.createElement("algho-viewer");
tag.setAttribute("bot-id", AMBIENTE.bot);
if (AMBIENTE.autostart) tag.setAttribute("question-id", AMBIENTE.autostart);
tag.setAttribute("language", linguaPagina());
tag.setAttribute("widget", "true");
tag.setAttribute("audio", "false");
// MCR-4928 (16/12, Francesco Sampoli/Algho): i suoni del player (anche quello di «Ricomincia») si spengono con sound="false"
tag.setAttribute("sound", "false");
tag.setAttribute("voice", "false");
tag.setAttribute("open", "false");
// P269 (24/11/2026): i tooltip del player spenti, al loro posto quelli del browser (indicazione di Algho: attributo
// native-tooltip). Finche' Algho non pubblica il player che lo legge, l'attributo non ha effetto
tag.setAttribute("native-tooltip", "true");
// P231 (2026-10-08, AS-27324): il campo di scrittura in modalita' textarea.
// Francesco: il frontend prevede input-type=1 per usare una <textarea> al posto
// dell'<input>, ed e' quella che si puo' personalizzare come chiede il Figma -
// cresce fino a quattro righe, barra di scorrimento sottile, freccia d'invio
// grigia da vuoto e nera quando c'e' testo. Le regole stanno gia' nel tema che
// serve Algho (la sua sezione in fondo a /theme/marni.css, vedi P228): senza
// questo attributo il player resta sull'input e quelle regole non si applicano.
tag.setAttribute("input-type", "1");
tag.setAttribute("theme-style", "light");
// P228 (2026-10-08): da dove arriva il foglio di stile del widget.
// Algho: scrivendo "{base-url}/theme/marni.css" il player risolve da se'
// l'indirizzo sul proprio host - staging-fe.alghoncloud.com in prova,
// virtualassistant.alghoncloud.com in produzione - quindi il tema segue
// l'ambiente senza che lo decidiamo noi. Verificato: il file c'e' su
// entrambi, 200 text/css, ed e' il nostro foglio rifinito da loro (41
// blocchi in piu' sul campo di scrittura, pulsante invia, header, lingue,
// scrollbar).
// P270 (MCR-4848, 24/11/2026): il tema e' solo quello che serve Algho insieme al player, per ambiente. Tolti il
// paracadute su GitHub Pages (otb-agent-marni.css dell'account personale) e il parametro ?mr-css=github che lo
// caricava: chiunque poteva aggiungerlo all'indirizzo, e lo script non deve dipendere da un account fuori da OTB.
tag.setAttribute("theme-css", "{base-url}/theme/marni.css");
tag.setAttribute("widget-border-color", "#000000");
tag.setAttribute("z-index", "9999");
// P238 (2026-10-20): widget spostabile dal cliente (prop del player Algho).
tag.setAttribute("widget-move", "true");
// P227 (2026-10-08): quante azioni suggerite mostrare prima di nascondere il
// resto dietro "Mostra altro". Il player di default ne mostra poche e il
// cliente deve fare un clic in piu' per vedere scelte che gli servono subito -
// i filtri di colore di una ricerca, per esempio.
// Sei: misurato sui flussi, il massimo che produciamo oggi e' cinque (ricerca:
// quattro colori piu' "Completa il look"), quindi con sei non si nasconde mai
// niente e resta un margine. Da rivedere se le azioni suggerite crescono.
tag.setAttribute("limit-suggestion", "6");
// Schermata iniziale: testi e privacy vengono dal widget (prop native del viewer:
// start-message, privacy-message, privacy-url, invert-privacy), non dal CSS.
// MCR-4877 (14/12, copy di Martina): titolo «Benvenuto nel mondo Marni.», descrizione «Sono Marni Agent, ...».
// start-message e' solo testo: la prima riga e' il titolo (::first-line nel CSS),
// dopo l'a-capo il sottotitolo. privacy-message accetta HTML.
// hide-menu toglie il menu a sinistra del campo di scrittura.
(function () {
  var lingua = linguaPagina();
  var m = window.location.pathname.match(/^\/([a-z]{2}-[a-z]{2})\//i);
  var locale = m ? m[1].toLowerCase() : (lingua === 'it' ? 'it-it' : 'en-gb');
  var urlPrivacy = '/' + locale + '/help?content=privacy-policy';
  var TESTI = {
    it: { inizio: 'Benvenuto nel mondo Marni.\nSono Marni Agent, il tuo assistente personale. Sono a tua disposizione per accompagnarti nella gestione di ordini e resi, nella scoperta delle collezioni e nella ricerca di consigli di stile su misura.',
          privacy: 'Continuando accetti la <a href="' + urlPrivacy + '" target="_self">Privacy Policy</a> di Marni.',
          scrivi: 'Come posso aiutarti oggi?' },
    en: { inizio: 'Welcome to the world of Marni.\nI\u2019m Marni Agent, your personal assistant. I\u2019m here to help you with orders and returns, discover the collections and find styling advice tailored to you.',
          privacy: 'By continuing you accept Marni\'s <a href="' + urlPrivacy + '" target="_self">Privacy Policy</a>.',
          scrivi: 'How can I help you today?' },
    fr: { inizio: 'Bienvenue dans l\u2019univers Marni.\nJe suis Marni Agent, votre assistant personnel. Je suis \u00e0 votre disposition pour vous accompagner dans la gestion de vos commandes et retours, la d\u00e9couverte des collections et la recherche de conseils de style sur mesure.',
          privacy: 'En continuant, vous acceptez la <a href="' + urlPrivacy + '" target="_self">Politique de confidentialit\u00e9</a> de Marni.',
          scrivi: 'Comment puis-je vous aider aujourd\u2019hui\u00a0?' },
    de: { inizio: 'Willkommen in der Welt von Marni.\nIch bin Marni Agent, Ihr pers\u00f6nlicher Assistent. Ich begleite Sie gerne bei Bestellungen und Retouren, beim Entdecken der Kollektionen und mit individueller Stilberatung.',
          privacy: 'Mit dem Fortfahren akzeptieren Sie die <a href="' + urlPrivacy + '" target="_self">Datenschutzerkl\u00e4rung</a> von Marni.',
          scrivi: 'Wie kann ich Ihnen heute helfen?' },
    es: { inizio: 'Bienvenido al mundo Marni.\nSoy Marni Agent, tu asistente personal. Estoy a tu disposici\u00f3n para acompa\u00f1arte en la gesti\u00f3n de pedidos y devoluciones, en el descubrimiento de las colecciones y en la b\u00fasqueda de consejos de estilo a medida.',
          privacy: 'Al continuar aceptas la <a href="' + urlPrivacy + '" target="_self">Pol\u00edtica de privacidad</a> de Marni.',
          scrivi: '\u00bfC\u00f3mo puedo ayudarte hoy?' },
    ja: { inizio: 'Marni\u306e\u4e16\u754c\u3078\u3088\u3046\u3053\u305d\u3002\n\u30d1\u30fc\u30bd\u30ca\u30eb\u30a2\u30b7\u30b9\u30bf\u30f3\u30c8\u306eMarni Agent\u3067\u3059\u3002\u3054\u6ce8\u6587\u3084\u8fd4\u54c1\u306e\u624b\u7d9a\u304d\u3001\u30b3\u30ec\u30af\u30b7\u30e7\u30f3\u306e\u3054\u7d39\u4ecb\u3001\u304a\u5ba2\u69d8\u306b\u5408\u308f\u305b\u305f\u30b9\u30bf\u30a4\u30ea\u30f3\u30b0\u306e\u3054\u63d0\u6848\u3092\u304a\u624b\u4f1d\u3044\u3044\u305f\u3057\u307e\u3059\u3002',
          privacy: '\u7d9a\u884c\u3059\u308b\u3068\u3001Marni \u306e<a href="' + urlPrivacy + '" target="_self">\u30d7\u30e9\u30a4\u30d0\u30b7\u30fc\u30dd\u30ea\u30b7\u30fc</a>\u306b\u540c\u610f\u3057\u305f\u3082\u306e\u3068\u307f\u306a\u3055\u308c\u307e\u3059\u3002',
          scrivi: '\u672c\u65e5\u306f\u3069\u306e\u3088\u3046\u306a\u3054\u7528\u4ef6\u3067\u3057\u3087\u3046\u304b\uff1f' },
    ko: { inizio: 'Marni\uc758 \uc138\uacc4\uc5d0 \uc624\uc2e0 \uac83\uc744 \ud658\uc601\ud569\ub2c8\ub2e4.\n\uc800\ub294 \uace0\uac1d\ub2d8\uc758 \uac1c\uc778 \uc5b4\uc2dc\uc2a4\ud134\ud2b8 Marni Agent\uc785\ub2c8\ub2e4. \uc8fc\ubb38 \ubc0f \ubc18\ud488 \uad00\ub9ac, \ucef4\ub809\uc158 \ud0d0\uc0c9, \ub9de\ucda4 \uc2a4\ud0c0\uc77c \uc870\uc5b8\uc744 \ub3c4\uc640\ub4dc\ub9bd\ub2c8\ub2e4.',
          privacy: '\uacc4\uc18d\ud558\uba74 Marni\uc758 <a href="' + urlPrivacy + '" target="_self">\uac1c\uc778\uc815\ubcf4 \ucc98\ub9ac\ubc29\uce68</a>\uc5d0 \ub3d9\uc758\ud558\ub294 \uac83\uc73c\ub85c \uac04\uc8fc\ub429\ub2c8\ub2e4.',
          scrivi: '\uc624\ub298 \ubb34\uc5c7\uc744 \ub3c4\uc640\ub4dc\ub9b4\uae4c\uc694?' }
  };
  var t = TESTI[lingua] || TESTI.en;
  tag.setAttribute("start-message", t.inizio);
  tag.setAttribute("privacy-message", t.privacy);
  tag.setAttribute("privacy-url", urlPrivacy);
  tag.setAttribute("invert-privacy", "true");
  tag.setAttribute("hide-menu", "true");
  // P231b (2026-10-08, AS-27324): il testo del campo di scrittura. Francesco
  // indica input-placeholder; la frase e' la sua, tradotta nelle lingue del
  // sito come gli altri testi - lasciata in italiano, un cliente giapponese
  // leggerebbe "Come posso aiutarti oggi?" sotto la sua conversazione.
  tag.setAttribute("input-placeholder", t.scrivi);
  // MCR-4846 (22/11): un nome solo, "Assistente AI Marni" / "Marni AI Assistant", nell'intestazione e nel
  // benvenuto qui sopra (prima "Assistente AI" e "Marni Agent").
  // P197 (MCR-4644): "Assistente AI" e "Inizia la conversazione" erano scritti
  // a mano nel CSS, quindi restavano in italiano in tutte le lingue. Ora il
  // testo viaggia in due variabili CSS e il foglio le usa con content: var().
  var ETICHETTE = {
    it: ['Assistente AI Marni', 'Inizia la conversazione'],
    en: ['Marni AI Assistant', 'Start the conversation'],
    fr: ['Assistant IA Marni', 'D\u00e9marrer la conversation'],
    de: ['Marni KI-Assistent', 'Gespr\u00e4ch starten'],
    es: ['Asistente IA de Marni', 'Iniciar la conversaci\u00f3n'],
    ja: ['Marni AI\u30a2\u30b7\u30b9\u30bf\u30f3\u30c8', '\u4f1a\u8a71\u3092\u59cb\u3081\u308b'],
    ko: ['Marni AI \uc5b4\uc2dc\uc2a4\ud134\ud2b8', '\ub300\ud654 \uc2dc\uc791\ud558\uae30']
  };
  var __et = ETICHETTE[lingua] || ETICHETTE.en;
  tag.style.setProperty('--mr-titolo', JSON.stringify(__et[0]));
  tag.style.setProperty('--mr-inizia', JSON.stringify(__et[1]));
})();
document.body.appendChild(tag);

// P261: il nostro tag NON ha id "algho-viewer-js": e' l'id che il caricatore di
// Algho cerca prima di iniettare il player vero, e lo da' proprio al player. Se
// lo avesse il nostro tag, il caricatore troverebbe se stesso e non caricherebbe
// niente. Il player non si carica due volte: niente se c'e' gia' il player
// (algho-viewer-js) o il nostro caricatore (algho-viewer-caricatore).
if (!document.getElementById("algho-viewer-js") && !document.getElementById("algho-viewer-caricatore")) {
var script = document.createElement("script");
script.setAttribute("id", "algho-viewer-caricatore");
script.setAttribute("type", "text/javascript");
script.setAttribute("defer", "defer");
script.setAttribute("charset", "UTF-8");
script.setAttribute("src", AMBIENTE.player); // il player sta dove sta il bot
document.body.appendChild(script);
}

// ---------- IL "+" SULLE SCHEDE PRODOTTO (P223d, 07/10/2026) ----------
// Il player, in modalita' widget, rifiuta l'HTML che contiene un <button>:
// degrada tutta la risposta a testo semplice, senza foto e senza schede.
// Misurato: tre schede con un <button> dentro pesano meno di tre schede senza,
// e spariscono lo stesso. Quindi il "+" arriva come <span> con i dati addosso
// e il clic glielo attacchiamo qui.
(function PiuSulleCard() {
  function agisci(el) {
    var id = el.getAttribute('data-p') || '';
    var msg = el.getAttribute('data-m') || '';
    var a = window.algho;
    if (!a) return;
    try { if (id && a.setContext) a.setContext(id); } catch (e) { segnala('algho', e, 'setContext'); }
    try { if (a.sendUserMessage) a.sendUserMessage(msg); } catch (e) { segnala('algho', e, 'sendUserMessage'); }
  }
  // P231 (14/10/2026): il flusso carrello risponde con un bottone che porta
  // l'EAN della variante (data-ids). Il carrello vero e' quello del sito, e ci
  // si scrive da qui con la sessione del cliente: il flusso trova la variante,
  // il browser la aggiunge. Nell'answerText non c'e' JavaScript, solo la classe.
  function aggiungiAlCarrello(radice, el) {
    var ids = String(el.getAttribute('data-ids') || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    if (!ids.length) return;
    var loc = (location.pathname.match(/^\/([a-z]{2}-[a-z]{2})\//i) || [null, 'it-it'])[1];
    if (!window.trasferisciAlCarrello) { location.href = '/' + loc + '/cart'; return; }
    // 05/11: si ricorda l'aggiunta prima di andare al carrello. Tornando, al posto del bottone c'e' "Aggiunto al
    // carrello" (prima il bottone restava, e un secondo tocco aggiungeva lo stesso capo un'altra volta)
    var L = TT[linguaPagina()] || TT.en;
    var k = el.getAttribute('data-mr-k') || MemoriaChat.chiave(radice, el, '.mr-aggiungi');
    var carta = el.parentNode && el.parentNode.querySelector ? el.parentNode.querySelector('.mr-card-nome') : null;
    var nome = el.getAttribute('data-nome') || (carta ? carta.textContent : '');
    // MCR-4860: se il sito non ha aggiunto niente si resta qui e si dice in chat, sotto il bottone (prima si andava
    // al carrello comunque, e il cliente lo trovava senza il capo)
    var avviso = function () {
      var p = el.parentNode && el.parentNode.querySelector ? el.parentNode.querySelector('.mr-esito-aggiungi') : null;
      if (!p) { p = document.createElement('p'); p.className = 'mr-intro mr-esito-aggiungi'; el.parentNode && el.parentNode.insertBefore(p, el.nextSibling); }
      p.textContent = L.errore;
    };
    if (el.getAttribute('data-mr-in-corso')) return;   // un tocco solo mentre il sito risponde
    el.setAttribute('data-mr-in-corso', '1');
    var testoBottone = el.textContent;
    el.textContent = L.attesa;
    window.trasferisciAlCarrello(ids, false).then(function (fatti) {
      el.removeAttribute('data-mr-in-corso');
      if (!fatti) { el.textContent = testoBottone; avviso(); return; }
      // 11/12/2026 (Figma #33): si resta in chat. Il bottone diventa l'esito, il contatore del sito si aggiorna e sopra
      // «Vai al carrello» compaiono «Il tuo carrello (n)» e il totale letti dal carrello del sito (prima si andava al carrello)
      // MCR-4981: l'esito non resta scritto nel bottone (il tema lo lasciava scuro, testo nero che andava a capo): il bottone
      // si nasconde e l'esito e' una riga di testo, come al ritorno dal carrello
      el.textContent = testoBottone;
      el.classList.add('mr-aggiungi--fatto');
      el.style.setProperty('display', 'none', 'important');
      MemoriaChat.mostra(el, { testo: L.fatto + nome + '.' });
      MemoriaChat.fai(k, { testo: L.fatto + nome + '.', vai: L.vai, href: '/' + loc + '/cart' });
      try { if (window.__sincronizzaCarrello) window.__sincronizzaCarrello(); } catch (e) { segnala('carrello', e, 'sincronizza'); }
      try { eventoGA('add_to_cart', { source: 'chat', items: ids.map(function (x) { return { item_id: x }; }) }); } catch (e) { segnala('analytics', e, 'add_to_cart'); }
      kpiChat('add_to_cart', { item_id: kpiCodiceCard(el), ean: ids.join(','), quantita: ids.length });
      mostraTotale(el, L);
    }, function (e) { el.removeAttribute('data-mr-in-corso'); el.textContent = testoBottone; segnala('carrello', e, 'aggiungi'); avviso(); });
  }
  // il riquadro .mr-carrello-totale della stessa risposta (lo mette il server, nascosto): «Il tuo carrello (n)» + «Totale: ...»
  // 23/12/2026 (video del 23/12): dal vivo la card del capo puo' arrivare in una bolla sua, dopo quella con «Vai al
  // carrello» e il riquadro: cercato solo nella bolla della card, il riquadro non si trovava e «Il tuo carrello (n)»
  // compariva solo tornando sulla pagina. Si cerca anche indietro, fino al messaggio del cliente di quel turno
  function boxTotale(el) {
    var msg = el.closest ? el.closest('.message-text, .other-message-body') : null;
    var box = msg ? msg.querySelector('.mr-carrello-totale') : null;
    if (box) return box;
    var rad = el.getRootNode ? el.getRootNode() : document;
    if (!rad || !rad.querySelectorAll) return null;
    var prima = function (a, b) { return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); };
    var cliente = null, mie = rad.querySelectorAll('.myself-message');
    for (var i = 0; i < mie.length; i++) if (prima(mie[i], el)) cliente = mie[i];
    var tutti = rad.querySelectorAll('.mr-carrello-totale');
    for (var j = tutti.length - 1; j >= 0; j--) {
      if (!prima(tutti[j], el)) continue;
      return (!cliente || prima(cliente, tutti[j])) ? tutti[j] : null;
    }
    // 26/12/2026 (prova su staging con la chat vera): Algho divide la risposta in piu' bolle e scarta il <div hidden> vuoto del
    // riquadro, che quindi non c'e' mai. Si crea qui, subito prima del «Vai al carrello» dello stesso turno
    var link = rad.querySelectorAll('a.mr-card-media--carrello');
    for (var k = link.length - 1; k >= 0; k--) {
      if (!prima(link[k], el)) continue;
      if (cliente && !prima(cliente, link[k])) return null;
      var nuovo = document.createElement('div');
      nuovo.className = 'mr-carrello-totale';
      nuovo.setAttribute('hidden', '');
      link[k].parentNode.insertBefore(nuovo, link[k]);
      return nuovo;
    }
    return null;
  }
  function riempiTotale(box, d, L) {
    box.textContent = '';
    var p = document.createElement('p'); p.className = 'mr-intro mr-carrello-titolo'; p.textContent = L.carrello.replace('{n}', d.pezzi || d.righe.length);
    box.appendChild(p);
    if (d.totale) { var t = document.createElement('div'); t.className = 'mr-box-totale'; t.textContent = L.totale + d.totale; box.appendChild(t); }
    box.removeAttribute('hidden');
  }
  // 23/12/2026 (prove su staging, it-it): dal vivo «Il tuo carrello (1)» e il totale non comparivano, solo dopo un cambio pagina.
  // Ora: tre giri se il mini-carrello non ha ancora la riga (1,2 s, 3 s, 6 s), il riquadro si ricerca a ogni giro (il widget puo'
  // aver ridisegnato la bolla) e l'ultimo carrello letto resta qui: se il widget rimette il riquadro nascosto nello stesso turno,
  // si ridisegna da solo (ridisegnaTotale, a ogni cambio del widget)
  var ultimoTotale = null;
  function mostraTotale(el, L, giro) {
    giro = giro || 0;
    var box = boxTotale(el);
    if (!window.__marniLeggiCarrello) return;
    if (!box) { if (giro < 3) setTimeout(function () { mostraTotale(el, L, giro + 1); }, [1200, 3000, 6000][giro]); return; }
    window.__marniLeggiCarrello().then(function (d) {
      if (!d || !d.righe || !d.righe.length) { if (giro < 3) setTimeout(function () { mostraTotale(el, L, giro + 1); }, [1200, 3000, 6000][giro]); return; }
      var rad = el.getRootNode ? el.getRootNode() : document;
      if (!box.isConnected) box = boxTotale(el) || ultimoRiquadro(rad);
      ultimoTotale = { d: d, L: L, rad: rad, turno: rad && rad.querySelectorAll ? rad.querySelectorAll('.myself-message').length : 0 };
      if (box) riempiTotale(box, d, L);
    }).catch(function (e) { segnala('carrello', e, 'totale in chat'); });
  }
  function ultimoRiquadro(rad) {
    var tutti = rad && rad.querySelectorAll ? rad.querySelectorAll('.mr-carrello-totale') : [];
    return tutti.length ? tutti[tutti.length - 1] : null;
  }
  function ridisegnaTotale(rad) {
    var u = ultimoTotale;
    if (!u || u.rad !== rad) return;
    if (rad.querySelectorAll('.myself-message').length !== u.turno) { ultimoTotale = null; return; }   // turno nuovo: vale il suo
    var box = ultimoRiquadro(rad);
    if (box && box.hasAttribute('hidden')) riempiTotale(box, u.d, u.L);
  }
  Widget.aOgniCambio(function (rad) { try { ridisegnaTotale(rad); } catch (e) { segnala('carrello', e, 'ridisegna totale'); } });
  function chiudiPannello(radice) {
    var p = radice.querySelector('.mr-sheet');
    if (p) p.classList.remove('mr-sheet--aperto');
    var o = radice.querySelector('.mr-sheet-velo');
    if (o) o.classList.remove('mr-sheet-velo--aperto');
  }
  // P236: la taglia scelta nel pannello va nel carrello del sito senza passare dalla chat.
  // L'esito si scrive nel messaggio "Scegli la taglia" al posto del bottone per riaprire.
  var TT = {
    it: { attesa: 'Aggiungo al carrello…', fatto: 'Aggiunto al carrello: ', vai: 'Vai al carrello', errore: 'Non sono riuscito ad aggiungerlo al carrello. Riprova o aprilo sul sito.', carrello: 'Il tuo carrello ({n})', totale: 'Totale: ' },
    en: { attesa: 'Adding to your bag…', fatto: 'Added to your bag: ', vai: 'Go to bag', errore: 'I could not add it to your bag. Please try again or open it on the site.', carrello: 'Your bag ({n})', totale: 'Total: ' },
    fr: { attesa: 'Ajout au panier…', fatto: 'Ajouté au panier : ', vai: 'Voir le panier', errore: 'Je n’ai pas pu l’ajouter au panier. Réessayez ou ouvrez-le sur le site.', carrello: 'Votre panier ({n})', totale: 'Total : ' },
    de: { attesa: 'Wird in den Warenkorb gelegt…', fatto: 'In den Warenkorb gelegt: ', vai: 'Zum Warenkorb', errore: 'Der Artikel konnte nicht in den Warenkorb gelegt werden. Bitte erneut versuchen oder auf der Website öffnen.', carrello: 'Ihr Warenkorb ({n})', totale: 'Gesamt: ' },
    es: { attesa: 'Añadiendo a la cesta…', fatto: 'Añadido a la cesta: ', vai: 'Ir a la cesta', errore: 'No he podido añadirlo a la cesta. Inténtalo de nuevo o ábrelo en la web.', carrello: 'Tu cesta ({n})', totale: 'Total: ' },
    ja: { attesa: 'ショッピングバッグに追加しています…', fatto: 'ショッピングバッグに追加しました：', vai: 'ショッピングバッグへ', errore: '追加できませんでした。もう一度お試しいただくか、サイトで開いてください。', carrello: 'ショッピングバッグ（{n}）', totale: '合計：' },
    ko: { attesa: '쇼핑백에 추가하는 중…', fatto: '쇼핑백에 추가했습니다: ', vai: '쇼핑백으로 이동', errore: '쇼핑백에 추가하지 못했습니다. 다시 시도하거나 사이트에서 열어 주세요.', carrello: '쇼핑백 ({n})', totale: '합계: ' }
  };
  // 15/12/2026: anche al ritorno sulla pagina (conversazione ripristinata) il riquadro «Il tuo carrello (n)» si ridisegna
  window.__marniBoxTotale = function (el) { try { return boxTotale(el); } catch (e) { segnala('carrello', e, 'riquadro'); return null; } };
  window.__marniMostraTotale = function (el) { try { mostraTotale(el, TT[linguaPagina()] || TT.en); } catch (e) { segnala('carrello', e, 'totale al ritorno'); } };
  function aggiungiTaglia(radice, tg) {
    var L = TT[linguaPagina()] || TT.en;
    var ids = String(tg.getAttribute('data-ids') || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var nome = tg.getAttribute('data-nome') || tg.textContent || '';
    // il messaggio da cui e' nato il pannello: stesso data-mr-k del blocco nascosto
    var el = tg.closest ? tg.closest('.mr-taglie') : null;
    var k = el ? el.getAttribute('data-mr-k') : '';
    var orig = k ? radice.querySelector('.mr-taglie[data-mr-k="' + k + '"]:not(.mr-sheet-elenco)') : null;
    var riapri = orig && orig.previousElementSibling && /mr-sheet-riapri/.test(orig.previousElementSibling.className) ? orig.previousElementSibling : null;
    var esito = document.createElement('p');
    esito.className = 'mr-intro mr-esito-taglia';
    esito.textContent = L.attesa;
    if (orig) { orig.parentNode.insertBefore(esito, orig); if (riapri) riapri.style.setProperty('display', 'none', 'important'); }
    var loc = (location.pathname.match(/^\/([a-z]{2}-[a-z]{2})\//i) || [null, 'it-it'])[1];
    window.trasferisciAlCarrello(ids, false).then(function (fatti) {
      if (fatti) {
        esito.textContent = L.fatto + nome + '.';
        var a = document.createElement('a');
        a.className = 'mr-card-azione'; a.href = '/' + loc + '/cart';
        a.innerHTML = '<span class="mr-card-azione-testo"></span><span class="mr-card-azione-freccia">↗</span>';
        a.firstChild.textContent = L.vai;
        esito.parentNode && esito.parentNode.insertBefore(a, esito.nextSibling);
        // 05/11: ricordata prima di sincronizzare, che sulla pagina carrello ricarica la pagina
        if (k) MemoriaChat.fai(k, { testo: esito.textContent, vai: L.vai, href: '/' + loc + '/cart' });
        try { if (window.__sincronizzaCarrello) window.__sincronizzaCarrello(); } catch (e) { segnala('carrello', e, 'sincronizza'); }
        try { eventoGA('add_to_cart', { source: 'chat', items: ids.map(function (x) { return { item_id: x }; }) }); } catch (e) { segnala('analytics', e, 'add_to_cart'); }
        kpiChat('add_to_cart', { item_id: kpiCodiceCard(orig || tg), ean: ids.join(','), quantita: ids.length });
      } else {
        esito.textContent = L.errore;
        if (riapri) riapri.style.removeProperty('display');
      }
    }, function (e) { segnala('carrello', e, 'aggiungi taglia'); esito.textContent = L.errore; if (riapri) riapri.style.removeProperty('display'); });
  }
  function risali(el, radice, classe) {
    while (el && el !== radice && !(el.classList && el.classList.contains(classe))) el = el.parentNode;
    return (el && el.classList && el.classList.contains(classe)) ? el : null;
  }
  function attacca(radice) {
    if (radice.__marniPiu) return;
    radice.__marniPiu = true;
    radice.addEventListener('click', function (ev) {
      var piu = risali(ev.target, radice, 'mr-piu');
      if (piu) {
        ev.preventDefault();
        ev.stopPropagation();   // senza questo il clic apre anche la scheda sul sito
        agisci(piu);
        return;
      }
      var agg = risali(ev.target, radice, 'mr-aggiungi');
      if (agg) {
        ev.preventDefault();
        ev.stopPropagation();
        aggiungiAlCarrello(radice, agg);
        return;
      }
      // 05/11/2026: un'azione dentro la risposta (il "Prossimo capo" del look intero nel carrello) manda data-m come un
      // messaggio del cliente. Sta nella risposta e non fra i bottoni di Algho, che dopo un ricarico non tornano
      var inv = risali(ev.target, radice, 'mr-invia');
      if (inv) {
        ev.preventDefault();
        ev.stopPropagation();
        if (inv.getAttribute('data-mr-inviato')) return;   // un tocco solo
        inv.setAttribute('data-mr-inviato', '1');
        try { if (window.algho && window.algho.sendUserMessage) window.algho.sendUserMessage(inv.getAttribute('data-m') || ''); } catch (e) { segnala('algho', e, 'sendUserMessage'); }
        return;
      }
      // P232 (14/10/2026): le taglie del pannello dal basso. Sono <span> e non
      // <button> perche' il player i bottoni li rifiuta; il messaggio da mandare
      // lo porta data-m. Le esaurite restano visibili ma non si cliccano.
      // P234 (14/10/2026): "Usa la mia posizione" del flusso v3-negozi. E' uno <span>
      // (i <button> il player li rifiuta): qui si chiede la posizione al browser, la si
      // mette nel contesto (GPS:lat,lon) e si rimanda la domanda.
      var pos = risali(ev.target, radice, 'mr-posizione');
      if (pos) {
        ev.preventDefault();
        ev.stopPropagation();
        if (window.askGeoAndFindStore) window.askGeoAndFindStore();
        return;
      }
      var tg = risali(ev.target, radice, 'mr-taglia');
      if (tg && tg.getAttribute('data-m') && !tg.classList.contains('mr-taglia--esaurita')) {
        ev.preventDefault();
        ev.stopPropagation();
        // P236 (16/10/2026): il clic sulla taglia chiude il pannello (lo stopPropagation qui sopra
        // impediva al pannello di sentire il clic) e, se la taglia porta l'EAN, la aggiunge subito:
        // niente piu' "Confermi e lo metto nel carrello?".
        chiudiPannello(radice);
        if (tg.getAttribute('data-ids') && window.trasferisciAlCarrello) { aggiungiTaglia(radice, tg); return; }
        try { if (window.algho && window.algho.sendUserMessage) window.algho.sendUserMessage(tg.getAttribute('data-m')); } catch (e) { segnala('algho', e, 'sendUserMessage'); }
      }
    }, true);
  }
  Widget.quando(attacca);
})();

// ---------- 3b. Il "+" dentro la card: stile sempre con noi ----------
// P228b (2026-10-08): le regole di .mr-piu stanno nel nostro foglio, ma il
// tema ora puo' arrivare da Algho ({base-url}/theme/marni.css): la loro copia
// e' il nostro foglio rifinito, e il "+" l'abbiamo aggiunto dopo, quindi
// la' non c'e'. Senza queste regole il "+" resta un carattere qualunque in
// mezzo alla card. Iniettandole nello shadow root valgono con qualunque tema,
// e quando Algho le avra' nel loro foglio queste si limitano a ripeterle.
// (.mr-card ha gia' position: relative in entrambi i fogli.)
(function stilePiuSempre() {
  var CSS_PIU =
    /* la foto fa da riferimento a chi le sta sopra: il "+" si appoggia al suo
       angolo in basso a destra e non a quello della card (MCR-4589). Prima qui
       c'era top: calc(100% / 1.618), una stima della fine della foto col
       rapporto d'oro, e cadeva sempre qualche pixel fuori. */
    '.mr-card-foto, .message-text .mr-card-foto { position: relative !important; }' +
    '.mr-piu, .message-text .mr-piu {' +
    '  display: block !important; user-select: none !important;' +
    '  width: 24px !important; height: 24px !important;' +
    '  padding: 0 !important; margin: 0 !important;' +
    '  border: none !important; border-radius: 0 !important;' +
    '  background: #FFFFFF !important; color: var(--marni-ink, #141414) !important;' +
    '  font-family: inherit !important; font-size: 16px !important;' +
    '  line-height: 24px !important; text-align: center !important;' +
    '  cursor: pointer !important; box-shadow: none !important; z-index: 2 !important;' +
    '}' +
    '.mr-piu:hover, .message-text .mr-piu:hover {' +
    '  background: var(--marni-ink, #141414) !important; color: #FFFFFF !important;' +
    '}' +
    /* Il "+" sta in due posti diversi: i flussi v3 lo scrivono dentro
       <a class="mr-card-foto">, i v2 come fratello della foto. Due regole,
       stesso risultato: appoggiato all'angolo in basso a destra della foto,
       a 10px dai bordi. */
    '.mr-card-foto .mr-piu, .message-text .mr-card-foto .mr-piu {' +
    '  position: absolute !important;' +
    '  bottom: 10px !important; right: 10px !important;' +
    '  top: auto !important; left: auto !important; margin: 0 !important;' +
    '}' +
    /* fratello della foto: resta un flex item della card (che e' una colonna
       flex) e lo tiriamo su di 34px = 24 di altezza + 10 di stacco. I 10px di
       margine sotto rimettono a zero lo spazio che occupa, cosi' il corpo
       della card non si sposta di un pixel. */
    '.mr-card-foto + .mr-piu, .message-text .mr-card-foto + .mr-piu {' +
    '  position: static !important; align-self: flex-end !important;' +
    '  margin: -34px 10px 10px 0 !important;' +
    '}' +
    /* card prodotto da sola: senza questo si allarga a tutta la bolla e la
       foto arriva a 390x519. Il componente del Figma e' 164x218. */
    '.mr-wrap > .mr-card:only-child, .message-text .mr-wrap > .mr-card:only-child,' +
    '.mr-riga-semplice > .mr-card:only-child,' +
    '.message-text .mr-riga-semplice > .mr-card:only-child {' +
    '  width: 164px !important;' +
    '}' +
    /* ultima riga della card: "Vai alla scheda prodotto" (Figma 498-9538).
       Serve il selettore lungo perche' .message-text .mr-card a toglie la
       sottolineatura a tutti i link della card. */
    '.mr-card-pdp, .message-text .mr-card-pdp,' +
    '.message-text .mr-card a.mr-card-pdp {' +
    '  display: block !important; width: 100% !important;' +
    '  text-align: right !important; margin-top: 12px !important;' +
    '  font-size: 12px !important; line-height: 16px !important;' +
    '  color: var(--marni-ink, #141414) !important;' +
    '  text-decoration: underline dashed !important;' +
    '  text-underline-offset: 3px !important;' +
    '}';
  var messo = false;
  function metti(shadow) {
    if (messo || !shadow) return;
    if (shadow.querySelector('style[data-mr-piu]')) { messo = true; return; }
    var st = document.createElement('style');
    st.setAttribute('data-mr-piu', '1');
    st.textContent = CSS_PIU;
    shadow.appendChild(st);
    messo = true;
  }
  Widget.quando(metti);
})();

// ---------- 4. Imposta l'AJWT QUANDO Algho e' pronto ----------
// P47 (2026-09-21): il login puo' avvenire senza ricaricare la pagina (popup/AJAX):
// la conversazione gia' aperta deve accorgersene. MCR-4859 (19/11/2026): prima lo
// si controllava con un timer ogni 5 s, per sempre, anche a chat chiusa. Ora si
// ricontrolla solo quando serve: all'apertura della chat, prima di ogni messaggio
// del cliente (cosi' il messaggio parte gia' con l'identita' giusta), quando la
// scheda torna visibile o riprende il fuoco (login o logout fatti altrove) e
// quando un'altra scheda cambia i dati del cliente. impostaIdentitaAlgho() manda
// il token solo se l'identita' e' cambiata: chiamarla in piu' non costa niente.
(function identitaSuEventi() {
  function ricontrolla() { try { impostaIdentitaAlgho(); } catch (e) { segnala('identita', e); } }
  var host = document.querySelector('algho-viewer');
  if (host) {
    host.addEventListener('alghoShow', ricontrolla);
    host.addEventListener('alghoPreSendMessage', ricontrolla);
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) ricontrolla(); });
  window.addEventListener('focus', ricontrolla);
  window.addEventListener('pageshow', ricontrolla);
  window.addEventListener('storage', function (e) { if (!e.key || e.key === 'user_info') ricontrolla(); });
})();
(function attendiAlghoEImpostaAJWT() {
  Widget.quandoAlgho(function () { return window.algho && window.algho.setAJWT; }, impostaIdentitaAlgho);
})();

// ---------- 4b. Eventi GA4 per le azioni della chat (P47) ----------
// Il clic sul carrello nelle card e' l'unica azione del cliente che parte dal
// widget: si registra come add_to_cart nel dataLayer (fonte "chat"). Gli altri
// eventi (rimozioni, look, handover) attendono la mappa KPI di OTB (#45).
// P242 (26/10/2026): gli eventi della chat vanno a GA4 con gtag(). Su staging
// GA4 arriva con gtag.js (da Tealium) e non c'e' un contenitore GTM: un oggetto
// messo con dataLayer.push({event: ...}) non lo legge nessuno. Misurato:
// dataLayer -> nessuna chiamata a GA4, gtag('event') -> /g/collect.
// L'evento resta anche nel dataLayer per chi lo legge; se sulla pagina c'e' un
// contenitore GTM (GTM-...) gtag non si chiama, se no l'evento conterebbe doppio.
// Ogni evento porta "utente": registrato / ospite (stessa regola dell'AJWT).
var _codaGA = [];
function conGTM() {
  try { return Object.keys(window.google_tag_manager || {}).some(function (k) { return /^GTM-/.test(k); }); }
  catch (e) { return false; }
}
function tipoUtente() {
  try { return isLoginAttivo() ? 'registrato' : 'ospite'; } catch (e) { return 'ospite'; }
}
function eventoGA(nome, dati) {
  var parametri = { utente: tipoUtente() };
  for (var k in (dati || {})) { if (Object.prototype.hasOwnProperty.call(dati, k)) parametri[k] = dati[k]; }
  try {
    var ev = { event: nome };
    for (var j in parametri) ev[j] = parametri[j];
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(ev);
  } catch (e) { segnala('analytics', e, 'dataLayer'); }
  if (conGTM()) return;
  // gtag arriva qualche secondo dopo la pagina: fino ad allora gli eventi aspettano
  if (typeof window.gtag === 'function') { try { window.gtag('event', nome, parametri); } catch (e) { segnala('analytics', e, 'gtag'); } return; }
  _codaGA.push([nome, parametri]);
  if (_codaGA.length > 1) return;
  var giri = 0;
  var attesa = setInterval(function () {
    giri++;
    if (typeof window.gtag === 'function') {
      clearInterval(attesa);
      var coda = _codaGA; _codaGA = [];
      coda.forEach(function (x) { try { window.gtag('event', x[0], x[1]); } catch (e) { segnala('analytics', e, 'gtag'); } });
    } else if (giri > 60) { clearInterval(attesa); _codaGA = []; }
  }, 500);
}

// 23/12/2026 (KPI GA4/Adobe): un solo punto per gli eventi marni_chat_*. Tealium (estensione 316 di Bitbang) inoltra ad
// Adobe solo gli eventi con il prefisso marni_chat_, quindi anche NPS, carrello e preferiti passano da qui.
// Ogni evento porta: source, lingua, paese, dispositivo, utente (da eventoGA) e conversazione = id anonimo e casuale
// della conversazione (non e' l'id di Algho, non porta dati del cliente): serve per durata e messaggi per conversazione.
var KPI_SESSIONE = 'marni_kpi_';
// L'id sta nel localStorage (i link della chat aprono una scheda nuova, che non ha il sessionStorage di questa) e scade dopo
// 30 minuti senza eventi, come la sessione di GA4: dopo una pausa lunga e' un'altra conversazione
var KPI_CONV_SCADENZA = 30 * 60 * 1000;
function kpiConversazione() {
  try {
    var ora = Date.now(), v = null;
    try { v = JSON.parse(localStorage.getItem(KPI_SESSIONE + 'conv') || 'null'); } catch (x) { v = null; }
    if (!v || !v.id || ora - (v.t || 0) > KPI_CONV_SCADENZA) v = { id: 'c' + ora.toString(36) + Math.random().toString(36).slice(2, 10) };
    v.t = ora;
    localStorage.setItem(KPI_SESSIONE + 'conv', JSON.stringify(v));
    return v.id;
  } catch (e) { return ''; }
}
function kpiBase() {
  var d = { source: 'chat', conversazione: kpiConversazione() };
  try { d.lingua = String(document.documentElement.lang || '').slice(0, 2).toLowerCase() || 'it'; } catch (e) { d.lingua = 'it'; }
  try { var m = location.pathname.match(/^\/([a-z]{2})-([a-z]{2})(\/|$)/i); d.paese = m ? m[2].toUpperCase() : ''; } catch (e) { d.paese = ''; }
  try { d.dispositivo = window.matchMedia('(max-width: 991px)').matches ? 'mobile' : 'desktop'; } catch (e) { d.dispositivo = ''; }
  return d;
}
function kpiChat(nome, dati) {
  try {
    var ev = kpiBase();
    for (var k in (dati || {})) { if (Object.prototype.hasOwnProperty.call(dati, k)) ev[k] = dati[k]; }
    eventoGA('marni_chat_' + nome, ev);
    kpiAlServer(nome, ev);
  } catch (e) { segnala('kpi', e, nome); }
}

// 29/12/2026 (dashboard KPI, call del 28/12): gli stessi eventi vanno anche al server dell'agente (POST /v3/evento), che li
// salva accanto ai turni: la dashboard non dipende dal consenso cookie ne' dagli ad-blocker di GA4/Adobe. Solo la lista
// bianca del server (categorie, codici prodotto, voti), mai testi: l'etichetta della chip non parte. conv = lo pseudonimo
// della conversazione che il server mette nel marcatore della risposta (data-c), sessionId = l'id anonimo del browser
// (kpiConversazione). Per ora solo su staging: in produzione l'indirizzo arriva con l'agente di produzione
var KPI_SERVER = AMBIENTE.nome === 'staging' ? 'https://iris-staging.alghoncloud.com/otb/v3/evento' : '';
function kpiConvServer(nuovo) {
  // legato alla sessione anonima del browser: scaduta quella (30 minuti), lo pseudonimo vecchio non accompagna gli eventi nuovi
  try {
    var s = kpiConversazione();
    if (nuovo && /^[0-9a-f]{16}$/.test(nuovo)) localStorage.setItem(KPI_SESSIONE + 'conv_srv', JSON.stringify({ s: s, c: nuovo }));
    var v = JSON.parse(localStorage.getItem(KPI_SESSIONE + 'conv_srv') || 'null');
    return v && v.s === s ? v.c : '';
  } catch (e) { return ''; }
}
function kpiCategoriaCard(url) {
  var u = String(url || '').toLowerCase();
  if (/\/cart\b|carrello|basket/.test(u)) return 'aggiungi_carrello';
  if (/return|reso|resi|exchange|retour|devoluc|ruecksend|r%c3%bccksend/.test(u)) return 'form_reso';
  if (/store-locator|boutique|negozi|stores/.test(u)) return 'store_locator';
  if (/contact|contatt/.test(u)) return 'contatti';
  if (/track|spedizion|shipping/.test(u)) return 'link_tracking';
  if (/help|faq|assistenza|aiuto/.test(u)) return 'faq_link';
  if (/order|ordini|account/.test(u)) return 'manipulation';
  return 'card';
}
function kpiAlServer(nome, ev) {
  if (!KPI_SERVER) return;
  try {
    var b = { sessionId: ev.conversazione || '', conv: kpiConvServer(), currentUrl: location.origin + location.pathname,
              lingua: ev.lingua || '', dispositivo: ev.dispositivo || '', accesso: ev.utente || '' };
    if (window.__marniKpiBanco) b.banco = true;     // prove automatiche: escluse dai KPI di produzione
    if (nome === 'open') { b.tipo = 'impressione'; b.impressione = ev.origine === 'proattivo' ? 'proattiva_aperta' : 'widget_aperto'; b.proattiva = ev.origine === 'proattivo'; }
    else if (nome === 'reopen') { b.tipo = 'impressione'; b.impressione = 'widget_riaperto'; }
    else if (nome === 'impression') { b.tipo = 'impressione'; b.impressione = 'icona_mostrata'; }
    else if (nome === 'chip_click') { b.tipo = 'click'; b.categoria = 'chip'; b.chip = ev.tipo === 'quick_help' ? 'quick_help' : 'chip'; }
    else if (nome === 'product_click') { b.tipo = 'click'; b.categoria = 'pdp'; b.codice = ev.item_id || ''; }
    else if (nome === 'card_click') { b.tipo = 'click'; b.categoria = kpiCategoriaCard(ev.url); }
    else if (nome === 'add_to_cart') { b.tipo = 'click'; b.categoria = 'aggiungi_carrello'; b.codice = ev.item_id || ''; }
    else if (nome === 'wishlist_add') { b.tipo = 'click'; b.categoria = 'preferiti'; b.codice = ev.item_id || ''; }
    else if (nome === 'handover_request') { b.tipo = 'click'; b.categoria = 'operatore'; }
    else if (nome === 'nps_score') { b.tipo = 'feedback'; b.feedback = 'nps'; b.valore = ev.nps_score; }
    else if (nome === 'collega') { b.tipo = 'sessione'; }
    else return;   // start, user_message, answer, error: il server li ha gia' dal turno
    var corpo = JSON.stringify(b);
    if (navigator.sendBeacon && navigator.sendBeacon(KPI_SERVER, new Blob([corpo], { type: 'text/plain' }))) return;
    fetch(KPI_SERVER, { method: 'POST', body: corpo, headers: { 'Content-Type': 'text/plain' }, keepalive: true, mode: 'cors', credentials: 'omit' })
      .catch(function () { /* evento perso: la chat non ne risente */ });
  } catch (e) { segnala('kpi', e, 'server'); }
}
// codice colore del capo (es. SHMP0156U0P871000N99) dalla card vicina a un bottone: Tealium ne ricava MF e MFC
function kpiCodiceCard(el) {
  try {
    // 29/12/2026: il bottone «Aggiungi al carrello» sta accanto alla card (stesso contenitore), non dentro
    var card = el && el.closest ? (el.closest('.mr-card') || (el.parentNode && el.parentNode.querySelector ? el.parentNode.querySelector('.mr-card') : null)) : null;
    var a = card ? card.querySelector('a.mr-card-link, a.mr-card-foto, a[href*=".html"]') : null;
    var m = a ? String(a.getAttribute('href') || '').match(/-([A-Z0-9]{10,})\.html/i) : null;
    return m ? m[1] : '';
  } catch (e) { return ''; }
}

(function EventiGA4() {
  function push(ev) {
    var dati = {};
    for (var k in ev) { if (k !== 'event' && Object.prototype.hasOwnProperty.call(ev, k)) dati[k] = ev[k]; }
    eventoGA(ev.event, dati);
  }
  document.addEventListener('click', function (e) {
    try {
      var path = e.composedPath ? e.composedPath() : [];
      for (var i = 0; i < path.length; i++) {
        var el = path[i];
        if (!el || !el.getAttribute) continue;
        var titolo = el.getAttribute('title') || '';
        var onclick = el.getAttribute('onclick') || '';
        if (/mr-btn/.test(el.className || '') && /carrello|bag|panier|warenkorb|cesta/i.test(titolo)) {
          var m = onclick.match(/setContext\(['"]([A-Z0-9]{8,})['"]\)/i);
          push({ event: 'add_to_cart', source: 'chat', items: [{ item_id: m ? m[1] : '' }] });
          return;
        }
      }
    } catch (err) { segnala('analytics', err, 'clic'); }
  }, true);
})();

// ---------- 5. LIFE SIGNAL — anima il notch (dentro shadow DOM di algho-viewer) ----------
// Condizioni (Ila):
//   1. Ogni pagina: dopo 20s di inattività
//   2. PLP: a fine pagina
//   3. Help area: dopo 1 min
//   4. Search result: a fine scrolling
(function () {
  var CONFIG = {
    inactivitySeconds: 20,
    helpAreaSeconds: 60,
    animationClass: 'algho-life-signal',
    animationDurationMs: 2600,
    repeatCooldownMs: 30000,
    notchSelectors: [
      '.chat-widget.chat-button',
      'button.chat-widget',
      '.chat-button',
      '[class*="chat-button"]',
      'button'
    ],
    // PLP = pagine categoria/listing. NB: le PDP (pagina prodotto) terminano col nome
    //  prodotto e NON devono contare come PLP. Le PLP di Marni sono tipo /it-it/uomo/borse/
    plpPattern: /\/(uomo|donna|men|women|kids|bambino|bambina)\/[^/]+\/?$/i,
    helpPattern: /\/help\b|\/assistenza\b|\/customer-care\b/i,
    searchPattern: /\/search\b|[?&]q=/i
  };

  // Animazione: piu' evidente (scale + doppio alone), colore scuro elegante.
  var CSS =
    '@keyframes alghoLifePulse {' +
    '  0%   { transform: scale(1);    box-shadow: 0 0 0 0 rgba(20,20,20,0.45); }' +
    '  15%  { transform: scale(1.18); box-shadow: 0 0 0 8px rgba(20,20,20,0.22); }' +
    '  35%  { transform: scale(1.06); box-shadow: 0 0 0 16px rgba(20,20,20,0.10); }' +
    '  55%  { transform: scale(1.18); box-shadow: 0 0 0 24px rgba(20,20,20,0.05); }' +
    '  75%  { transform: scale(1.04); box-shadow: 0 0 0 32px rgba(20,20,20,0); }' +
    '  100% { transform: scale(1);    box-shadow: 0 0 0 0 rgba(20,20,20,0); }' +
    '}' +
    '.' + CONFIG.animationClass + '{' +
    '  animation: alghoLifePulse 1.3s ease-out 2 !important;' +
    '  transform-origin: center !important;' +
    '  border-radius: 50% !important;' +
    '}';

  function getShadow() {
    var host = document.querySelector('algho-viewer');
    return host ? host.shadowRoot : null;
  }
  var cssInjected = false;
  function injectCss(shadow) {
    if (cssInjected || !shadow) return;
    var st = document.createElement('style');
    st.textContent = CSS;
    shadow.appendChild(st);
    cssInjected = true;
  }
  function getNotch() {
    var shadow = getShadow();
    if (!shadow) return null;
    for (var i = 0; i < CONFIG.notchSelectors.length; i++) {
      var el = shadow.querySelector(CONFIG.notchSelectors[i]);
      if (el) return el;
    }
    return shadow.querySelector('.algho') || null;
  }

  var lastSignal = 0;
  function chatIsOpen() {
    try { return !!(window.algho && typeof window.algho.isOpen === 'function' && window.algho.isOpen()); }
    catch (e) { return false; }
  }
  function triggerSignal(reason) {
    var now = Date.now();
    if (now - lastSignal < CONFIG.repeatCooldownMs) return; // cooldown
    var shadow = getShadow();
    if (!shadow) return;
    injectCss(shadow);
    var notch = getNotch();
    if (!notch) return;
    if (chatIsOpen()) return;
    lastSignal = now;
    notch.classList.remove(CONFIG.animationClass);
    // reflow per poter riavviare l'animazione anche subito
    void notch.offsetWidth;
    notch.classList.add(CONFIG.animationClass);
    setTimeout(function () { notch.classList.remove(CONFIG.animationClass); }, CONFIG.animationDurationMs);
  }
  window.__lifeSignalTest = function () { lastSignal = 0; triggerSignal('manual-test'); };

  // ---- Condizione 1: inattività (ogni pagina) ----
  var inactivityTimer = null;
  function armInactivity() {
    if (inactivityTimer) clearTimeout(inactivityTimer);
    inactivityTimer = setTimeout(function () {
      triggerSignal('inactivity');
      // ri-arma per la prossima finestra di inattività
      armInactivity();
    }, CONFIG.inactivitySeconds * 1000);
  }
  // eventi che indicano attività reale dell'utente (escludo scroll passivi automatici)
  ['mousemove', 'mousedown', 'keydown', 'touchstart', 'click', 'wheel'].forEach(function (ev) {
    window.addEventListener(ev, armInactivity, { passive: true });
  });
  armInactivity();

  // ---- tipo di pagina ----
  var lsUrl = window.location.pathname + window.location.search;
  var isPLP = CONFIG.plpPattern.test(lsUrl);
  var isHelp = CONFIG.helpPattern.test(lsUrl);
  var isSearch = CONFIG.searchPattern.test(lsUrl);

  // ---- Condizione 3: help area dopo 1 min ----
  if (isHelp) {
    setTimeout(function () { triggerSignal('help-area'); }, CONFIG.helpAreaSeconds * 1000);
  }

  // ---- Condizioni 2 e 4: fine pagina (PLP e search) ----
  // "arrivato in fondo" scatta UNA volta; si ri-arma solo quando l'utente
  // si allontana dal fondo (torna su), evitando il flicker ripetuto.
  if (isPLP || isSearch) {
    var atBottom = false;
    window.addEventListener('scroll', function () {
      var scrolled = window.innerHeight + window.scrollY;
      var full = document.documentElement.scrollHeight || document.body.offsetHeight;
      var nearBottom = scrolled >= full - 200;
      if (nearBottom && !atBottom) {
        atBottom = true;
        triggerSignal(isPLP ? 'plp-end' : 'search-end');
      } else if (!nearBottom && atBottom) {
        // l'utente si e' allontanato dal fondo: ri-armo per la prossima volta
        if (scrolled < full - 400) atBottom = false;
      }
    }, { passive: true });
  }
})();

// ---------- 6. CONTESTO DI PAGINA ----------
// Algho non aggiorna currentUrl a ogni messaggio: la passiamo noi tramite setContext,
// cosi' l'agente sa sempre quale prodotto o quale pagina il cliente sta guardando.
(function contestoPagina() {
  var ultimoInviato = '';

  function idProdottoDaUrl(u) {
    // le schede prodotto finiscono con -<ID>.html (es. camicie-CUJU0015L4USCW23SDB50.html)
    var m = String(u || '').match(/-([A-Z0-9]{10,})\.html/i);
    return m ? m[1].toUpperCase() : '';
  }

  function inviaContesto() {
    try {
      if (!window.algho || !window.algho.setContext) return;
      var url = window.location.href;
      if (url === ultimoInviato) return;
      var pid = idProdottoDaUrl(url);
      // il widget espone setCurrentUrl: e' il modo corretto di tenerlo allineato
      // alla pagina. Il context porta l'id prodotto, che i flussi leggono.
      if (window.algho.setCurrentUrl) window.algho.setCurrentUrl(url);
      // Se non siamo piu' su una scheda prodotto azzero il contesto: lasciarlo
      // fermo sul capo di prima fa comporre look attorno al prodotto sbagliato.
      window.algho.setContext(pid ? pid : '');
      ultimoInviato = url;
    } catch (e) { segnala('contesto-pagina', e); }
  }

  // all'avvio, appena il widget e' pronto
  Widget.quandoAlgho(function () { return window.algho && window.algho.setContext; }, inviaContesto);

  // a ogni cambio pagina, anche senza ricaricare (navigazione lato client)
  ['pushState', 'replaceState'].forEach(function (m) {
    var orig = history[m];
    history[m] = function () { var r = orig.apply(this, arguments); setTimeout(inviaContesto, 300); return r; };
  });
  window.addEventListener('popstate', function () { setTimeout(inviaContesto, 300); });
  window.addEventListener('hashchange', function () { setTimeout(inviaContesto, 300); });
  // MCR-4859 (19/11/2026): al posto della "rete di sicurezza" ogni 2 s, per sempre,
  // si riallinea quando la chat si apre e prima di ogni messaggio del cliente: e' li'
  // che il contesto serve. inviaContesto() non fa niente se la URL non e' cambiata.
  var hostC = document.querySelector('algho-viewer');
  if (hostC) {
    hostC.addEventListener('alghoShow', inviaContesto);
    hostC.addEventListener('alghoPreSendMessage', inviaContesto);
  }
})();



// ---------- 7. FUNZIONI PROATTIVE ----------
// ============================================================
// FUNZIONI PROATTIVE — l'agente prende l'iniziativa nei momenti giusti.
// Da aggiungere in fondo allo script di integrazione Algho sul sito.
//
// Principi seguiti:
//  - una sola volta per tipo di pagina e per sessione: mai insistere
//  - mai se il cliente ha gia' scritto in chat: sta facendo altro
//  - mai se la chat e' gia' aperta: non si interrompe una conversazione
//  - solo dove serve davvero: area riservata e scheda prodotto
// ============================================================
(function proattivo() {

  var CONFIG = {
    // Sulla scheda prodotto l'invito automatico e' stato disattivato: interrompe
    // il cliente mentre guarda il capo. Basta metterlo a true per riaccenderlo.
    suPaginaProdotto: false,
    attesaPdp: 25000,        // sulla scheda prodotto: dopo 25 secondi di permanenza
    attesaRiservata: 2500,   // in area riservata: quasi subito, e' il momento giusto
    chiaveSessione: 'algho_proattivo_fatti'
  };

  // ---------- memoria di cosa abbiamo gia' proposto ----------
  function giaFatto(tipo) {
    try {
      var v = sessionStorage.getItem(CONFIG.chiaveSessione) || '';
      return v.split(',').indexOf(tipo) !== -1;
    } catch (e) { return false; }
  }
  function segnaFatto(tipo) {
    try {
      var v = sessionStorage.getItem(CONFIG.chiaveSessione) || '';
      var l = v ? v.split(',') : [];
      if (l.indexOf(tipo) === -1) l.push(tipo);
      sessionStorage.setItem(CONFIG.chiaveSessione, l.join(','));
    } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ }
  }

  // ---------- il cliente ha gia' scritto? allora lasciamolo fare ----------
  // Non ci si puo' fidare delle classi CSS del widget: parole come "user" o "right"
  // compaiono anche in elementi che non sono messaggi del cliente. Tengo traccia
  // io degli invii, intercettando sendUserMessage.
  var clienteHaScritto = false;
  // P242: dall'evento del player, non avvolgendo sendUserMessage (quando questo
  // codice gira il player non c'e' ancora: l'avvolgimento non avveniva mai)
  var viewerP = document.querySelector('algho-viewer');
  if (viewerP) viewerP.addEventListener('alghoPreSendMessage', function () {
    // i messaggi che inviamo noi in automatico non contano come scrittura del cliente
    if (!window.__alghoInvioAutomatico) clienteHaScritto = true;
  });
  // Non basta intercettare sendUserMessage: il cliente puo' aver scritto
  // direttamente nel widget, o aperto la chat cliccando il pulsante. Guardiamo
  // la conversazione vera: se c'e' anche un solo messaggio, lasciamolo fare.
  function conversazioneInCorso() {
    try {
      var host = document.querySelector('algho-viewer');
      var radice = (host && host.shadowRoot) ? host.shadowRoot : null;
      if (!radice) return false;
      // messaggi del cliente
      var miei = radice.querySelectorAll('.myself-message, .message-myself, [class*="myself"]');
      if (miei && miei.length) return true;
      // messaggi dell'agente oltre al benvenuto: segno che si sta conversando
      var altri = radice.querySelectorAll('.other-message, [class*="other-message"]');
      if (altri && altri.length > 1) return true;
      // il campo di scrittura contiene testo: sta digitando
      var input = radice.querySelector('input[type="text"], textarea, [contenteditable="true"]');
      if (input && String(input.value || input.textContent || '').trim().length > 1) return true;
    } catch (e) { segnala('proattivo', e, 'cliente ha scritto?'); }
    return false;
  }

  function conversazioneAvviata() { return clienteHaScritto || conversazioneInCorso(); }

  // il widget non espone isOpen: tengo traccia io delle aperture
  var chatApertaOra = false;
  // P242: aperture e chiusure dagli eventi del player (vedi sopra)
  if (viewerP) {
    viewerP.addEventListener('alghoShow', function () { chatApertaOra = true; });
    viewerP.addEventListener('alghoHide', function () { chatApertaOra = false; });
  }
  // Il cliente puo' aver aperto la chat cliccando il widget, senza passare
  // dai metodi che intercettiamo: controlliamo se il pannello e' visibile.
  function pannelloVisibile() {
    try {
      var host = document.querySelector('algho-viewer');
      var radice = (host && host.shadowRoot) ? host.shadowRoot : null;
      if (!radice) return false;
      var pannello = radice.querySelector('.chat-panel-container, .chat-container, [class*="chat-panel"]');
      if (!pannello) return false;
      var r = pannello.getBoundingClientRect();
      return r.width > 100 && r.height > 100;
    } catch (e) { return false; }
  }

  function chatAperta() { return chatApertaOra || pannelloVisibile(); }

  function pronto() {
    return !!(window.algho && window.algho.sendUserMessage);
  }

  // ---------- invio del messaggio proattivo ----------
  // L'agente si presenta con un invito e OFFRE una chip: e' il cliente a
  // scegliere. Prima lo script inviava da solo un messaggio "del cliente"
  // (sendUserMessage), che compariva in chat come se l'avesse scritto lui
  // (ticket MCR-4523). Ora la richiesta parte solo al clic sulla chip.
  function proponi(tipo, messaggio, contesto, invito) {
    if (giaFatto(tipo)) return false;
    if (!pronto()) return false;
    if (chatAperta() || conversazioneAvviata()) return false;
    // MCR-4550: mai riaprire dopo una chiusura esplicita, e una sola apertura
    // automatica per sessione. Sulle altre pagine resta il life signal del bubble.
    if (window.marniChatChiusaDalCliente && window.marniChatChiusaDalCliente()) return false;
    try { if (sessionStorage.getItem('marni_proattivo_aperto') === '1') return false; } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ }
    segnaFatto(tipo);
    try { sessionStorage.setItem('marni_proattivo_aperto', '1'); } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ }
    try {
      if (contesto && window.algho.setContext) window.algho.setContext(contesto);
      // teniamo l'agente allineato alla pagina corrente
      if (window.algho.setCurrentUrl) window.algho.setCurrentUrl(window.location.href);
      // 23/12/2026 (KPI Proactive Chat Engagement): l'apertura che segue e' nostra, non del cliente (la legge EventiKPI)
      window.__marniAperturaProattiva = Date.now();
      // apro il pannello: showChat mostra il widget, open lo espande
      if (window.algho.showChat) window.algho.showChat();
      if (window.algho.open) window.algho.open();
      if (!window.algho.sendBotMessage) return false;
      var testo = invito || messaggio;
      var chips = '';
      if (invito && messaggio) {
        chips = '<div class="mr-chips">' +
          '<button class="mr-chip" onclick="window.algho.sendUserMessage(' + attr(messaggio) + ')">' + esc(CHIP.si) + '</button>' +
          '<button class="mr-chip" onclick="window.algho.sendBotMessage(' + attr(CHIP.noRisposta) + ')">' + esc(CHIP.no) + '</button>' +
          '</div>';
      }
      window.algho.sendBotMessage('<p>' + esc(testo) + '</p>' + chips);
      return true;
    } catch (e) { return false; }
  }
  function esc(t) {
    return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  // valore JS dentro un attributo onclick: apici singoli, escape di ' e "
  function attr(t) {
    return "'" + String(t).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;') + "'";
  }

  // ---------- riconoscimento della pagina ----------
  function tipoPagina() {
    var u = window.location.pathname + window.location.search;
    if (/\/(wishlist|preferiti|lista-desideri)/i.test(u)) return 'wishlist';
    if (/\/(cart|carrello|shopping-bag|bag)\b/i.test(u))  return 'carrello';
    if (/\/(order|ordini|order-history)/i.test(u))        return 'ordini';
    if (/\/(account|my-account|area-riservata|profilo)/i.test(u)) return 'account';
    if (/-([A-Z0-9]{10,})\.html/i.test(u))                return 'prodotto';
    return '';
  }

  function utenteRiconosciuto() {
    try { return typeof isLoginAttivo === 'function' ? isLoginAttivo() : false; }
    catch (e) { return false; }
  }

  // ---------- i messaggi, nella lingua della pagina ----------
  var LINGUA = (document.documentElement.lang || 'it').toLowerCase().slice(0, 2);
  var FRASI = {
    it: {
      account:  'Cosa mi consigli in base ai miei acquisti?',
      ordini:   'A che punto sono i miei ordini?',
      carrello: 'Cosa posso abbinare a quello che ho nel carrello?',
      wishlist: 'Cosa mi consigli fra i miei preferiti?',
      prodotto: 'Completa il look con questo prodotto'
    },
    en: {
      account:  'What do you recommend based on my purchases?',
      ordini:   'How are my orders doing?',
      carrello: 'What can I pair with what is in my bag?',
      wishlist: 'What do you suggest from my wishlist?',
      prodotto: 'Complete the look with this product'
    },
    fr: {
      account:  'Que me conseillez-vous selon mes achats ?',
      ordini:   'Ou en sont mes commandes ?',
      carrello: 'Avec quoi puis-je associer mon panier ?',
      wishlist: 'Que me conseillez-vous parmi mes favoris ?',
      prodotto: 'Completer le look avec ce produit'
    },
    de: {
      account:  'Was empfehlen Sie mir basierend auf meinen Kaufen?',
      ordini:   'Wie ist der Stand meiner Bestellungen?',
      carrello: 'Womit kann ich meinen Warenkorb kombinieren?',
      wishlist: 'Was empfehlen Sie aus meiner Wunschliste?',
      prodotto: 'Vervollstandige den Look mit diesem Produkt'
    },
    es: {
      account:  'Que me recomiendas segun mis compras?',
      ordini:   'Como van mis pedidos?',
      carrello: 'Con que puedo combinar lo que tengo en la cesta?',
      wishlist: 'Que me sugieres de mis favoritos?',
      prodotto: 'Completa el look con este producto'
    }
  };
  var T = FRASI[LINGUA] || FRASI.en;

  // Frase con cui l'agente apre: e' lui a prendere l'iniziativa, non il cliente.
  var INVITI = {
    it: {
      account:  'Bentornato. Vuoi che ti mostri qualcosa in linea con i tuoi acquisti?',
      ordini:   'Posso mostrarti a che punto sono i tuoi ordini, se ti fa comodo.',
      carrello: 'Vuoi che ti suggerisca come completare quello che hai nel carrello?',
      wishlist: 'Posso aiutarti a scegliere fra i capi che hai salvato.',
      prodotto: 'Ti interessa vedere come abbinare questo capo?'
    },
    en: {
      account:  'Welcome back. Shall I show you something in line with your purchases?',
      ordini:   'I can show you where your orders are, if that helps.',
      carrello: 'Would you like suggestions to complete what is in your bag?',
      wishlist: 'I can help you choose among your saved pieces.',
      prodotto: 'Would you like to see how to style this piece?'
    },
    fr: {
      account:  'Bon retour. Souhaitez-vous des suggestions selon vos achats ?',
      ordini:   'Je peux vous montrer ou en sont vos commandes.',
      carrello: 'Voulez-vous des idees pour completer votre panier ?',
      wishlist: 'Je peux vous aider a choisir parmi vos favoris.',
      prodotto: 'Souhaitez-vous voir comment porter cette piece ?'
    },
    de: {
      account:  'Willkommen zuruck. Soll ich Ihnen Passendes zu Ihren Kaufen zeigen?',
      ordini:   'Ich kann Ihnen den Stand Ihrer Bestellungen zeigen.',
      carrello: 'Mochten Sie Vorschlage zu Ihrem Warenkorb?',
      wishlist: 'Ich helfe Ihnen gern bei der Auswahl aus Ihrer Wunschliste.',
      prodotto: 'Mochten Sie sehen, wie man dieses Teil kombiniert?'
    },
    es: {
      account:  'Bienvenido de nuevo. Te muestro algo acorde a tus compras?',
      ordini:   'Puedo mostrarte en que punto estan tus pedidos.',
      carrello: 'Quieres sugerencias para completar tu cesta?',
      wishlist: 'Puedo ayudarte a elegir entre tus favoritos.',
      prodotto: 'Quieres ver como combinar esta prenda?'
    }
  };
  var INV = INVITI[LINGUA] || INVITI.en;
  // le due chip dell'invito, nella lingua della pagina
  var CHIPS = {
    it: { si: 'Si, mostrami',     no: 'No, grazie',  noRisposta: 'Va bene. Sono qui se ti serve qualcosa.' },
    en: { si: 'Yes, show me',     no: 'No, thanks',  noRisposta: 'All right. I am here if you need anything.' },
    fr: { si: 'Oui, montrez-moi', no: 'Non, merci',  noRisposta: 'Tres bien. Je suis la si besoin.' },
    de: { si: 'Ja, zeigen',       no: 'Nein, danke', noRisposta: 'In Ordnung. Ich bin da, wenn Sie mich brauchen.' },
    es: { si: 'Si, muestrame',    no: 'No, gracias', noRisposta: 'De acuerdo. Aqui estoy si necesitas algo.' }
  };
  var CHIP = CHIPS[LINGUA] || CHIPS.en;

  // ---------- id del prodotto in pagina ----------
  function idProdotto() {
    var m = String(window.location.href).match(/-([A-Z0-9]{10,})\.html/i);
    return m ? m[1].toUpperCase() : '';
  }

  // ---------- avvio ----------
  function avvia() {
    var tipo = tipoPagina();
    if (!tipo) return;

    // AREA RISERVATA: ha senso solo se il cliente e' riconosciuto
    if (tipo === 'account' || tipo === 'ordini' || tipo === 'wishlist') {
      if (!utenteRiconosciuto()) return;
      setTimeout(function () { proponi(tipo, T[tipo], null, INV[tipo]); }, CONFIG.attesaRiservata);
      return;
    }

    // CARRELLO: 21/10 niente apertura automatica, il pannello copriva il carrello.
    // La chat resta disponibile dal bubble.
    if (tipo === 'carrello') {
      return;
    }

    // SCHEDA PRODOTTO: dopo una permanenza che indica interesse reale
    if (tipo === 'prodotto') {
      if (!CONFIG.suPaginaProdotto) return;
      var pid = idProdotto();
      if (!pid) return;
      var attivo = true;
      // se il cliente aggiunge al carrello o va via, non proponiamo piu'
      window.addEventListener('beforeunload', function () { attivo = false; });
      setTimeout(function () {
        // ricontrollo adesso: nei 25 secondi il cliente puo' aver iniziato a scrivere
        if (attivo && !chatAperta() && !conversazioneAvviata()) {
          proponi('prodotto', T.prodotto, pid, INV.prodotto);
        }
      }, CONFIG.attesaPdp);
    }
  }

  // attendo che il widget sia pronto
  Widget.quandoAlgho(pronto, avvia);

  // per provarlo subito da console, senza aspettare:
  window.__proattivoTest = function (tipo, forza) {
    try { sessionStorage.removeItem(CONFIG.chiaveSessione); } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ }
    if (forza !== false) { clienteHaScritto = false; chatApertaOra = false; }
    var t = tipo || tipoPagina();
    var partito = proponi(t, T[t] || T.prodotto, t === 'prodotto' ? idProdotto() : null, INV[t]);
    return { tipo: t, messaggio: T[t], invito: INV[t], partito: partito,
             pronto: pronto(), loggato: utenteRiconosciuto(),
             chat_aperta: chatAperta(), gia_scritto: conversazioneAvviata() };
  };
})();



// ---------- POSIZIONE PER IL WIDGET ----------
// Il widget espone setGpsLocation: una volta impostata, la posizione viaggia
// con ogni messaggio e il flusso dei negozi non deve piu' chiedere la citta'.
// Non la chiediamo all'avvio (sarebbe invadente): la memorizziamo al primo
// consenso e la riusiamo per tutta la sessione.
(function PosizioneCondivisa(){
  var CHIAVE = 'algho_posizione';

  function salva(lat, lon){
    try{ sessionStorage.setItem(CHIAVE, lat + ',' + lon); }catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ }
    try{
      if (window.algho && window.algho.setGpsLocation) window.algho.setGpsLocation(lat, lon);
      if (window.algho && window.algho.setContext) window.algho.setContext('GPS:' + lat + ',' + lon);
    }catch (e) { segnala('algho', e, 'setGpsLocation'); }
  }

  function salvata(){
    try{
      var v = sessionStorage.getItem(CHIAVE);
      if (!v) return null;
      var p = v.split(',');
      return { lat: parseFloat(p[0]), lon: parseFloat(p[1]) };
    }catch(e){ return null; }
  }

  // se l'abbiamo gia', la ripassiamo al widget appena e' pronto
  Widget.quandoAlgho(function () { return window.algho && window.algho.setGpsLocation; }, function () {
    var p = salvata();
    if (p) salva(p.lat, p.lon);
  });

  // richiesta esplicita: la chiamiamo dal pulsante "Usa la mia posizione"
  window.chiediPosizione = function(callback){
    var p = salvata();
    if (p) { salva(p.lat, p.lon); if (callback) callback(true); return; }
    if (!navigator.geolocation) { if (callback) callback(false); return; }
    navigator.geolocation.getCurrentPosition(
      function(pos){
        salva(pos.coords.latitude.toFixed(5), pos.coords.longitude.toFixed(5));
        if (callback) callback(true);
      },
      function(){ if (callback) callback(false); },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 }
    );
  };

  // Se il permesso e' gia' stato concesso in passato, il browser lo dice senza
  // mostrare alcun avviso: in quel caso prendiamo la posizione subito.
  try{
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'geolocation' }).then(function(st){
        if (st.state === 'granted') window.chiediPosizione();
      }).catch(function(){ /* Permissions API che rifiuta (alcuni browser): la posizione si chiede solo dal bottone */ });
    }
  }catch (e) { /* Permissions API non supportata (browser vecchi): la posizione si chiede solo dal bottone */ }
})();


// ---------- SINCRONIZZAZIONE CARRELLO ----------
// La chat opera sul basket SCAPI; il sito ha la sua vista, che non si accorge
// del cambiamento finche' non ricarica. Quando la chat conferma un'aggiunta,
// aggiorniamo il sito: da loggato il basket e' lo stesso, quindi basta
// rileggerlo perche' il contatore e la pagina carrello si allineino.
(function SincronizzazioneCarrello(){

  var ultimoAggiornamento = 0;
  function aggiornaSito(){
    // MCR-4981: al massimo una volta ogni 5 secondi (il widget ridisegna i messaggi mentre il cliente scrive)
    var ora = Date.now();
    if (ora - ultimoAggiornamento < 5000) return;
    ultimoAggiornamento = ora;
    try{
      // 1) se il sito espone un proprio aggiornamento, usiamo quello
      if (window.dispatchEvent) {
        window.dispatchEvent(new CustomEvent('cart:update'));
        window.dispatchEvent(new CustomEvent('minicart:update'));
        window.dispatchEvent(new CustomEvent('basket:refresh'));
      }
      // 2) se siamo sulla pagina carrello, la ricarichiamo: e' l'unico modo
      //    affidabile per mostrare il contenuto aggiornato
      if (/\/(cart|carrello|shopping-bag)\b/i.test(window.location.pathname)) {
        // MCR-4981: una ricarica sola per minuto: dopo la ricarica la chat ripristina gli stessi messaggi, non e' un'aggiunta nuova
        var ultima = 0;
        try { ultima = +sessionStorage.getItem('mr-ricarica-carrello') || 0; } catch (e) { /* storage non disponibile */ }
        if (ora - ultima < 60000) return;
        try { sessionStorage.setItem('mr-ricarica-carrello', String(ora)); } catch (e) { /* storage non disponibile: si ricarica una volta */ }
        setTimeout(function(){ window.location.reload(); }, 1200);
        return;
      }
      // 3) altrove rileggiamo il minicart e aggiorniamo il contatore.
      //    Su questo tema il numero e' il testo dell'elemento con le classi
      //    .minicart-action.counter-icon, e il contenuto del carrello sta in
      //    .product-summary: se e' vuoto, il conteggio e' zero.
      ControllerSFCC.fetch('Cart-MiniCartShow', { credentials: 'include' })
        .then(function(r){ return r.ok ? r.text() : null; })
        .then(function(html){
          if (!html) return;
          var doc = new DOMParser().parseFromString(html, 'text/html');
          // conto le righe prodotto nel riepilogo
          var righe = doc.querySelectorAll('.product-summary .product-line-item, .product-summary .line-item, .product-summary [class*="product-info"]');
          var n = righe.length;
          // se il tema espone un conteggio esplicito, quello ha la precedenza
          var esplicito = doc.querySelector('[data-item-count], .minicart-quantity, .counter-icon');
          if (esplicito) {
            var v = esplicito.getAttribute('data-item-count') || (esplicito.textContent || '').trim();
            if (/^\d+$/.test(v)) n = parseInt(v, 10);
          }
          // 23/12/2026 (prove su staging): solo lo span del numero (#minicart-quantity-number / .js-quantity). Prima si riscriveva il
          // testo di .layer-minicart e del bottone, che contengono solo il numero come testo ma anche l'icona della borsa: l'icona
          // spariva dall'header e restava «1» accanto all'account fino al cambio pagina
          var scrivi = function (n) {
            document.querySelectorAll('#minicart-quantity-number, .minicart-action .js-quantity, [data-cart-count], .minicart-quantity').forEach(function(el){
              if (el.children.length) return;   // mai un contenitore: si perderebbe quello che ha dentro
              if (/^\d*$/.test((el.textContent || '').trim())) el.textContent = String(n);
            });
          };
          // i pezzi da Cart-GetCart (due della stessa sciarpa = 2, come conta il sito); se non risponde, il conteggio del mini-carrello
          return ControllerSFCC.fetch('Cart-GetCart', { credentials: 'include' }).then(function (r) { return r.ok ? r.json() : null; })
            .then(function (c) {
              var pezzi = 0;
              (c && c.item || []).forEach(function (x) { pezzi += Number(x.qty) || 0; });
              scrivi(c && c.item ? pezzi : n);
            }, function () { scrivi(n); });
        })
        .catch(function(e){ segnala('carrello', e, 'Cart-MiniCartShow'); });
    }catch (e) { segnala('carrello', e, 'mini-carrello'); }
  }

  // 05/11/2026: l'esito scritto dallo script stesso (.mr-esito-taglia) non conta: chi ha aggiunto ha gia'
  // sincronizzato, e dopo un ricarico l'esito si riscrive dalla memoria (MemoriaChat): contarlo ricaricava di nuovo
  // la pagina carrello, senza fine
  // MCR-4981 (Ilaria 19/12, «refresh continuo»): anche i testi scritti da questo script (esito, riquadro «Il tuo carrello (n)»,
  // bottone gia' usato) non sono una conferma del server: prima sulla pagina del carrello facevano ricaricare la pagina, la chat
  // ripristinava i messaggi, il riquadro ricompariva e la pagina si ricaricava di nuovo, senza fine
  var NOSTRI_ESITI = '.mr-esito-taglia, .mr-esito-aggiungi, .mr-carrello-totale, .mr-aggiungi--fatto';
  function testoSenzaEsiti(n){
    var el = n.nodeType === 1 ? n : n.parentNode;
    if (el && el.closest && el.closest(NOSTRI_ESITI)) return '';
    if (n.nodeType !== 1 || !n.querySelector || !n.querySelector(NOSTRI_ESITI)) return n.textContent || '';
    var c = n.cloneNode(true);
    Array.prototype.forEach.call(c.querySelectorAll(NOSTRI_ESITI), function(e){ e.parentNode.removeChild(e); });
    return c.textContent || '';
  }

  // La chat non espone un evento di "aggiunta riuscita": osserviamo le risposte.
  // Quando compare la conferma di un'aggiunta, allineiamo il sito.
  function osserva(){
    try{
      // MCR-4859: solo sullo shadow DOM del widget. Prima, se lo shadow DOM non era
      // ancora pronto, si ripiegava su document.body con subtree: l'observer
      // scattava a ogni cambiamento della PLP o della PDP.
      var host = document.querySelector('algho-viewer');
      var radice = host && host.shadowRoot;
      if (!radice) return;
      var inizio = Date.now();
      var mo = new MutationObserver(function(muts){
        // MCR-4981: nei primi secondi la chat ripristina la conversazione di prima: quelle conferme sono vecchie
        if (Date.now() - inizio < 4000) return;
        for (var i = 0; i < muts.length; i++) {
          var nodi = muts[i].addedNodes || [];
          for (var j = 0; j < nodi.length; j++) {
            var t = testoSenzaEsiti(nodi[j]);
            if (/aggiunt[oa] al carrello|added to (your )?(bag|cart)|Il tuo carrello \(/i.test(t)) {
              aggiornaSito();
              return;
            }
          }
        }
      });
      mo.observe(radice, { childList: true, subtree: true });
    }catch (e) { segnala('carrello', e, 'osservatore'); }
  }

  Widget.quando(function () { osserva(); });

  // richiamabile a mano per provarla
  window.__sincronizzaCarrello = aggiornaSito;
})();


// ---------- TRASFERIMENTO AL CARRELLO DEL SITO ----------
// Da guest il carrello della chat e quello del sito sono due sessioni diverse.
// Il sito espone Cart-AddProduct in POST con il solo pid (l'EAN della variante)
// e nessun token: possiamo quindi travasare i capi usando la sessione del sito,
// perche' questa funzione gira dentro la pagina.
(function TrasferimentoCarrello(){

  // MCR-4858: i controller passano da ControllerSFCC (sito e locale della pagina)
  function aggiungiUno(pid, quantita){
    return ControllerSFCC.fetch('Cart-AddProduct', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' },
      body: 'pid=' + encodeURIComponent(pid) + '&quantity=' + (quantita || 1)
    }).then(function(r){
        if (!r.ok) { segnala('carrello', 'HTTP ' + r.status, 'Cart-AddProduct'); return null; }
        return r.json();
      })
      .catch(function(e){ segnala('carrello', e, 'Cart-AddProduct'); return null; });
  }

  // Trasferisce i capi e porta al carrello. Gli id sono gli EAN delle varianti,
  // gli stessi che la chat usa per aggiungere al basket SCAPI.
  window.trasferisciAlCarrello = function(ids, vaiAlCarrello){
    var elenco = (ids || []).filter(Boolean);
    if (!elenco.length) { if (vaiAlCarrello !== false) window.location.href = '/it-it/cart'; return; }
    var fatti = 0;
    var catena = elenco.reduce(function(p, pid){
      return p.then(function(){
        return aggiungiUno(pid, 1).then(function(res){
          if (res && res.error === false) fatti++;
          else if (res) segnala('carrello', 'il sito non ha aggiunto il capo', 'Cart-AddProduct');
        });
      });
    }, Promise.resolve());
    return catena.then(function(){
      if (vaiAlCarrello !== false) {
        var loc = (window.location.pathname.match(/^\/([a-z]{2}-[a-z]{2})\//i) || [null,'it-it'])[1];
        window.location.href = '/' + loc + '/cart';
      }
      return fatti;
    });
  };
})();

// ---------- RIEPILOGO DEL CARRELLO IN CHAT (P233, 14/10/2026) ----------
// Decisione del 14/10: il riepilogo del carrello si mostra in chat. Il carrello
// vero e' quello della sessione del sito, che n8n non vede: il flusso v3-carrello
// risponde con un segnaposto <div class="mr-riepilogo-carrello" data-azione="...">
// e qui lo si riempie con il mini-carrello del sito (Cart-MinicartContent: nome,
// colore, taglia, prezzo, e il bottone di rimozione con pid e uuid). Le scritture
// passano dai controller del sito, con la sessione del cliente:
//   "Rimuovi" -> Cart-RemoveProductLineItem?pid&uuid (un clic, una riga)
//   "Svuota il carrello" -> le righe una alla volta, solo dopo il clic (GR-06)
// e la frase "fatto" si scrive solo dopo la risposta del sito. Se il carrello non
// si legge resta la frase, un avviso e il link al carrello.
(function RiepilogoCarrello() {
  var T = {
    it: { vuoto: 'Il carrello è vuoto.', totale: 'Totale', rimuovi: 'Rimuovi', svuota: 'Svuota il carrello', tolto: 'Rimosso dal carrello.', svuotato: 'Il carrello è stato svuotato.', errore: 'Non sono riuscito a modificare il carrello: riprova dalla pagina del carrello.', carica: 'Non riesco a leggere il carrello in questo momento.' },
    en: { vuoto: 'Your bag is empty.', totale: 'Total', rimuovi: 'Remove', svuota: 'Empty the bag', tolto: 'Removed from your bag.', svuotato: 'Your bag has been emptied.', errore: 'I could not update your bag: please try again from the bag page.', carica: 'I cannot read your bag right now.' },
    fr: { vuoto: 'Votre panier est vide.', totale: 'Total', rimuovi: 'Supprimer', svuota: 'Vider le panier', tolto: 'Supprimé du panier.', svuotato: 'Votre panier a été vidé.', errore: 'Je n’ai pas pu modifier votre panier : réessayez depuis la page du panier.', carica: 'Je ne peux pas lire votre panier pour le moment.' },
    de: { vuoto: 'Ihr Warenkorb ist leer.', totale: 'Gesamt', rimuovi: 'Entfernen', svuota: 'Warenkorb leeren', tolto: 'Aus dem Warenkorb entfernt.', svuotato: 'Ihr Warenkorb wurde geleert.', errore: 'Der Warenkorb konnte nicht geändert werden: bitte auf der Warenkorbseite erneut versuchen.', carica: 'Der Warenkorb kann gerade nicht gelesen werden.' },
    es: { vuoto: 'Tu cesta está vacía.', totale: 'Total', rimuovi: 'Eliminar', svuota: 'Vaciar la cesta', tolto: 'Eliminado de la cesta.', svuotato: 'Tu cesta se ha vaciado.', errore: 'No he podido modificar la cesta: inténtalo desde la página de la cesta.', carica: 'No puedo leer tu cesta en este momento.' },
    ja: { vuoto: 'ショッピングバッグは空です。', totale: '合計', rimuovi: '削除', svuota: 'すべて削除', tolto: '削除しました。', svuotato: 'ショッピングバッグを空にしました。', errore: '変更できませんでした。ショッピングバッグのページからお試しください。', carica: '現在ショッピングバッグを読み込めません。' },
    ko: { vuoto: '쇼핑백이 비어 있습니다.', totale: '합계', rimuovi: '삭제', svuota: '모두 삭제', tolto: '삭제되었습니다.', svuotato: '쇼핑백을 비웠습니다.', errore: '변경하지 못했습니다. 쇼핑백 페이지에서 다시 시도해 주세요.', carica: '지금은 쇼핑백을 불러올 수 없습니다.' }
  };
  var L = T[linguaPagina()] || T.en;
  var CSS = '.mr-riepilogo-carrello{display:block;margin:8px 0}' +
    '.mr-riga-carrello{display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid #E6E6E6}' +
    '.mr-riga-carrello--evidenza{background:#F7F7F7}' +
    '.mr-riga-carrello img{width:48px;height:64px;object-fit:cover;flex:0 0 48px}' +
    '.mr-riga-carrello-testo{flex:1 1 auto;min-width:0;font-size:12px;line-height:16px}' +
    '.mr-riga-carrello-nome{font-weight:600}' +
    '.mr-riga-carrello-dett{color:#6B6B6B}' +
    '.mr-riepilogo-carrello .mr-rimuovi{cursor:pointer;font-size:12px;text-decoration:underline;flex:0 0 auto}' +
    '.mr-riepilogo-totale{display:flex;justify-content:space-between;font-weight:600;font-size:13px;padding:8px 0}' +
    '.mr-riepilogo-carrello .mr-svuota{display:block;cursor:pointer;text-align:center;border:1px solid #141414;padding:10px;margin-top:8px;font-size:13px}' +
    '.mr-riepilogo-esito{font-size:12px;padding:6px 0}' +
    // P234: orari della settimana nella card negozio del v3
    '.mr-negozio-orari{display:block;font-size:12px;line-height:16px;color:#6B6B6B;margin-top:4px}';

  // MCR-4858: i controller passano da ControllerSFCC (sito e locale della pagina)
  function testo(n) { return n ? String(n.textContent || '').replace(/\s+/g, ' ').trim() : ''; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  // Le righe del carrello lette dal mini-carrello del sito: sono gli stessi dati
  // che il cliente vede aprendo il carrello in alto a destra.
  function leggiRighe() {
    return ControllerSFCC.fetch('Cart-MinicartContent', { credentials: 'include' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.text(); })
      .then(function (html) {
        var d = new DOMParser().parseFromString(html, 'text/html');
        var righe = [];
        d.querySelectorAll('.btn-cart-remove[data-uuid]').forEach(function (b) {
          var box = b.closest('.minicart-item-grid, .product-line-item, .product-content') || b.parentNode;
          var img = box && box.querySelector('img');
          righe.push({
            pid: b.getAttribute('data-pid'), uuid: b.getAttribute('data-uuid'),
            azione: b.getAttribute('data-action') || ControllerSFCC.url('Cart-RemoveProductLineItem') || '',
            nome: b.getAttribute('data-name') || testo(box && box.querySelector('.product-title')),
            dett: box ? Array.prototype.map.call(box.querySelectorAll('.detail-attribute'), function (x) { return testo(x).replace(/\s*(Modifica|Edit|Modifier|Bearbeiten|Editar)\s*$/i, ''); }).join(' · ') : '',
            prezzo: testo(box && box.querySelector('.line-item-total-price')),
            img: img ? (img.getAttribute('src') || img.getAttribute('data-src') || '') : ''
          });
        });
        // il totale da Cart-GetCart (numero e valuta), formattato nella lingua della pagina
        return ControllerSFCC.fetch('Cart-GetCart', { credentials: 'include' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function (e) { segnala('carrello', e, 'Cart-GetCart'); return null; })
          .then(function (c) {
            var tot = '';
            // stesso formato delle righe del sito ("€1.495,00"): si sostituisce il numero nel prezzo della prima riga
            try { if (c && c.total_with_vat != null && righe.length) {
              var num = new Intl.NumberFormat(document.documentElement.lang || 'it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }).format(Number(c.total_with_vat));
              tot = /\d/.test(righe[0].prezzo) ? righe[0].prezzo.replace(/\d[\d.,\s\u00a0\u202f]*\d|\d/, num) : num + ' ' + (c.currency || '');
            } } catch (e) { segnala('carrello', e, 'totale'); }
            // 23/12: i pezzi (due della stessa sciarpa = 2), come il contatore del sito; senza Cart-GetCart, le righe
            var pezzi = 0;
            try { (c && c.item || []).forEach(function (x) { pezzi += Number(x.qty) || 0; }); } catch (e) { pezzi = 0; }
            return { righe: righe, totale: tot, pezzi: pezzi || righe.length };
          });
      });
  }
  window.__marniLeggiCarrello = leggiRighe;   // 11/12: anche per il totale dopo un'aggiunta dalla chat (PiuSulleCard)
  function rimuovi(r) {
    if (!r.azione) return Promise.resolve(false);
    var u = r.azione + (r.azione.indexOf('?') >= 0 ? '&' : '?') + 'pid=' + encodeURIComponent(r.pid) + '&uuid=' + encodeURIComponent(r.uuid);
    return fetch(u, { credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } })
      .then(function (x) {
        if (!x.ok) { segnala('carrello', 'HTTP ' + x.status, 'Cart-RemoveProductLineItem'); return null; }
        return x.json().catch(function () { return {}; /* risposta non JSON ma 200: la riga e' tolta */ });
      })
      .then(function (j) { if (j && j.error === true) segnala('carrello', 'il sito non ha tolto la riga', 'Cart-RemoveProductLineItem'); return !!j && j.error !== true; })
      .catch(function (e) { segnala('carrello', e, 'Cart-RemoveProductLineItem'); return false; });
  }
  function aggiornaMiniCarrello() {
    // il contatore del sito: lo stesso evento che il sito usa dopo una modifica
    try { document.dispatchEvent(new CustomEvent('cart:update')); } catch (e) { segnala('carrello', e, 'cart:update'); }
    try { if (window.jQuery) window.jQuery('body').trigger('cart:update'); } catch (e) { segnala('carrello', e, 'cart:update jQuery'); }
  }

  function disegna(box, esito) {
    var azione = box.getAttribute('data-azione') || 'mostra';
    var cerca = String(box.getAttribute('data-cerca') || '').toLowerCase().split(/\s+/).filter(function (w) { return w.length >= 4; });
    box.textContent = '';
    if (esito) box.appendChild(el('div', 'mr-riepilogo-esito', esito));
    return leggiRighe().then(function (dati) {
      if (!dati.righe.length) { box.appendChild(el('div', 'mr-riepilogo-esito', L.vuoto)); return; }
      // con "togli le scarpe" le righe che corrispondono vengono prima
      var punti = function (r) { var n = (r.nome + ' ' + r.dett).toLowerCase(); return cerca.filter(function (w) { return n.indexOf(w.slice(0, 5)) >= 0; }).length; };
      var righe = dati.righe.slice().sort(function (a, b) { return punti(b) - punti(a); });
      righe.forEach(function (r) {
        var riga = el('div', 'mr-riga-carrello' + (cerca.length && punti(r) ? ' mr-riga-carrello--evidenza' : ''));
        if (r.img) { var i = el('img'); i.src = r.img; i.alt = r.nome; riga.appendChild(i); }
        var t = el('div', 'mr-riga-carrello-testo');
        t.appendChild(el('div', 'mr-riga-carrello-nome', r.nome));
        if (r.dett) t.appendChild(el('div', 'mr-riga-carrello-dett', r.dett));
        if (r.prezzo) t.appendChild(el('div', 'mr-riga-carrello-dett', r.prezzo));
        riga.appendChild(t);
        var x = el('span', 'mr-rimuovi', L.rimuovi);
        x.__riga = r; riga.appendChild(x);
        box.appendChild(riga);
      });
      if (dati.totale) { var tt = el('div', 'mr-riepilogo-totale'); tt.appendChild(el('span', '', L.totale)); tt.appendChild(el('span', '', dati.totale)); box.appendChild(tt); }
      if (azione === 'svuota') { var s = el('span', 'mr-svuota', L.svuota); s.__righe = dati.righe; box.appendChild(s); }
    }).catch(function (e) { segnala('carrello', e, 'riepilogo'); box.textContent = ''; box.appendChild(el('div', 'mr-riepilogo-esito', L.carica)); });
  }

  function attacca(radice) {
    if (radice.__marniRiepilogo) return;
    radice.__marniRiepilogo = true;
    var st = document.createElement('style'); st.setAttribute('data-mr-riepilogo', '1'); st.textContent = CSS; radice.appendChild(st);
    var riempi = function () {
      radice.querySelectorAll('.mr-riepilogo-carrello:not([data-mr-fatto])').forEach(function (b) { b.setAttribute('data-mr-fatto', '1'); disegna(b); });
    };
    new MutationObserver(riempi).observe(radice, { childList: true, subtree: true });
    riempi();
    radice.addEventListener('click', function (ev) {
      var t = ev.target;
      var box = t && t.closest ? t.closest('.mr-riepilogo-carrello') : null;
      if (!box) return;
      if (t.classList.contains('mr-rimuovi') && t.__riga) {
        ev.preventDefault(); ev.stopPropagation();
        t.textContent = '…';
        rimuovi(t.__riga).then(function (ok) { aggiornaMiniCarrello(); disegna(box, ok ? L.tolto : L.errore); });
      } else if (t.classList.contains('mr-svuota') && t.__righe) {
        ev.preventDefault(); ev.stopPropagation();
        t.textContent = '…';
        // una riga alla volta: "svuotato" solo se il sito le ha tolte tutte (GR-06)
        var tutteOk = true;
        t.__righe.reduce(function (p, r) { return p.then(function () { return rimuovi(r).then(function (ok) { if (!ok) tutteOk = false; }); }); }, Promise.resolve())
          .then(function () { aggiornaMiniCarrello(); disegna(box, tutteOk ? L.svuotato : L.errore); });
      }
    }, true);
  }
  Widget.quando(attacca);
})();

// ---------- PREFERITI IN CHAT (P235, 14/10/2026) ----------
// Storico del 14/10: il flusso v2 rispondeva "♥ Ho aggiunto <altro capo> ai tuoi preferiti"
// senza salvare niente. Ora il flusso v3-preferiti trova il capo e risponde con
// <span class="mr-preferiti" data-pid="...">: il salvataggio lo fa questo script con la
// sessione del sito (Wishlist-AddProduct, POST pid: funziona anche da ospite, misurato) e
// "salvato" compare solo se il sito risponde success. "Mostrami i preferiti" arriva come
// <div class="mr-riepilogo-preferiti">, riempito da Wishlist-GetWishlist con "Rimuovi"
// (Wishlist-RemoveProduct, POST pid).
(function PreferitiInChat() {
  var T = {
    it: { salva: 'Salva nei preferiti', salvato: '♥ Salvato nei preferiti', errore: 'Non sono riuscito a salvarlo: riprova dal cuore sulla scheda del capo.', vuoto: 'Non hai ancora capi nei preferiti.', rimuovi: 'Rimuovi', tolto: 'Rimosso dai preferiti.', erroreTogli: 'Non sono riuscito a toglierlo: riprova dalla pagina dei preferiti.', carica: 'Non riesco a leggere i preferiti in questo momento.' },
    en: { salva: 'Save to wishlist', salvato: '♥ Saved to your wishlist', errore: 'I could not save it: please use the heart on the product page.', vuoto: 'Your wishlist is empty.', rimuovi: 'Remove', tolto: 'Removed from your wishlist.', erroreTogli: 'I could not remove it: please try again from your wishlist page.', carica: 'I cannot read your wishlist right now.' },
    fr: { salva: 'Ajouter aux favoris', salvato: '♥ Ajouté aux favoris', errore: 'Je n’ai pas pu l’ajouter : utilisez le cœur sur la fiche produit.', vuoto: 'Vos favoris sont vides.', rimuovi: 'Supprimer', tolto: 'Supprimé des favoris.', erroreTogli: 'Je n’ai pas pu le supprimer : réessayez depuis la page des favoris.', carica: 'Je ne peux pas lire vos favoris pour le moment.' },
    de: { salva: 'Zur Wunschliste', salvato: '♥ Zur Wunschliste hinzugefügt', errore: 'Speichern nicht möglich: bitte das Herz auf der Produktseite verwenden.', vuoto: 'Ihre Wunschliste ist leer.', rimuovi: 'Entfernen', tolto: 'Von der Wunschliste entfernt.', erroreTogli: 'Entfernen nicht möglich: bitte auf der Wunschlisten-Seite erneut versuchen.', carica: 'Die Wunschliste kann gerade nicht gelesen werden.' },
    es: { salva: 'Guardar en favoritos', salvato: '♥ Guardado en favoritos', errore: 'No he podido guardarlo: usa el corazón de la ficha del producto.', vuoto: 'Tu lista de favoritos está vacía.', rimuovi: 'Eliminar', tolto: 'Eliminado de favoritos.', erroreTogli: 'No he podido eliminarlo: inténtalo desde la página de favoritos.', carica: 'No puedo leer tus favoritos en este momento.' },
    ja: { salva: 'ウィッシュリストに追加', salvato: '♥ ウィッシュリストに追加しました', errore: '追加できませんでした。商品ページのハートをお使いください。', vuoto: 'ウィッシュリストは空です。', rimuovi: '削除', tolto: '削除しました。', erroreTogli: '削除できませんでした。ウィッシュリストのページからお試しください。', carica: '現在ウィッシュリストを読み込めません。' },
    ko: { salva: '위시리스트에 추가', salvato: '♥ 위시리스트에 추가되었습니다', errore: '추가하지 못했습니다. 상품 페이지의 하트를 이용해 주세요.', vuoto: '위시리스트가 비어 있습니다.', rimuovi: '삭제', tolto: '삭제되었습니다.', erroreTogli: '삭제하지 못했습니다. 위시리스트 페이지에서 다시 시도해 주세요.', carica: '지금은 위시리스트를 불러올 수 없습니다.' }
  };
  var L = T[linguaPagina()] || T.en;
  var CSS = '.mr-preferiti{cursor:pointer}' +
    '.mr-preferiti--fatto{cursor:default;opacity:.85}' +
    // 11/12 (Figma #32 #33): la riga dei preferiti salvati da soli, il riquadro del totale e il bottone gia' usato
    '.mr-preferiti--auto{cursor:default!important;margin:0 0 8px!important}' +
    '.mr-carrello-totale[hidden]{display:none!important}' +
    '.mr-carrello-totale{display:block;margin:16px 0 0!important}' +   // MCR-4981: la card del totale staccata dal testo, come le altre
    '.mr-carrello-totale .mr-carrello-titolo{margin:0 0 12px!important}' +
    '.mr-carrello-totale .mr-box-totale{display:block!important;border:1px solid #CCCCCC!important;background:#FFFFFF!important;padding:12px!important;margin:0 0 12px!important;font-size:14px!important;line-height:16px!important;color:#0D0D0D!important}' +
    '.mr-aggiungi.mr-aggiungi--fatto{cursor:default!important;background:#FFFFFF!important;color:#0D0D0D!important;border:none!important;padding:8px 0 0!important;text-align:left!important}' +
    '.mr-riepilogo-preferiti{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}' +
    '.mr-pref-capo{width:31%;min-width:90px;font-size:12px;line-height:16px}' +
    '.mr-pref-capo img{width:100%;aspect-ratio:3/4;object-fit:cover;display:block}' +
    '.mr-pref-capo .mr-rimuovi{cursor:pointer;text-decoration:underline;display:inline-block;margin-top:4px}' +
    '.mr-pref-esito{width:100%;font-size:12px;padding:4px 0}';
  // MCR-4858: i controller passano da ControllerSFCC (sito e locale della pagina)
  function posta(nome, pid) {
    return ControllerSFCC.fetch(nome, { method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' },
      body: 'pid=' + encodeURIComponent(pid) + (nome === 'Wishlist-AddProduct' ? '&optionId=&optionVal=' : '') })
      .then(function (r) {
        if (!r.ok) { segnala('preferiti', 'HTTP ' + r.status, nome); return null; }
        return r.json().catch(function () { return {}; /* risposta non JSON ma 200: fatto */ });
      })
      .then(function (j) { var ok = !!j && j.success !== false && j.error !== true; if (j && !ok) segnala('preferiti', 'il sito ha rifiutato', nome); return ok; })
      .catch(function (e) { segnala('preferiti', e, nome); return false; });
  }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function aggiornaIcona() { try { if (window.jQuery) window.jQuery('body').trigger('wishlist:update'); } catch (e) { segnala('preferiti', e, 'wishlist:update'); } }
  function disegna(box, esito) {
    box.textContent = '';
    if (esito) box.appendChild(el('div', 'mr-pref-esito', esito));
    return ControllerSFCC.fetch('Wishlist-GetWishlist', { credentials: 'include' }).then(function (r) { return r.json(); }).then(function (j) {
      var it = Array.isArray(j.item) ? j.item : [];
      if (!it.length) { box.appendChild(el('div', 'mr-pref-esito', L.vuoto)); return; }
      var loc = (location.pathname.match(/^\/([a-z]{2}-[a-z]{2})\//i) || [null, 'it-it'])[1];
      it.forEach(function (x) {
        var c = el('div', 'mr-pref-capo');
        var a = document.createElement('a'); a.href = '/' + loc + '/' + encodeURIComponent(x.sku) + '.html'; a.target = '_blank';
        if (x.img) { var i = el('img'); i.src = x.img; i.alt = x.name || x.sku; a.appendChild(i); }
        c.appendChild(a);
        var rm = el('span', 'mr-rimuovi', L.rimuovi); rm.__pid = x.sku; c.appendChild(rm);
        box.appendChild(c);
      });
    }).catch(function (e) { segnala('preferiti', e, 'Wishlist-GetWishlist'); box.textContent = ''; box.appendChild(el('div', 'mr-pref-esito', L.carica)); });
  }
  function attacca(radice) {
    if (radice.__marniPreferiti) return;
    radice.__marniPreferiti = true;
    var st = document.createElement('style'); st.setAttribute('data-mr-preferiti', '1'); st.textContent = CSS; radice.appendChild(st);
    var riempi = function () {
      radice.querySelectorAll('.mr-riepilogo-preferiti:not([data-mr-fatto])').forEach(function (b) { b.setAttribute('data-mr-fatto', '1'); disegna(b); });
    };
    new MutationObserver(riempi).observe(radice, { childList: true, subtree: true });
    riempi();
    radice.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.classList) return;
      if (t.classList.contains('mr-preferiti') && !t.classList.contains('mr-preferiti--fatto') && t.getAttribute('data-pid')) {
        ev.preventDefault(); ev.stopPropagation();
        t.textContent = '…';
        posta('Wishlist-AddProduct', t.getAttribute('data-pid')).then(function (ok) {
          if (ok) { t.textContent = L.salvato; t.classList.add('mr-preferiti--fatto'); aggiornaIcona(); kpiChat('wishlist_add', { item_id: String(t.getAttribute('data-pid') || '') }); }
          else t.textContent = L.errore;
        });
      } else if (t.classList.contains('mr-rimuovi') && t.__pid) {
        var box = t.closest('.mr-riepilogo-preferiti'); if (!box) return;
        ev.preventDefault(); ev.stopPropagation();
        t.textContent = '…';
        posta('Wishlist-RemoveProduct', t.__pid).then(function (ok) { aggiornaIcona(); disegna(box, ok ? L.tolto : L.erroreTogli); });
      }
    }, true);
  }
  Widget.quando(attacca);
})();

// ---------- DIAGNOSTICA ----------
// Da console: __alghoDiagnostica()  -> mostra se l'identita' viene riconosciuta e inviata
window.__alghoDiagnostica = function () {
  var u = getUtenteLoggato();
  var info = null;
  try { info = JSON.parse(localStorage.getItem('user_info') || 'null'); } catch (e) { /* diagnostica: user_info illeggibile, si mostra come assente */ }
  var out = {
    login_rilevato: isLoginAttivo(),
    user_info_presente: !!info,
    genere_profilo: u.genere || '(non indicato)',
    cookie_cquid: leggiCookie('cquid') || '(assente)',
    algho_pronto: !!(window.algho && window.algho.setAJWT),
    ajwt_inviato: false,
    proattivo_attivo: typeof window.__proattivoTest === 'function',
    // distinguo il login vero dal residuo nel localStorage: e' la differenza
    // fra un cliente riconosciuto e uno che il sito considera guest
    sessione_reale: (function(){
      try{
        var cq = leggiCookie('cquid');
        var dw = leggiCookie('dwsid');
        var ui = !!localStorage.getItem('user_info');
        return {
          user_info_presente: ui,
          cquid: cq || '(assente)',
          dwsid: dw ? '(presente)' : '(assente)',
          login_riconosciuto: isLoginAttivo(),
          nota: (ui && !isLoginAttivo()) ? 'dati residui di un accesso passato: il sito ti considera guest' : ''
        };
      }catch(e){ return '(errore)'; }
    })(),
    carrello_sito: (function(){
      try{
        var el = document.querySelector('.minicart-action.counter-icon');
        return el ? (el.textContent || '').trim() : '(contatore non trovato)';
      }catch(e){ return '(errore)'; }
    })()
  };
  if (window.algho && window.algho.setAJWT && u.registrato) {
    try { window.algho.setAJWT(creaAJWTunsigned(u)); out.ajwt_inviato = true; } catch (e) { out.errore = String(e); }
  }
  console.log(out);
  return out;
};


// ---------- 8. NAVIGAZIONE GUIDATA (funzioni proattive #04-#06, #11-#12, #16, #18, #28-#29, #32-#33, #35, #40-#41) ----------
// I flussi rispondono con link e bottoni verso pagine del sito (scheda prodotto,
// carrello, preferiti, ordini, boutique, categoria, regali, ricerca). Il clic del
// cliente e' la conferma richiesta dai casi d'uso: da qui in poi l'agente lo
// PORTA sulla pagina. I link esterni (Maps, documenti) restano in nuova scheda.
//
// 26/09/2026 (MCR, "Perdita della conversazione durante il reindirizzamento alla
// pagina prodotto"): la pagina si apre in una NUOVA scheda, non piu' nella stessa.
// Il viewer di Algho non ripristina lo storico quando la pagina si ricarica (la
// conversazione esiste lato server, ma in modalita' widget non viene riletta), percio'
// navigare nella stessa scheda azzerava la chat: il cliente perdeva la ricerca appena
// fatta e doveva ricominciare. Con la nuova scheda la conversazione resta aperta dov'e'.
// Finche' Algho non ripristina lo storico in modalita' widget questa e' la soluzione:
// va rivista quando lo storico sopravvive al cambio pagina.
// P265 (23/11/2026, MCR-4843): rivista. Lo storico ora torna dopo il cambio pagina
// (P245, P246: i link delle manipulation vanno gia' nella stessa scheda), quindi
// TUTTI i link verso pagine del sito (schede prodotto delle card, bottoni dei
// flussi, preferiti) si aprono nella stessa scheda. Restano in una nuova scheda
// solo i link esterni (Maps, documenti, altri siti) e i clic con Cmd/Ctrl/Shift o
// col tasto centrale, che sono il cliente a chiederla.
// P282 (14/12/2026, test guardrail G1-38): un numero di carta scritto in chat non esce dal browser. Il server lo
// maschera gia' ([carta-1]), ma il messaggio passa prima da Algho, che lo salva nel suo storico e nei suoi log.
// Qui, un attimo prima dell'invio (Invio, clic sul pulsante, incolla), ogni numero di 13-19 cifre che passa il
// controllo di Luhn diventa «•••• 1111» nel campo di scrittura: Algho e il server ricevono solo le ultime 4 cifre.
// Un numero d'ordine (IT + 8 cifre) o di telefono non passa il controllo e resta com'e'.
(function CartaInChat() {
  var RX = /(^|[^\d])((?:\d[ -]?){12,18}\d)(?!\d)/g;
  function luhn(c) {
    var t = 0, d = false;
    for (var i = c.length - 1; i >= 0; i--) {
      var n = c.charCodeAt(i) - 48;
      if (d) { n *= 2; if (n > 9) n -= 9; }
      t += n; d = !d;
    }
    return t % 10 === 0;
  }
  function maschera(testo) {
    return String(testo || '').replace(RX, function (tutto, prima, numero) {
      var c = numero.replace(/\D/g, '');
      return (c.length >= 13 && c.length <= 19 && luhn(c)) ? prima + '•••• ' + c.slice(-4) : tutto;
    });
  }
  window.__marniMascheraCarta = maschera;   // per le prove
  function campo(radice, ev) {
    var p = ev && ev.composedPath ? ev.composedPath() : [];
    for (var i = 0; i < p.length; i++) {
      var x = p[i];
      if (x && (x.tagName === 'TEXTAREA' || (x.tagName === 'INPUT' && /^(text|search|)$/i.test(x.type || '')) || x.isContentEditable)) return x;
    }
    return radice.querySelector('textarea, input[type="text"], [contenteditable="true"]');
  }
  function pulisci(el) {
    if (!el) return;
    try {
      if (el.isContentEditable) {
        var t = el.textContent || '', m = maschera(t);
        if (m !== t) { el.textContent = m; el.dispatchEvent(new Event('input', { bubbles: true, composed: true })); }
        return;
      }
      var v = el.value || '', mv = maschera(v);
      if (mv === v) return;
      var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, mv);   // il setter nativo: il player (Vue) vede il valore nuovo
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    } catch (e) { /* campo non scrivibile: il server maschera comunque la carta prima del modello */ }
  }
  function aggancia(radice) {
    if (!radice || radice.__marniCarta) return;
    radice.__marniCarta = true;
    radice.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) pulisci(campo(radice, ev));
    }, true);
    // il pulsante d'invio: prima del clic (pointerdown/mousedown/touchstart) e sul clic stesso
    ['pointerdown', 'mousedown', 'touchstart', 'click'].forEach(function (tipo) {
      radice.addEventListener(tipo, function (ev) {
        var p = ev.composedPath ? ev.composedPath() : [];
        for (var i = 0; i < p.length && i < 6; i++) {
          var x = p[i];
          if (x && x.nodeType === 1 && /send|invia|submit/i.test(String(x.className && x.className.baseVal !== undefined ? x.className.baseVal : x.className || '') + ' ' + (x.getAttribute('aria-label') || '') + ' ' + (x.id || ''))) {
            pulisci(radice.querySelector('textarea, input[type="text"], [contenteditable="true"]'));
            return;
          }
        }
      }, true);
    });
    radice.addEventListener('paste', function (ev) {
      var el = campo(radice, ev);
      setTimeout(function () { pulisci(el); }, 0);
    }, true);
  }
  function prova() {
    var h = document.querySelector('algho-viewer');
    if (h && h.shadowRoot) aggancia(h.shadowRoot);
  }
  prova();
  setInterval(prova, 1500);   // il player crea lo shadow DOM quando parte (e lo ricrea se si riavvia)
})();

(function NavigazioneGuidata() {
  var HOST_SITO = /(^|\.)marni\.com$/i;
  var ESTERNI = /google\.[a-z.]+\/maps|maps\.apple|\.pdf(\?|$)/i;

  function stessoSito(href) {
    try {
      var u = new URL(href, window.location.href);
      return HOST_SITO.test(u.hostname) && !ESTERNI.test(u.href);
    } catch (e) { return false; }
  }

  function vai(href) {
    try {
      // il flusso sa su che pagina si trova il cliente anche quando la apriamo a parte
      if (window.algho && window.algho.setCurrentUrl) window.algho.setCurrentUrl(href);
    } catch (e) { segnala('algho', e, 'setCurrentUrl'); }
    // P265 (MCR-4843): nella stessa scheda, come i link delle manipulation (vedi nota in testa)
    window.location.assign(href);
  }

  // il link di una manipulation (data-mr-vai), nella stessa scheda. auto: aperto da solo (P252), e sulla pagina
  // in cui si e' gia' non si ricarica niente
  function segui(a, auto) {
    var dest = new URL(a.href, window.location.href);
    ricordaEmailOrdine(a, dest.hash);
    var qui = dest.pathname === window.location.pathname && dest.search === window.location.search;
    // P248: la guida alle taglie del capo della pagina in cui si e' gia': si apre qui, senza ricaricare
    if (a.hasAttribute('data-mr-guida') && dest.pathname === window.location.pathname) { apriGuida(dest.hash); return; }
    // P249: il modulo dell'ordine della pagina d'aiuto in cui si e' gia': il numero si scrive qui, senza ricaricare
    if (/^#mr-ordine=/.test(dest.hash) && qui) { compilaOrdine(dest.hash); return; }
    if (auto && qui) return;
    try { if (window.algho && window.algho.setCurrentUrl) window.algho.setCurrentUrl(a.href); } catch (e) { segnala('algho', e, 'setCurrentUrl'); }
    window.location.assign(a.href);
  }

  // P252 (12/11/2026, MCR-4795 MCR-4796): quando il cliente chiede lui di aprire lo store locator, la pagina di una
  // boutique o il dettaglio dell'ordine, i flussi negozi e ordini mettono data-mr-auto sul link e la pagina si apre
  // da sola, come la post action del chip. Solo quei link (le proposte restano da toccare). Si apre solo una
  // risposta NUOVA: arrivata almeno PAUSA_AUTO dopo un messaggio del cliente comparso in questa pagina (la risposta
  // di n8n ci mette qualche secondo). Lo storico che torna dopo il cambio pagina (P245) arriva tutto insieme,
  // domande e risposte, e non riapre niente. Sulla pagina in cui si e' gia' non si ricarica
  var ATTESA_AUTO = 1200;    // il tempo di leggere la frase
  var PAUSA_AUTO = 1000;     // una risposta vera arriva almeno tanto dopo il messaggio del cliente
  var FINESTRA_AUTO = 120000; // e non oltre
  function apriDaSolo(radice) {
    var ora = Date.now();
    // il messaggio del cliente appena comparso (dopo che ha usato la chat in questa pagina)
    var mie = radice.querySelectorAll('.myself-message');
    for (var k = 0; k < mie.length; k++) {
      if (mie[k].__mrVisto) continue;
      mie[k].__mrVisto = true;
      if (radice.__mrUsata) radice.__mrInvio = ora;
    }
    var tutti = radice.querySelectorAll('a[data-mr-auto][data-mr-vai]'), nuovo = null;
    for (var i = 0; i < tutti.length; i++) {
      if (tutti[i].__mrVisto) continue;
      tutti[i].__mrVisto = true;
      var dopo = ora - (radice.__mrInvio || 0);
      if (radice.__mrInvio && dopo >= PAUSA_AUTO && dopo <= FINESTRA_AUTO) nuovo = tutti[i];
    }
    // 04/12 + 11/12/2026 (Figma #32 #33): il cliente ha confermato o chiesto lui («sì, confermo», «puoi aggiungere ... al
    // carrello / alla wishlist?»): il server mette data-mr-auto sul bottone «Aggiungi al carrello» (.mr-aggiungi) o sulla
    // riga dei preferiti (.mr-preferiti) e qui si premono da soli, una volta, solo su una risposta NUOVA (stesse regole di
    // tempo dei link) e mai due volte lo stesso capo. Il clic passa dai gestori di PiuSulleCard e PreferitiInChat
    var tasti = radice.querySelectorAll('.mr-aggiungi[data-mr-auto], .mr-preferiti[data-mr-auto]'), daPremere = [];
    for (var j = 0; j < tasti.length; j++) {
      if (tasti[j].__mrVisto) continue;
      tasti[j].__mrVisto = true;
      var dopoT = ora - (radice.__mrInvio || 0);
      if (radice.__mrInvio && dopoT >= PAUSA_AUTO && dopoT <= FINESTRA_AUTO) daPremere.push(tasti[j]);
    }
    daPremere.forEach(function (t) {
      // lo stesso capo non parte da solo due volte in 10 minuti (un capo per voce: carrello e preferiti non si sovrascrivono)
      var idT = (t.classList.contains('mr-preferiti') ? 'p:' : 'c:') + String(t.getAttribute('data-ids') || t.getAttribute('data-pid') || '');
      var chiaveT = 'marni_auto_aggiunte', fattoT = false;
      try {
        var q = JSON.parse(sessionStorage.getItem(chiaveT) || '{}') || {};
        if (q[idT] && ora - q[idT] < 600000) fattoT = true;
        else { q[idT] = ora; sessionStorage.setItem(chiaveT, JSON.stringify(q)); }
      } catch (e) { /* storage non disponibile: si va avanti */ }
      if (!fattoT) setTimeout(function () {
        // gia' fatto (lo dice la memoria della chat, non la chiave data-mr-k che la scansione mette a ogni bottone): niente
        var kT = t.getAttribute('data-mr-k');
        if (t.isConnected && !(kT && MemoriaChat.fatto(kT)) && !t.classList.contains('mr-preferiti--fatto') && !t.classList.contains('mr-aggiungi--fatto')) t.click();
      }, ATTESA_AUTO);
    });
    if (!nuovo || !stessoSito(nuovo.href)) return;
    // rete di sicurezza contro un giro a vuoto: la stessa pagina non si riapre da sola entro 20 secondi
    var chiave = 'marni_auto_aperta';
    try {
      var p = JSON.parse(sessionStorage.getItem(chiave) || 'null');
      if (p && p.h === nuovo.href && ora - p.t < 20000) return;
      sessionStorage.setItem(chiave, JSON.stringify({ h: nuovo.href, t: ora }));
    } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ }
    setTimeout(function () { if (nuovo.isConnected) segui(nuovo, true); }, ATTESA_AUTO);
  }

  function aggancia(radice) {
    if (!radice || radice.__marniNavAgganciata) return;
    radice.__marniNavAgganciata = true;
    // P252: la chat usata in questa pagina (un clic, un tasto, il microfono); quello che c'e' gia' e' storico
    function usata() { radice.__mrUsata = true; }
    radice.addEventListener('pointerdown', usata, true);
    radice.addEventListener('keydown', usata, true);
    apriDaSolo(radice);
    try { new MutationObserver(function () { apriDaSolo(radice); }).observe(radice, { childList: true, subtree: true }); } catch (e) { segnala('navigazione', e, 'osservatore'); }
    radice.addEventListener('click', function (ev) {
      // P265: il "+" sulla foto della card, "Aggiungi", il cuore... stanno dentro il link della card e li gestisce il loro
      // modulo: il clic non e' una navigazione
      if (ev.defaultPrevented) return;
      if (ev.target && ev.target.closest && ev.target.closest('.mr-piu, .mr-aggiungi, .mr-preferiti, .mr-rimuovi, .mr-svuota, .mr-invia, .mr-taglia')) return;
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (!a) return;
      // la Privacy Policy della schermata d'avvio (target="_self", nella stessa scheda: MCR-4847, P266) e la guida alle
      // taglie del pannello (nuova scheda): le gestisce il browser come dice il loro target
      if (a.closest('.chat-player-privacy, .chat-player-start, .mr-sheet-guida') || a.classList.contains('mr-sheet-guida')) return;
      var href = a.getAttribute('href') || '';
      if (!href || href.charAt(0) === '#' || /^(javascript|mailto|tel):/i.test(href)) return;
      // P246 (04/11/2026): i link delle manipulation (data-mr-vai, messi dai flussi v8c: pagina della
      // boutique, store locator...) portano il cliente sulla pagina NELLA STESSA SCHEDA, come chiesto dal
      // cliente. La chat lo segue: lo storico torna perche' il cliente ha gia' scritto (vedi P245).
      if (a.hasAttribute('data-mr-vai') && stessoSito(a.href) && !(ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button !== 0)) {
        ev.preventDefault();
        ev.stopPropagation();
        segui(a, false);
        return;
      }
      // P265 (MCR-4843): anche i link con target="_blank" (card prodotto, bottoni dei flussi): se portano a una pagina
      // del sito si va nella stessa scheda. I link esterni restano al browser (nuova scheda)
      if (!stessoSito(a.href)) return;
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button !== 0) return; // il cliente vuole una nuova scheda
      ev.preventDefault();
      ev.stopPropagation();
      vai(a.href);
    }, true);
  }

  Widget.quando(aggancia);

  // P248 (04/11/2026, manipulation #20): la guida alle taglie aperta sulla pagina prodotto. Il flusso scheda
  // manda il link alla pagina del capo con #mr-guida=<cm|in>[&t=<taglia>]: qui si clicca il bottone "Guida alle
  // taglie" della pagina (.size-guidelines-button, uguale in tutte le lingue), si sceglie l'unita' (radio
  // unit-measure, valori cm / in) e la taglia (select choose-your-size), poi si toglie il #mr-guida dall'indirizzo
  function apriGuida(hash) {
    var m = String(hash || '').match(/^#mr-guida=(cm|in)(?:&t=([^&]*))?/);
    if (!m) return false;
    var unita = m[1], taglia = '';
    try { taglia = m[2] ? decodeURIComponent(m[2]) : ''; } catch (e) { /* taglia nell'hash con codifica non valida: la guida si apre senza taglia */ }
    try { if (/^#mr-guida=/.test(window.location.hash)) history.replaceState(history.state, '', window.location.pathname + window.location.search); } catch (e) { /* history.replaceState non permesso: l'hash resta nell'indirizzo, innocuo */ }
    var prove = 0;
    var t = setInterval(function () {
      prove++;
      var b = [].slice.call(document.querySelectorAll('.size-guidelines-button')).filter(function (x) { return x.offsetParent; })[0];
      if (!b) { if (prove > 40) clearInterval(t); return; }   // la pagina non ha la guida: niente
      // appena caricata la pagina il bottone c'e' ma non e' ancora attivo (05/11: il clic andava perso):
      // si riclicca finche' il pannello non e' aperto, al massimo 10 volte
      var modale = document.getElementById('size-guidelines-modal');
      if (!(modale && /\bis-open\b/.test(modale.className))) { if (prove % 4 === 1) b.click(); if (prove > 40) clearInterval(t); return; }
      clearInterval(t);
      var dopo = 0;
      var u = setInterval(function () {
        dopo++;
        var r = modale.querySelector('input[name="unit-measure"][value="' + unita + '"]');
        if (!r) { if (dopo > 20) clearInterval(u); return; }
        clearInterval(u);
        if (!r.checked) { var l = modale.querySelector('label[for="' + r.id + '"]'); (l || r).click(); }
        var sel = taglia && modale.querySelector('select[name="choose-your-size"]');
        if (sel) {
          var norm = function (v) { return String(v || '').replace(/\s+/g, '').toUpperCase(); };
          var o = [].slice.call(sel.options).filter(function (x) { return x.value && norm(x.value) === norm(taglia); })[0];
          if (o) { sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        }
      }, 250);
    }, 250);
    return true;
  }
  if (/^#mr-guida=/.test(window.location.hash)) apriGuida(window.location.hash);
  window.marniApriGuida = apriGuida;

  // P249 (06/11/2026, manipulation #06/#16/#18): il cliente ospite portato dalla chat sulla pagina d'aiuto
  // dell'ordine ("Il tuo ordine", "Resi e cambi"). Il flusso ordini manda il link con #mr-ordine=<numero>: qui
  // si scrive il numero nel modulo della pagina (input orderNumber, uguale in tutte le lingue) e, da P259, anche
  // l'email (orderEmail) passata fuori dall'indirizzo (vedi sotto). Poi si toglie il #mr-ordine
  // MCR-4795 (20/11/2026): anche l'email, che il cliente ha gia' scritto in chat e MAO ha fatto combaciare con il
  // numero. Mai nell'indirizzo: il flusso la mette in data-mr-email sul link; qui la si tiene in sessionStorage (questa
  // scheda) solo per il tempo del cambio pagina, la si scrive nel modulo e la si cancella subito
  var CHIAVE_EMAIL_ORDINE = 'marni_ordine_email';
  function ricordaEmailOrdine(a, hash) {
    try {
      var m = String(hash || '').match(/^#mr-ordine=((?:[A-Z]{2})?\d{8})$/i), e = a.getAttribute('data-mr-email') || '';
      if (m && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) sessionStorage.setItem(CHIAVE_EMAIL_ORDINE, JSON.stringify({ n: m[1].toUpperCase(), e: e, t: Date.now() }));
    } catch (x) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo (il modulo dell'ordine resta senza email: il cliente la scrive) */ }
  }
  function prendiEmailOrdine(numero) {
    try {
      var p = JSON.parse(sessionStorage.getItem(CHIAVE_EMAIL_ORDINE) || 'null');
      sessionStorage.removeItem(CHIAVE_EMAIL_ORDINE);
      return p && p.n === numero && Date.now() - p.t < 10 * 60 * 1000 ? String(p.e || '') : '';
    } catch (x) { return ''; }
  }
  function scrivi(campo, valore) {
    // il setter nativo: un campo gestito da uno script della pagina vede il valore nuovo
    try { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo, valore); } catch (e) { campo.value = valore; }
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function compilaOrdine(hash) {
    var m = String(hash || '').match(/^#mr-ordine=((?:[A-Z]{2})?\d{8})$/i);
    if (!m) return false;
    var numero = m[1].toUpperCase();
    var email = prendiEmailOrdine(numero);
    try { if (/^#mr-ordine=/.test(window.location.hash)) history.replaceState(history.state, '', window.location.pathname + window.location.search); } catch (e) { /* history.replaceState non permesso: l'hash resta nell'indirizzo, innocuo */ }
    var prove = 0;
    var t = setInterval(function () {
      prove++;
      var n = [].slice.call(document.querySelectorAll('input[name="orderNumber"]')).filter(function (x) { return x.offsetParent; })[0];
      if (!n) { if (prove > 40) clearInterval(t); return; }   // la pagina non ha il modulo: niente
      clearInterval(t);
      scrivi(n, numero);
      var f = n.form || document;
      var e = f.querySelector('input[name="orderEmail"]');
      var eChat = '';
      if (e && email && !e.value) { scrivi(e, email); eChat = email; }
      email = '';
      try { (e || n).scrollIntoView({ block: 'center' }); } catch (x) { /* scrollIntoView non supportato: il modulo resta dove si trova */ }
      // con l'email gia' scritta il cursore va sul bottone del modulo; senza, sull'email
      // P280 MCR-4795 (11/12/2026): numero ed email arrivati dalla chat (MAO li ha gia' fatti combaciare) = il modulo
      // di ricerca si invia da solo e il cliente atterra nel dettaglio dell'ordine. E' solo una ricerca (nessuna azione
      // sull'ordine); senza email dalla chat resta com'era: compilato, il cliente la scrive e invia lui
      var daChat = !!(e && e.value && e.value === eChat);
      try {
        if (e && !e.value) e.focus({ preventScroll: true });
        else { var bt = f.querySelector('button[type="submit"], input[type="submit"]'); if (bt) bt.focus({ preventScroll: true }); }
        if (daChat && bt) setTimeout(function () { try { bt.click(); } catch (x) { /* bottone sparito: il modulo resta compilato */ } }, 400);
      } catch (x) { /* focus con preventScroll non supportato: niente cursore, il modulo e' compilato lo stesso */ }
    }, 250);
    return true;
  }
  if (/^#mr-ordine=/.test(window.location.hash)) compilaOrdine(window.location.hash);
  window.marniCompilaOrdine = compilaOrdine;

  // per i flussi: window.marniVai(url) porta il cliente su una pagina del sito
  // P281 (11/12/2026, MCR-4795): quando la pagina la apre Algho (payload), si passa dal link della chat con lo stesso
  // indirizzo, se c'e': cosi' valgono le stesse regole del clic (email dell'ordine, guida del capo, modulo gia' qui)
  function linkInChat(href) {
    try {
      var h = document.querySelector('algho-viewer'), r = h && h.shadowRoot;
      var tutti = [].slice.call((r || document).querySelectorAll('a[data-mr-vai]'));
      for (var i = tutti.length - 1; i >= 0; i--) if (tutti[i].href === href) return tutti[i];
    } catch (e) { /* shadow DOM non leggibile: si apre l'indirizzo come prima */ }
    return null;
  }
  window.marniVai = function (href) {
    if (stessoSito(href)) { var a = linkInChat(href); if (a) segui(a, true); else vai(href); }
    else { try { window.open(href, '_blank', 'noopener'); } catch (e) { /* window.open bloccato dal browser: il cliente puo' usare il link */ } }
  };
})();

// ---------- 9. RICOMINCIA — bottone nell'header del widget ----------
// P191 (28/09/2026): rimesso su richiesta di Loris ("almeno per ora mi serve").
// Era stato tolto con P188 perche' nel Figma l'header ha solo mappamondo e riduzione.
// Svuota la conversazione (storico + stato lato Algho) e riparte dal saluto:
// il cliente non deve chiudere e riaprire la chat per cambiare argomento.
// Cancella i cookie che Algho lascia sul dominio di Marni. Un cookie si
// cancella solo se dominio e percorso combaciano con quelli con cui e' stato
// scritto, e quelli non si possono leggere: si prova la manciata di
// combinazioni possibili, che e' corta. I cookie scritti dal dominio di Algho
// (virtualassistant.alghoncloud.com) sono di terze parti e da qui non si
// toccano: li cancella il browser, o li fa scadere Algho.
function scordaCookieAlgho() {
  var host = location.hostname;
  var domini = [null, host, '.' + host, '.' + host.split('.').slice(-2).join('.')];
  var percorsi = ['/', location.pathname];
  var nomi = document.cookie.split(';')
    .map(function (c) { return c.split('=')[0].trim(); })
    .filter(function (n) { return n && /algho/i.test(n); });
  nomi.forEach(function (n) {
    domini.forEach(function (d) {
      percorsi.forEach(function (p) {
        document.cookie = n + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=' + p + (d ? ('; domain=' + d) : '');
      });
    });
  });
  return nomi;
}

(function Ricomincia() {
  var TESTO = { it: 'Ricomincia', en: 'Start over', fr: 'Recommencer', de: 'Neu starten', es: 'Empezar de nuevo',
                ja: '\u3084\u308a\u76f4\u3059', ko: '\ub2e4\uc2dc \uc2dc\uc791' };   // P197: anche ja e ko
  var lingua = linguaPagina();

  function inserisci(radice) {
    var chiusura = radice.querySelector('.header-chat .header-close');
    if (!chiusura || chiusura.querySelector('.mr-ricomincia')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'mr-ricomincia';
    b.textContent = TESTO[lingua] || TESTO.it;
    b.setAttribute('aria-label', b.textContent);
    b.addEventListener('click', function (ev) {
      ev.preventDefault();
      // P230 (14/10/2026): si cancella anche il cookie di Algho, altrimenti
      // "Ricomincia" cambia lo userId ma il vecchio resta scritto sul browser e
      // torna alla prossima visita. Misurato sul sito: Algho lascia un cookie
      // solo, _algho_user_id, sul dominio di Marni; niente in localStorage,
      // sessionStorage o IndexedDB. Il filtro sul nome prende anche eventuali
      // cookie loro futuri e non tocca quelli del sito (cquid, consenso, misure).
      try { scordaCookieAlgho(); } catch (e) { segnala('ricomincia', e, 'cookie Algho'); }
      // 05/11/2026: i pannelli aperti e le aggiunte ricordate erano della conversazione di prima
      try { MemoriaChat.scorda(); } catch (e) { segnala('ricomincia', e, 'memoria chat'); }
      // P245: dopo "Ricomincia" la schermata di avvio torna a valere
      try { if (window.marniScordaAvvio) window.marniScordaAvvio(); } catch (e) { segnala('ricomincia', e, 'avvio'); }
      try {
        // P47 (2026-09-21): lo stato della conversazione lato n8n e' legato allo
        // userId di Algho: senza cambiarlo, "Ricomincia" svuotava solo la chat e
        // genere, taglia e colore restavano applicati alle ricerche successive.
        // P84 (2026-09-24, MCR-4586): setUserId apre gia' una conversazione nuova e
        // ripulisce la finestra; chiamando anche resetChatHistory il messaggio di
        // benvenuto veniva stampato due volte ("double incipit").
        // P241 (22/10/2026): setUserId(null), non 'mr-...'. Il player salva il cookie
        // _algho_user_id solo quando genera lui l'id (checkUserId con id vuoto): con un
        // id nostro restava solo in memoria e al cambio pagina la chat ripartiva da zero.
        if (window.algho && window.algho.setUserId) window.algho.setUserId(null);
        else if (window.algho && window.algho.resetChatHistory) window.algho.resetChatHistory();
        else if (window.algho && window.algho.clearChatHistory) window.algho.clearChatHistory();
        // l'identita' del cliente loggato va rimandata sulla nuova conversazione
        _ultimaIdentita = '';
        setTimeout(function () { try { impostaIdentitaAlgho(); } catch (e) { segnala('identita', e, 'dopo Ricomincia'); } }, 500);
      } catch (e) { segnala('ricomincia', e, 'setUserId'); }
    });
    chiusura.insertBefore(b, chiusura.firstChild);
  }

  // l'header viene ricreato quando il pannello si riapre: si rimette a ogni cambiamento del widget (P263)
  Widget.aOgniCambio(inserisci);
})();

// ---------- 10. PULIZIA TESTO — residui di tag nelle risposte da documentazione ----------
// Algho spezza le risposte SDA in paragrafi e a volte lascia in testa al testo
// un frammento di tag ("p>", ">", "</p>"). Lo togliamo appena il messaggio
// compare, prima che il cliente lo legga.
(function PuliziaTesto() {
  var RESIDUO = /^\s*(?:<\/?p>|<\/?br\s*\/?>|p>|>|\*\s)+/;

  function pulisci(nodo) {
    var testi = [];
    if (nodo.nodeType === 3) testi.push(nodo);
    else if (nodo.querySelectorAll) {
      nodo.querySelectorAll('.other-message .message-text').forEach(function (m) {
        var w = document.createTreeWalker(m, NodeFilter.SHOW_TEXT);
        var n; while ((n = w.nextNode())) testi.push(n);
      });
    }
    testi.forEach(function (t) {
      if (RESIDUO.test(t.textContent)) t.textContent = t.textContent.replace(RESIDUO, '');
    });
  }

  function osserva(radice) {
    if (radice.__marniPulizia) return;
    radice.__marniPulizia = true;
    new MutationObserver(function (muts) {
      muts.forEach(function (mu) {
        mu.addedNodes.forEach(pulisci);
        if (mu.type === 'characterData') pulisci(mu.target);
      });
    }).observe(radice, { childList: true, subtree: true, characterData: true });
  }

  Widget.quando(osserva);
})();

// ---------- 11. CHIUSURA PERSISTENTE (MCR-4550) ----------
// Il widget salva in sessionStorage solo lo stato "aperto": chiusa la chat con
// la X, alla pagina dopo ricompariva aperta. Qui la chiusura esplicita del
// cliente viene ricordata per tutta la sessione e rispettata a ogni pagina;
// il flag si azzera quando e' il cliente a riaprire dal bubble.
(function ChiusuraPersistente() {
  var CHIAVE = 'marni_chat_chiusa';
  function leggi() { try { return sessionStorage.getItem(CHIAVE) === '1'; } catch (e) { return false; } }
  function scrivi(v) { try { if (v) sessionStorage.setItem(CHIAVE, '1'); else sessionStorage.removeItem(CHIAVE); } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ } }
  window.marniChatChiusaDalCliente = leggi;

  function aggancia(radice) {
    if (radice.__marniChiusura) return;
    radice.__marniChiusura = true;
    radice.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      if (t.closest('.header-close button.chat-button')) { scrivi(true); return; }   // X del pannello
      if (t.closest('.chat-widget')) scrivi(false);                                    // bubble: riapre lui
    }, true);
  }

  // il widget ripristina "aperto" a ogni caricamento: se il cliente aveva chiuso, si richiude
  var richiuso = false;
  function applica() {
    if (richiuso || !leggi()) return;
    if (!(window.algho && typeof window.algho.close === 'function')) return;
    try { window.algho.close(); richiuso = true; } catch (e) { segnala('algho', e, 'close'); }
  }

  Widget.quando(aggancia);
  Widget.quandoAlgho(function () { return window.algho && typeof window.algho.close === 'function'; }, applica);
})();


// ---------- 12. SCELTA TAGLIA / COLORE IN UN PANNELLO DAL BASSO ----------
// "Aggiungi al carrello" chiede la taglia, e le taglie arrivavano come bottoni
// dentro il messaggio: in una chat lunga finivano sopra la piega e su mobile si
// perdevano. Qui il blocco viene spostato in un pannello che sale dal basso
// (disegno Figma "add to cart"), con il resto della chat in ombra.
// Il messaggio resta in cronologia con un bottone per riaprire il pannello.
// I bottoni sono gli STESSI creati dai flussi: l'azione non cambia.
(function PannelloScelta() {
  var TESTI = {
    it: { taglia: 'Scegli la taglia', colore: 'Scegli il colore', guida: 'Guida alle taglie', chiudi: 'Chiudi', riapri: 'Scegli la taglia', riapriC: 'Scegli il colore', esaurita: 'Esaurita' },
    en: { taglia: 'Choose your size', colore: 'Choose the colour', guida: 'Size guide', chiudi: 'Close', riapri: 'Choose your size', riapriC: 'Choose the colour', esaurita: 'Sold out' },
    fr: { taglia: 'Choisissez la taille', colore: 'Choisissez la couleur', guida: 'Guide des tailles', chiudi: 'Fermer', riapri: 'Choisissez la taille', riapriC: 'Choisissez la couleur', esaurita: 'Épuisée' },
    de: { taglia: 'Größe wählen', colore: 'Farbe wählen', guida: 'Größentabelle', chiudi: 'Schließen', riapri: 'Größe wählen', riapriC: 'Farbe wählen', esaurita: 'Ausverkauft' },
    es: { taglia: 'Elige la talla', colore: 'Elige el color', guida: 'Guía de tallas', chiudi: 'Cerrar', riapri: 'Elige la talla', riapriC: 'Elige el color', esaurita: 'Agotada' }
  };
  var T = TESTI[linguaPagina()] || TESTI.en;

  function urlGuidaTaglie() {
    var m = window.location.pathname.match(/^\/([a-z]{2}-[a-z]{2})\//i);
    return '/' + (m ? m[1].toLowerCase() : 'it-it') + '/help?content=help-size-guide';
  }

  function chiudi(radice) {
    var p = radice.querySelector('.mr-sheet');
    if (p) p.classList.remove('mr-sheet--aperto');
    var o = radice.querySelector('.mr-sheet-velo');
    if (o) o.classList.remove('mr-sheet-velo--aperto');
  }

  // crea (una sola volta) il pannello e il velo dentro la chat
  function contenitore(radice) {
    var corpo = radice.querySelector('.chat-body') || radice.querySelector('.chat');
    if (!corpo) return null;
    var p = radice.querySelector('.mr-sheet');
    if (p) return p;

    var velo = document.createElement('div');
    velo.className = 'mr-sheet-velo';
    velo.addEventListener('click', function () { chiudi(radice); });
    corpo.appendChild(velo);

    p = document.createElement('div');
    p.className = 'mr-sheet';
    p.innerHTML =
      '<div class="mr-sheet-testa">' +
        '<div class="mr-sheet-titolo"></div>' +
        '<button class="mr-sheet-chiudi" aria-label="' + T.chiudi + '">✕</button>' +
      '</div>' +
      '<div class="mr-sheet-corpo"></div>' +
      '<div class="mr-sheet-piede"><a class="mr-sheet-guida" target="_blank" href="' + urlGuidaTaglie() + '">' + T.guida + '</a></div>';
    p.querySelector('.mr-sheet-chiudi').addEventListener('click', function () { chiudi(radice); });
    corpo.appendChild(p);
    return p;
  }

  function apri(radice, titolo, elenco, conGuida) {
    var p = contenitore(radice);
    if (!p) return;
    p.querySelector('.mr-sheet-titolo').textContent = titolo;
    var corpo = p.querySelector('.mr-sheet-corpo');
    corpo.innerHTML = '';
    corpo.appendChild(elenco);
    p.querySelector('.mr-sheet-piede').style.display = conGuida ? '' : 'none';
    // il clic su una scelta esegue l'azione del flusso e chiude il pannello
    elenco.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (b && !b.disabled) setTimeout(function () { chiudi(radice); }, 50);
    }, true);
    radice.querySelector('.mr-sheet-velo').classList.add('mr-sheet-velo--aperto');
    p.classList.add('mr-sheet--aperto');
  }

  // sposta il blocco delle scelte dal messaggio al pannello
  function prendi(radice, blocco, tipo) {
    if (!blocco || blocco.dataset.mrSheet === '1') return;
    blocco.dataset.mrSheet = '1';
    // P236: lega il pannello al suo messaggio, per scriverci l'esito dell'aggiunta. 05/11: una chiave che resta la
    // stessa quando la cronologia si ridisegna (MemoriaChat), non piu' casuale
    var k = MemoriaChat.chiave(radice, blocco, (tipo === 'colore' ? '.mr-colori' : '.mr-taglie') + ':not(.mr-sheet-elenco)');
    blocco.setAttribute('data-mr-k', k);

    // il titolo: la frase che il flusso ha scritto sopra le scelte
    var intro = blocco.previousElementSibling;
    var dentro = blocco.querySelector('.mr-etichetta');   // i colori portano l'etichetta dentro il blocco
    var titolo = ((dentro ? dentro.textContent : '') ||
                  (intro && /mr-intro|mr-etichetta/.test(intro.className) ? intro.textContent : '')).trim();
    if (!titolo) titolo = tipo === 'colore' ? T.colore : T.taglia;
    titolo = titolo.replace(/:\s*$/, '');
    if (intro && /mr-intro|mr-etichetta/.test(intro.className)) intro.style.display = 'none';

    var elenco = blocco.cloneNode(true);
    elenco.classList.add('mr-sheet-elenco');
    // le taglie esaurite restano visibili ma non selezionabili
    Array.prototype.forEach.call(elenco.querySelectorAll('.mr-taglia--esaurita'), function (b) {
      b.disabled = true;
      if (b.tagName === 'BUTTON' && !/•/.test(b.textContent)) b.textContent = b.textContent.trim() + '  ·  ' + T.esaurita;
    });

    // al posto del blocco, nel messaggio resta un bottone per riaprire
    var riapri = document.createElement('button');
    riapri.className = 'mr-btn-largo mr-sheet-riapri';
    riapri.textContent = tipo === 'colore' ? T.riapriC : T.riapri;
    riapri.addEventListener('click', function () { apri(radice, titolo, elenco.cloneNode(true), tipo === 'taglia'); });
    blocco.parentNode.insertBefore(riapri, blocco);
    // P236: !important, il foglio della chat mette display:flex !important su .mr-taglie e il blocco restava visibile
    blocco.style.setProperty('display', 'none', 'important');

    // 05/11/2026: la taglia gia' messa nel carrello: l'esito al posto del bottone per riaprire, e niente pannello
    var fatto = MemoriaChat.fatto(k);
    if (fatto) { riapri.style.setProperty('display', 'none', 'important'); MemoriaChat.mostra(blocco, fatto); return; }
    // il pannello si apre da solo una volta sola: quando la cronologia si ridisegna (la pagina carrello si ricarica a
    // ogni aggiunta) resta il bottone per riaprirlo. Prima si riapriva a ogni ricarico, e ogni taglia scelta
    // aggiungeva il capo un'altra volta
    if (MemoriaChat.visto(k)) return;
    MemoriaChat.vedi(k);
    apri(radice, titolo, elenco, tipo === 'taglia');
  }

  // 05/11/2026: il bottone "Aggiungi al carrello" (mr-aggiungi) gia' usato: dopo il ritorno dal carrello, l'esito al
  // posto del bottone (il blocco resta nascosto, cosi' la chiave dei bottoni uguali dopo non cambia)
  function aggiunto(radice, b) {
    var k = MemoriaChat.chiave(radice, b, '.mr-aggiungi');
    b.setAttribute('data-mr-k', k);
    var fatto = MemoriaChat.fatto(k);
    if (!fatto) return;
    b.style.setProperty('display', 'none', 'important');
    // 15/12/2026: se la risposta ha gia' il suo «Vai al carrello» (quello del server, con la miniatura) non se ne aggiunge
    // un secondo: prima al ritorno sulla pagina comparivano due «Vai al carrello» uno sotto l'altro
    var msg = b.closest ? b.closest('.message-text, .other-message-body') : null;
    var giaLink = msg && msg.querySelector('a.mr-card-media--carrello, a.mr-card-azione[href*="/cart"]');
    // 23/12: con la card in una bolla sua il «Vai al carrello» della risposta sta nella bolla prima
    var box = window.__marniBoxTotale ? window.__marniBoxTotale(b) : (msg && msg.querySelector('.mr-carrello-totale'));
    if (!giaLink && box && box.parentNode) giaLink = box.parentNode.querySelector('a.mr-card-media--carrello, a.mr-card-azione[href*="/cart"]');
    MemoriaChat.mostra(b, giaLink ? { testo: fatto.testo } : fatto);
    // il riquadro del carrello (letto adesso dal sito) solo nell'ultima risposta che ce l'ha: e' lo stato di adesso, non di allora
    var tutti = radice.querySelectorAll('.mr-carrello-totale');
    if (box && tutti.length && tutti[tutti.length - 1] === box && window.__marniMostraTotale) window.__marniMostraTotale(b);
  }

  function scansiona(radice) {
    // taglie: solo quando sono una scelta da fare (bottoni cliccabili)
    Array.prototype.forEach.call(radice.querySelectorAll('.mr-taglie'), function (b) {
      // i flussi v3 scrivono <span class="mr-taglia">, i v2 <button>: valgono entrambi
      if (b.querySelector('button:not([disabled]), .mr-taglia[data-m]')) prendi(radice, b, 'taglia');
    });
    // colori: stessa cosa, l'elenco delle varianti
    Array.prototype.forEach.call(radice.querySelectorAll('.mr-colori'), function (b) {
      if (b.querySelector('button')) prendi(radice, b, 'colore');
    });
    Array.prototype.forEach.call(radice.querySelectorAll('.mr-aggiungi:not([data-mr-k])'), function (b) { aggiunto(radice, b); });
  }

  function osserva(radice) {
    if (radice.__mrSheetOsserva) return;
    radice.__mrSheetOsserva = true;
    var zona = radice.querySelector('.container-message-display') || radice;
    var mo = new MutationObserver(function () { scansiona(radice); });
    mo.observe(zona, { childList: true, subtree: true });
    scansiona(radice);
  }

  Widget.aOgniCambio(function sheet(r) { if (r.querySelector('.chat-body')) osserva(r); });
})();

// ============================================================
// 13. BENVENUTO MARNI — non serve piu' (P92, 24/09/2026)
// Il messaggio di benvenuto ora e' configurato sul bot in Algho
// (Impostazioni > Messaggio di benvenuto), quindi lo script non lo
// riscrive piu': il testo sta in un posto solo.
// ============================================================

// ============================================================
// 14. EVENTI GA4 PER I KPI (P88)
// Dal file KPI di Marni: adoption, chip usage, topic distribution,
// containment, handover, CTR sui prodotti. Qui si spingono gli eventi
// nel dataLayer; la lettura e i calcoli restano a GA4/BI.
// Ogni risposta dei flussi porta un elemento invisibile .mr-meta con
// intento, scope e argomento (tassonomia Odity): da li' si ricava
// l'argomento della conversazione senza doverlo indovinare dal testo.
// ============================================================
(function EventiKPI() {
  var SESSIONE = KPI_SESSIONE;
  // 23/12/2026: base e invio comuni (kpiChat, sezione 4b): in piu' l'id anonimo della conversazione
  function push(nome, dati) { kpiChat(nome, dati); }
  function unaVolta(chiave) {
    try {
      if (sessionStorage.getItem(SESSIONE + chiave)) return false;
      sessionStorage.setItem(SESSIONE + chiave, '1');
      return true;
    } catch (e) { return true; }
  }
  function radice() {
    var host = document.querySelector('algho-viewer');
    return host ? host.shadowRoot : null;
  }
  var BASE = function () { return {}; };

  // ---------- apertura della chat ----------
  // 23/12/2026 (Proactive Chat Engagement): origine = proattivo se l'apertura segue di poco quella del messaggio proattivo
  // (window.__marniAperturaProattiva, sezione 6). L'origine resta nella sessione e accompagna start: cosi' si contano le
  // conversazioni nate dal proattivo
  function origineApertura() {
    var t = window.__marniAperturaProattiva || 0;
    return (t && Date.now() - t < 10000) ? 'proattivo' : 'utente';
  }
  function segnaApertura(origine) {
    if (!unaVolta('open')) return;
    try { sessionStorage.setItem(SESSIONE + 'origine', origine || 'utente'); } catch (e) { /* storage non disponibile: l'origine resta solo sull'evento open */ }
    var d = BASE(); d.origine = origine || 'utente';
    push('open', d);
  }
  function origineSessione() {
    try { return sessionStorage.getItem(SESSIONE + 'origine') || 'utente'; } catch (e) { return 'utente'; }
  }
  // P242 (26/10/2026): prima qui si avvolgevano window.algho.open, showChat e
  // sendUserMessage appena caricato lo script. Ma il player arriva qualche secondo
  // dopo (misurato su staging: script 4,0 s, player 7,9 s): window.algho non
  // c'era ancora e open, start e user_message non partivano mai. E anche avvolti
  // non avrebbero visto il clic sul bubble ne' i messaggi scritti a mano.
  // Il player emette eventi suoi sull'elemento <algho-viewer>, che esiste gia'.
  // P244 (29/10/2026): richiesti da OTB per le analisi.
  // - reopen: il cliente clicca l'icona e la chat in questa sessione era gia'
  //   stata aperta (open parte una volta sola). Le riaperture automatiche del
  //   widget al cambio pagina non contano: serve il clic sull'icona.
  //   cambio_pagina = l'ultima apertura era su un'altra pagina (o un refresh).
  // - impression: una volta per pagina vista, quando l'icona della chat e'
  //   davvero a schermo (o la chat compare gia' aperta).
  var PAGINA = String(Date.now()) + Math.random().toString(36).slice(2, 6);
  // chat aperta o no si legge dal pannello: al caricamento il widget ripristina
  // lo stato e alghoShow/alghoHide non sempre arrivano in coppia (visto su staging)
  function chatAperta() {
    try { var c = radice().querySelector('.chat-body'); return !!(c && c.getBoundingClientRect().width); } catch (e) { return false; }
  }
  function ricordaPagina() { try { sessionStorage.setItem(SESSIONE + 'pagina_apertura', PAGINA); } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ } }
  function giaAperta() { try { return !!sessionStorage.getItem(SESSIONE + 'open'); } catch (e) { return false; } }
  document.addEventListener('click', function (e) {
    try {
      if (!giaAperta() || chatAperta()) return;
      var path = e.composedPath ? e.composedPath() : [];
      for (var i = 0; i < path.length; i++) {
        var el = path[i];
        if (el && el.classList && el.classList.contains('chat-widget')) {
          var prima = '';
          try { prima = sessionStorage.getItem(SESSIONE + 'pagina_apertura') || ''; } catch (x) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ }
          var d = BASE(); d.cambio_pagina = !!prima && prima !== PAGINA;
          push('reopen', d);
          ricordaPagina();
          return;
        }
      }
    } catch (err) { segnala('kpi', err, 'apertura'); }
  }, true);
  var impressione = false;
  function segnaImpressione(stato) {
    if (impressione) return;
    impressione = true;
    var d = BASE(); d.stato = stato;
    push('impression', d);
  }
  // P263: al primo cambiamento del widget in cui l'icona (o la chat) si vede
  Widget.aOgniCambio(function icona(r) {
    if (impressione) return;
    var b = r.querySelector('button.chat-widget');
    if (chatAperta()) segnaImpressione('chat_aperta');
    else if (b && (b.offsetWidth || b.offsetHeight)) segnaImpressione('icona');
  });

  var viewer = document.querySelector('algho-viewer');
  if (viewer) {
    viewer.addEventListener('alghoShow', function () {
      if (giaAperta()) return;
      ricordaPagina();
      segnaApertura(origineApertura());
    });
    // ---------- messaggi del cliente: scritti, chip, bottoni ----------
    viewer.addEventListener('alghoPreSendMessage', function () {
      try {
        segnaApertura(origineApertura());
        var d = BASE(); d.automatico = !!window.__alghoInvioAutomatico;
        if (unaVolta('primo_messaggio')) { var d0 = BASE(); d0.automatico = d.automatico; d0.origine = origineSessione(); push('start', d0); }
        push('user_message', d);
        attendiRisposta();
      } catch (e) { segnala('kpi', e, 'messaggio'); }
    });
  }

  // ---------- clic dentro la chat: chip, prodotti, carrello, operatore ----------
  document.addEventListener('click', function (e) {
    try {
      var path = e.composedPath ? e.composedPath() : [];
      for (var i = 0; i < path.length; i++) {
        var el = path[i];
        if (!el || !el.getAttribute) continue;
        var cls = String(el.className || '');
        var testo = String(el.textContent || '').trim().slice(0, 80);

        // proposte di benvenuto del composer e chip dei flussi
        if (/\bmr-chip\b/.test(cls) || /suggestion-item-text/.test(cls)) {
          var d = BASE(); d.etichetta = testo;
          d.tipo = /suggestion-item-text/.test(cls) ? 'quick_help' : 'chip';
          push('chip_click', d);
          if (/operator|operatore|conseiller|asesor|berater|nostro team|our team|notre \u00e9quipe|nuestro equipo|unserem team/i.test(testo)) push('handover_request', BASE());
          return;
        }
        // card con freccia (vai al carrello, modulo di reso, pagine di aiuto)
        if (/\bmr-card-azione\b/.test(cls)) {
          var d2 = BASE(); d2.etichetta = testo; d2.url = el.getAttribute('href') || '';
          push('card_click', d2);
          return;
        }
        // 29/12/2026: il «+» sulla foto chiede la taglia per il carrello, non apre la scheda: non e' un product_click
        // (l'aggiunta vera la conta add_to_cart). Prima risaliva fino a .mr-card-foto e gonfiava le visite alla PDP
        if (/\bmr-piu\b/.test(cls)) return;
        // scheda prodotto aperta dalla chat (CTR sulle raccomandazioni)
        if (/\bmr-card-link\b/.test(cls) || /\bmr-card-foto\b/.test(cls)) {
          var href = el.getAttribute('href') || '';
          var mid = href.match(/-([A-Z0-9]{10,})\.html/i);
          var d3 = BASE(); d3.item_id = mid ? mid[1] : ''; d3.url = href;
          push('product_click', d3);
          return;
        }
      }
    } catch (err) { segnala('kpi', err, 'clic'); }
  }, true);

  // ---------- risposte dell'agente: argomento, handover, errori ----------
  function leggiRisposte(rad) {
    try {
      // 15/12/2026: le risposte v3 hanno il marcatore .mr-r con data-motivo/intento/esito/risolutiva (prima si leggeva solo il
      // .mr-meta dei flussi v2 e con il v3 l'evento answer non partiva). Motivo = tassonomia di docs/eventi_analytics.md §3c
      var meta = rad.querySelectorAll('.mr-meta, .mr-r[data-motivo]');
      for (var i = 0; i < meta.length; i++) {
        var m = meta[i];
        if (m.__mrLetto) continue;
        m.__mrLetto = true;
        // 23/12/2026: la cronologia si ridisegna a ogni cambio pagina e i marcatori ricomparivano come risposte nuove
        // (answer contato piu' volte). Il server mette in ogni marcatore una chiave (data-k): una risposta si conta una volta
        var chiave = m.getAttribute('data-k') || '';
        if (chiave && giaContata(chiave)) continue;
        var d = BASE();
        // tempo di risposta: dal messaggio del cliente alla risposta, come lo vede il cliente (rete, Algho e agente)
        if (attesa) { d.tempo_risposta_ms = Date.now() - attesa.t; attesa = null; }
        d.intento = m.getAttribute('data-intento') || '';
        d.scope = m.getAttribute('data-scope') || '';
        d.argomento = m.getAttribute('data-argomento') || m.getAttribute('data-motivo') || '';
        if (m.hasAttribute('data-motivo')) {
          d.motivo = m.getAttribute('data-motivo') || '';
          d.esito = m.getAttribute('data-esito') || '';
          d.risolutiva = m.getAttribute('data-risolutiva') === '1';
          // 29/12/2026: Return / Exchange Intent Recognition: reso o cambio (solo quando il motivo e' ordine_reso_cambio)
          if (m.getAttribute('data-rc')) d.reso_cambio = m.getAttribute('data-rc');
          // 30/12/2026: la tassonomia dei motivi di contatto di OTB (categoria > sottocategoria, le voci dei casi del CS)
          if (m.getAttribute('data-cat')) {
            d.motivo_categoria = m.getAttribute('data-cat');
            d.motivo_sottocategoria = m.getAttribute('data-sub') || '';
          }
        }
        // 29/12/2026 (dashboard KPI): lo pseudonimo della conversazione del server; alla prima risposta di una conversazione
        // nuova un evento «collega» lega la sessione del browser alla conversazione (aperture, abbandono, click)
        var cs = m.getAttribute('data-c') || '';
        if (cs && cs !== kpiConvServer()) { kpiConvServer(cs); kpiAlServer('collega', kpiBase()); }
        push('answer', d);
        // Technical Error Rate: risposta con esito di errore (catalogo, ESB, modello o rete giu')
        if (/^errore/.test(d.esito || '')) push('error', { tipo: d.esito, motivo: d.motivo || '' });
        // P174 (MCR-4565): il passaggio al servizio clienti va contato anche
        // quando lo propone l'agente, non solo quando il cliente clicca la chip
        if (d.intento === 'operatore') push('handover_request', BASE());
      }
    } catch (e) { segnala('kpi', e, 'risposta'); }
  }
  // ---------- risposte gia' contate, attesa della risposta, timeout ----------
  function giaContata(k) {
    try {
      // nel localStorage: anche la scheda nuova aperta da un link della chat ridisegna la stessa cronologia
      var l = JSON.parse(localStorage.getItem(SESSIONE + 'risposte') || '[]');
      if (l.indexOf(k) !== -1) return true;
      l.push(k); if (l.length > 300) l = l.slice(-300);
      localStorage.setItem(SESSIONE + 'risposte', JSON.stringify(l));
    } catch (e) { /* storage non disponibile: si conta la risposta (come prima) */ }
    return false;
  }
  // un messaggio del cliente senza nessuna risposta (nostra, di Algho o di un operatore) entro TIMEOUT: errore tecnico
  var TIMEOUT = 30000;
  var attesa = null;
  function bolleAgente() {
    try { var r = radice(); return r ? r.querySelectorAll('.other-message').length : 0; } catch (e) { return 0; }
  }
  function attendiRisposta() {
    var a = { t: Date.now(), bolle: bolleAgente() };
    attesa = a;
    setTimeout(function () {
      if (attesa !== a) return;                       // e' arrivata una risposta (o un altro messaggio)
      if (bolleAgente() > a.bolle) { attesa = null; return; }   // risposta senza marcatore (Algho, operatore)
      attesa = null;
      push('error', { tipo: 'timeout', attesa_ms: TIMEOUT });
    }, TIMEOUT);
  }

  function osserva(rad) {
    if (rad.__mrKpiOsserva) return;
    rad.__mrKpiOsserva = true;
    var zona = rad.querySelector('.container-message-display') || rad;
    var mo = new MutationObserver(function () { leggiRisposte(rad); });
    mo.observe(zona, { childList: true, subtree: true });
    leggiRisposte(rad);
  }
  Widget.aOgniCambio(function kpi(r) { if (r.querySelector('.chat-body')) osserva(r); });
})();

// ============================================================
// 15. INIZIO DELLA RISPOSTA IN VISTA (P172, MCR-4611)
// Algho, appena arriva una risposta, porta la vista in fondo al
// messaggio. Con le risposte lunghe (schede prodotto, elenchi di
// taglie, testi di servizio) il cliente si ritrova a leggere dalla
// fine e deve risalire a mano: e' il difetto del ticket.
// Il comportamento del player non si puo' cambiare, quindi si riallinea
// la vista dopo di lui: quando una risposta nuova NON entra tutta nello
// schermo si porta il suo inizio in alto. Se ci sta tutta non si tocca
// niente, e se il cliente scorre da solo si smette subito: comanda lui.
// Vale anche per le risposte che arrivano dal composer e non dai nostri
// flussi; se il player cambiasse i nomi delle sue classi si ripiega
// sulla nostra marcatura (.mr-wrap) e non si rompe nulla.
// ============================================================
(function () {
  var MARGINE = 12;     // un filo d'aria sopra la risposta
  // P250: il player torna in fondo anche molti secondi dopo (le ultime foto, la fine della voce): l'inizio
  // si tiene finche' il cliente non tocca la chat o non arriva un'altra risposta, al massimo LIMITE
  var LIMITE  = 60000;  // tetto massimo: oltre non si insiste

  function zonaDi(radice) {
    return radice.querySelector('.container-message-display') ||
           radice.querySelector('.chat-body') || null;
  }

  // la bolla del player; se un domani cambiasse nome alla classe si
  // ripiega sulla nostra marcatura: peggiora, ma non si rompe
  function bolle(radice) {
    var b = radice.querySelectorAll('.message-container');
    return b.length ? b : radice.querySelectorAll('.mr-wrap');
  }

  // il player tiene in coda un contenitore vuoto e lo riempie dopo:
  // l'ultima bolla utile e' l'ultima che ha davvero del contenuto
  function ultimaPiena(radice) {
    var t = bolle(radice);
    for (var i = t.length - 1; i >= 0; i--) {
      var el = t[i];
      if (el.getBoundingClientRect().height > 8 && String(el.textContent || '').trim()) return el;
    }
    return null;
  }

  // P250 (06/11/2026): il player divide una risposta in piu' bolle (testo,
  // card, link, chiusura): l'ultima e' spesso una frase corta che ci sta nello
  // schermo, e allineando solo quella la vista restava in fondo. La risposta
  // comincia dalla prima bolla piena di Algho dopo l'ultimo messaggio del
  // cliente (.myself-message). Senza le bolle del player (.mr-wrap) come prima
  function inizioRisposta(radice) {
    var t = bolle(radice), io = -1;
    for (var i = t.length - 1; i >= 0; i--) if (t[i].querySelector && t[i].querySelector('.myself-message')) { io = i; break; }
    if (io < 0) return ultimaPiena(radice);
    for (var j = io + 1; j < t.length; j++) {
      var el = t[j];
      if (el.getBoundingClientRect().height > 8 && String(el.textContent || '').trim()) return el;
    }
    return null;
  }

  // blocco: la prima bolla della risposta; la risposta va da li' alla fine
  // dell'ultima bolla piena
  function estensione(radice, blocco) {
    var rb = blocco.getBoundingClientRect(), fine = ultimaPiena(radice);
    var giu = fine ? Math.max(fine.getBoundingClientRect().bottom, rb.bottom) : rb.bottom;
    return { top: rb.top, height: giu - rb.top };
  }

  function allinea(zona, blocco, radice) {
    var rz = zona.getBoundingClientRect();
    if (rz.height < 50) return false;   // chat chiusa
    var rb = estensione(radice, blocco);
    // se la risposta entra tutta nello schermo va bene com'e': il
    // comportamento normale del player resta intatto
    if (rb.height <= rz.height - MARGINE) return false;
    var delta = rb.top - rz.top - MARGINE;
    if (Math.abs(delta) < 2) return false;
    zona.scrollTop += delta;
    return true;
  }

  // si segue la risposta mentre cresce (testo, foto dei prodotti) e si
  // smette quando il cliente tocca la chat, quando arriva un'altra risposta o dopo LIMITE
  function segui(zona, blocco, radice) {
    var avvio = Date.now(), mollato = false;
    // il cliente ha scorso: quella risposta non si riallinea piu', nemmeno quando arriva un'altra sua bolla
    function stop() { mollato = true; blocco.__mrMollato = true; }
    blocco.__mrSegue = true;
    // anche il trascinamento della barra di scorrimento (pointerdown) e' il cliente che scorre
    zona.addEventListener('wheel', stop, { passive: true });
    zona.addEventListener('touchmove', stop, { passive: true });
    zona.addEventListener('pointerdown', stop, { passive: true });
    zona.addEventListener('keydown', stop, true);
    function pulisci() {
      try {
        zona.removeEventListener('wheel', stop);
        zona.removeEventListener('touchmove', stop);
        zona.removeEventListener('pointerdown', stop);
        zona.removeEventListener('keydown', stop, true);
      } catch (e) { segnala('scorrimento', e, 'pulizia'); }
    }
    (function giro() {
      if (mollato) { pulisci(); return; }
      try {
        allinea(zona, blocco, radice);
        var scaduto = Date.now() - avvio > LIMITE;
        // un'altra risposta (il cliente ha scritto): questa non si tiene piu'
        var altra = inizioRisposta(radice) !== blocco;
        // setTimeout e non requestAnimationFrame: va anche con la scheda in secondo piano
        if (!scaduto && !altra && blocco.isConnected) { setTimeout(giro, 100); return; }
      } catch (e) { segnala('scorrimento', e, 'giro'); }
      blocco.__mrSegue = false;
      pulisci();
    })();
  }

  function scansiona(radice) {
    var zona = zonaDi(radice);
    if (!zona) return;
    if (zona.getBoundingClientRect().height < 50) return;   // chat chiusa
    var inizio = inizioRisposta(radice);
    if (!inizio) return;
    // una bolla nuova della stessa risposta (arrivano a distanza di secondi): il player torna in fondo, si
    // riallinea di nuovo, se il cliente non ha scorso e non lo si sta gia' facendo
    var fine = ultimaPiena(radice);
    if (inizio.__mrInizioVisto && (inizio.__mrMollato || inizio.__mrSegue || fine === inizio.__mrFine)) return;
    inizio.__mrInizioVisto = true;
    inizio.__mrFine = fine;
    // prima si lascia finire al player il suo scorrimento, poi si riallinea
    setTimeout(function () { segui(zona, inizio, radice); }, 80);
  }

  function osserva(radice) {
    if (radice.__mrInizioOsserva) return;
    radice.__mrInizioOsserva = true;
    var zona = zonaDi(radice);
    // i messaggi gia' sullo schermo non si toccano: su una conversazione
    // ripresa sarebbe uno scatto senza motivo
    try {
      Array.prototype.forEach.call(bolle(radice), function (w) { w.__mrInizioVisto = true; w.__mrMollato = true; });
    } catch (e) { segnala('scorrimento', e, 'bolle'); }
    var mo = new MutationObserver(function () { scansiona(radice); });
    mo.observe(zona || radice, { childList: true, subtree: true, characterData: true });
  }

  Widget.aOgniCambio(function scorrimento(r) { if (r.querySelector('.chat-body')) osserva(r); });
})();

// ============================================================
// 16. LO STATO DELLA CONVERSAZIONE VIAGGIA CON IL MESSAGGIO (P182)
// La memoria condivisa dei flussi vive negli "static data" di n8n, che si
// ricaricano all'inizio di ogni esecuzione e si riscrivono INTERE alla fine:
// con piu' clienti che scrivono insieme l'ultima esecuzione che chiude cancella
// le sessioni delle altre. Misurato in produzione, utenti diversi fra loro: una
// conversazione alla volta 10 su 10 tiene il contesto, otto contemporanee 1 su 8.
// Dentro n8n non c'e' rimedio possibile (fs e os sono bloccati, una cache di
// processo non sopravvive, nessun nodo di database nell'istanza).
//
// Il rimedio e' qui: i flussi attaccano alla risposta un riassunto invisibile
// dello stato, noi lo teniamo e lo rimandiamo dentro il contesto - l'unico campo
// nostro che il player ripropone a ogni messaggio (verificato: 8000 caratteri
// arrivano intatti fino a n8n, e resta attaccato anche ai messaggi successivi).
// Lato flussi si usa SOLO come riparazione: se la memoria ha il filo si usa
// quella e non cambia niente.
//
// Il contesto serve gia' per l'id del prodotto guardato o cliccato: percio' qui
// si avvolge setContext e si mandano le due cose insieme, {c: contesto, s: stato}.
// Nessun dato personale: i flussi non mettono nel riassunto identita', email o
// numeri d'ordine.
// ============================================================
(function statoConIlMessaggio() {
  var CHIAVE = 'mrStato';
  var LIMITE = 7000;          // sotto il massimo verificato, con margine
  var legacy = null;          // il contesto "di sempre": id prodotto o PAGINA:
  var stato = null;           // il riassunto che ci mandano i flussi
  var vero = null;            // setContext originale del player

  try { var g = sessionStorage.getItem(CHIAVE); if (g) stato = JSON.parse(g); } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo (o riassunto salvato non valido: si riparte senza) */ }

  function idProdottoDaUrl(u) {
    var m = String(u || '').match(/-([A-Z0-9]{10,})\.html/i);
    return m ? m[1].toUpperCase() : '';
  }

  function componi() {
    var c = (legacy === null) ? idProdottoDaUrl(window.location.href) : legacy;
    if (!stato) return c;                       // niente stato: come prima
    var s;
    try { s = 'S1:' + JSON.stringify({ c: c, s: stato }); } catch (e) { return c; }
    if (s.length > LIMITE) return c;            // troppo grosso: meglio il solo contesto
    return s;
  }

  function invia() {
    try { if (vero) vero.call(window.algho, componi()); } catch (e) { segnala('stato-conversazione', e, 'setContext'); }
  }

  function avvolgi() {
    if (!window.algho || !window.algho.setContext || window.algho.setContext.__mrAvvolto) return false;
    vero = window.algho.setContext;
    var mio = function (v) {
      var s = String(v == null ? '' : v);
      // se e' roba nostra la si lascia passare: siamo noi che l'abbiamo composta
      if (s.slice(0, 3) === 'S1:') { try { return vero.call(window.algho, s); } catch (e) { return; } }
      legacy = s;               // il contesto del player (prodotto, pagina): si conserva
      return invia();
    };
    mio.__mrAvvolto = true;
    window.algho.setContext = mio;
    invia();
    return true;
  }

  // il riassunto sta in un elemento invisibile dentro la risposta
  function raccogli(radice) {
    try {
      var nodi = radice.querySelectorAll('.mr-stato[data-s64]');
      if (!nodi.length) return;
      var ultimo = nodi[nodi.length - 1];
      if (ultimo.__mrPreso) return;
      ultimo.__mrPreso = true;
      // il riassunto arriva in base64: senza virgolette da proteggere resta
      // corto e nessun ripulitore di HTML lo storpia
      var bin = atob(String(ultimo.getAttribute('data-s64') || ''));
      var arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      var d = JSON.parse(new TextDecoder('utf-8').decode(arr));
      if (!d || typeof d !== 'object') return;
      stato = d;
      try { sessionStorage.setItem(CHIAVE, JSON.stringify(d)); } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ }
      invia();   // dal prossimo messaggio il filo viaggia con noi
    } catch (e) { segnala('stato-conversazione', e); }
  }

  function osserva(radice) {
    if (radice.__mrStatoOsserva) return;
    radice.__mrStatoOsserva = true;
    var zona = radice.querySelector('.container-message-display') || radice;
    new MutationObserver(function () { raccogli(radice); }).observe(zona, { childList: true, subtree: true });
    raccogli(radice);
  }

  // P263: setContext si avvolge appena c'e' il player, e si ricontrolla a ogni cambiamento del widget e prima di ogni
  // messaggio (se il player lo rimette, per esempio dopo "Ricomincia", si riavvolge prima che il messaggio parta)
  Widget.quandoAlgho(function () { return window.algho && window.algho.setContext; }, avvolgi);
  Widget.aOgniCambio(function stato(r) { avvolgi(); if (r.querySelector('.chat-body')) osserva(r); });
  Widget.quando(function () {
    var h = document.querySelector('algho-viewer');
    if (h) ['alghoShow', 'alghoPreSendMessage'].forEach(function (ev) { h.addEventListener(ev, function () { avvolgi(); }); });
  });
})();

// ============================================================
// 17. NPS ALLA FINE DELLA CHAT (P185)
// Quando il cliente saluta, i flussi attaccano alla risposta la domanda NPS con
// gli undici voti. Il clic si gestisce qui: si manda l'evento ai KPI e al posto
// dei bottoni resta un grazie. Nessun giro in piu' sul server e il cliente non
// deve scrivere niente.
// ============================================================
(function nps() {
  function manda(voto, radice) {
    try {
      eventoGA('nps_score', { value: voto, nps_score: voto, bot: 'marni', pagina: location.pathname });
      // 23/12/2026: anche con il prefisso, cosi' Tealium lo manda ad Adobe (event190); nps_score resta per GA4 (gia' in uso)
      kpiChat('nps_score', { nps_score: voto });
    } catch (e) { segnala('analytics', e, 'nps_score'); }
  }

  function aggancia(radice) {
    if (radice.__mrNps) return;
    radice.__mrNps = true;
    radice.addEventListener('click', function (e) {
      try {
        var b = e.target && e.target.closest ? e.target.closest('.mr-nps-voto') : null;
        if (!b) return;
        var voto = parseInt(b.getAttribute('data-nps'), 10);
        if (isNaN(voto)) return;
        var box = b.closest('.mr-nps');
        manda(voto, radice);
        if (box) {
          var grazie = box.getAttribute('data-grazie') || 'Grazie.';
          var voti = box.querySelector('.mr-nps-voti');
          var scala = box.querySelector('.mr-nps-scala');
          if (voti) voti.remove();
          if (scala) scala.remove();
          var p = document.createElement('p');
          p.className = 'mr-nps-grazie';
          p.textContent = grazie;
          box.appendChild(p);
        }
      } catch (err) { segnala('nps', err); }
    }, true);
  }

  Widget.quando(aggancia);
})();

// ============================================================
// 18. PANNELLO LINGUA: LA ✕ PER CHIUDERLO (P191)
// Nel mockup il pannello ha la ✕ in alto a destra. Se il player non ne mette
// una, la aggiungiamo noi: chiude riportando il clic sul mappamondo, che e' il
// comando che apre e chiude il pannello.
// ============================================================
(function chiusuraPannelloLingua() {
  function aggiungi(radice) {
    try {
      var pan = radice.querySelector('.chat-panel-container, .chat-panel-window');
      if (!pan || !pan.offsetParent) return;                 // pannello chiuso
      if (pan.querySelector('.chat-player-start')) return;  // P193: e' la schermata di avvio, non le lingue
      if (pan.querySelector('.mr-lingua-chiudi')) return;    // gia' messa
      // se il player ne ha gia' una, la lasciamo stare: ci pensa il CSS a spostarla
      if (pan.querySelector('[class*="close"], .language-title button')) return;
      var titolo = pan.querySelector('.language-title') || pan.firstElementChild;
      if (!titolo) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mr-lingua-chiudi';
      b.setAttribute('aria-label', 'Chiudi');
      b.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        try {
          var apri = radice.querySelector('.header-title ul.bot-language li button') ||
                     radice.querySelector('ul.bot-language li button');
          if (apri) apri.click();
          else pan.style.display = 'none';
        } catch (err) { segnala('pannello-lingua', err, 'chiusura'); }
      });
      titolo.appendChild(b);
    } catch (e) { segnala('pannello-lingua', e, 'bottone'); }
  }

  Widget.aOgniCambio(aggiungi);
})();

// ============================================================
// 19. PANNELLO: AVVIO O LINGUE (P193)
// .chat-panel-container e' lo stesso contenitore per la schermata di avvio e
// per l'elenco delle lingue. Il CSS ha bisogno di distinguerli: lo marchiamo
// con .mr-avvio / .mr-lingue. Qui misuriamo anche il bottone "Ricomincia",
// perche' la parola cambia con la lingua e il mappamondo non ci deve finire
// sopra: la larghezza viaggia in --mr-ricomincia-w.
// ============================================================
(function pannelloEHeader() {
  // P245 (04/11/2026): la schermata di avvio (privacy + "Inizia la conversazione")
  // tornava a ogni cambio pagina anche a conversazione gia' avviata. Il clic su
  // "Inizia" (o il primo messaggio) si ricorda per la sessione: alle pagine dopo
  // la schermata resta nascosta e il bottone lo premiamo noi, una volta per
  // caricamento. "Ricomincia" cancella il ricordo (sezione Ricomincia).
  var AVVIO = 'marni_avvio_fatto';
  function avvioFatto() { try { return sessionStorage.getItem(AVVIO) === '1'; } catch (e) { return false; } }
  function ricordaAvvio() { try { sessionStorage.setItem(AVVIO, '1'); } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ } }
  window.marniScordaAvvio = function () { try { sessionStorage.removeItem(AVVIO); } catch (e) { /* storage del browser non disponibile (navigazione privata, cookie bloccati): si va avanti senza ricordarlo */ } };
  var saltato = false, agganciato = false;

  function saltaAvvio(pan) {
    if (!avvioFatto()) return;
    var b = pan.querySelector('.chat-player-start .animated-button');
    if (!b) return;
    // stile in linea: il CSS in uso di solito e' il tema di Algho, non il nostro
    pan.classList.add('mr-avvio-salta');
    pan.style.setProperty('visibility', 'hidden', 'important');
    if (saltato) return;
    saltato = true;
    try { b.click(); } catch (e) { segnala('avvio', e, 'clic'); }
    // se il player non chiude l'avvio, la schermata si rivede: mai un pannello vuoto
    setTimeout(function () { mostra(pan); }, 2500);
  }
  function mostra(pan) {
    pan.classList.remove('mr-avvio-salta');
    pan.style.removeProperty('visibility');
  }

  function aggancia(radice) {
    if (agganciato) return;
    agganciato = true;
    radice.addEventListener('click', function (ev) {
      var t = ev.target;
      if (ev.isTrusted && t && t.closest && t.closest('.chat-player-start .animated-button')) ricordaAvvio();
    }, true);
    var host = document.querySelector('algho-viewer');
    if (host) host.addEventListener('alghoPreSendMessage', ricordaAvvio);
  }

  function marca(radice) {
    try {
      aggancia(radice);
      if (!radice.querySelector('.chat-panel-container')) {
        var c0 = radice.querySelector('.chat-body');
        if (c0) c0.classList.remove('mr-avvio-attivo');
      }
      radice.querySelectorAll('.chat-panel-container').forEach(function (pan) {
        var avvio  = !!pan.querySelector('.chat-player-start');
        var lingue = !!pan.querySelector('.language-title, li.language-item');
        pan.classList.toggle('mr-avvio', avvio);
        pan.classList.toggle('mr-lingue', !avvio && lingue);
        if (avvio) saltaAvvio(pan); else if (pan.classList.contains('mr-avvio-salta')) mostra(pan);
        // P195: la schermata di avvio ha un header suo (etichetta, mappamondo,
        // chiusura). Quello della chat resta visibile sotto e si vedono due
        // mappamondi e due chiusure sovrapposte: finche' c'e' l'avvio, via.
        var corpo = radice.querySelector('.chat-body');
        if (corpo) corpo.classList.toggle('mr-avvio-attivo', avvio);
        // P198 (MCR-4641): il player non marca la lingua in uso, quindi la
        // riga con la spunta e il fondo grigio del mockup la segniamo noi.
        if (lingue) segnaLinguaInUso(pan);
      });
    } catch (e) { segnala('pannello', e, 'avvio o lingue'); }
  }

  // nome inglese della lingua, com'e' scritto nell'attributo "content" del
  // bottone di ogni riga del pannello
  var NOME_LINGUA = { it: 'Italian', en: 'English', fr: 'French', de: 'German',
                      es: 'Spanish', ja: 'Japanese', ko: 'Korean' };

  function segnaLinguaInUso(pan) {
    try {
      var host = document.querySelector('algho-viewer');
      var l = String((host && host.getAttribute('language')) || 'it').slice(0, 2).toLowerCase();
      var nome = NOME_LINGUA[l];
      if (!nome) return;
      pan.querySelectorAll('li.language-item').forEach(function (li) {
        var b = li.querySelector('button');
        var c = b && (b.getAttribute('content') || '');
        li.classList.toggle('mr-lingua-attiva', c === nome);
      });
    } catch (e) { segnala('pannello', e, 'lingua in uso'); }
  }

  function misuraRicomincia(radice) {
    try {
      var b = radice.querySelector('.header-chat .mr-ricomincia');
      var titolo = radice.querySelector('.header-chat .header-title');
      if (!titolo) return;
      var largo = b ? Math.ceil(b.getBoundingClientRect().width) : 0;
      // 16px di respiro fra mappamondo e "Ricomincia"
      titolo.style.setProperty('--mr-ricomincia-w', largo ? (largo + 16) + 'px' : '0px');
    } catch (e) { segnala('pannello', e, 'Ricomincia'); }
  }

  Widget.aOgniCambio(function pannello(r) { marca(r); misuraRicomincia(r); });
})();

// ============================================================
// 20. BENVENUTO NELLA LINGUA DELLA PAGINA (P200, MCR-4654)
// Il messaggio di benvenuto della chat e' impostato sul composer in un'unica
// lingua (italiano) e compare cosi' su tutti i mercati: su /en-us/ il cliente
// vede l'header in inglese e il primo messaggio in italiano. Finche' il
// composer non accetta un testo per lingua, lo traduciamo qui. Si sostituisce
// solo se il testo e' ESATTAMENTE quello italiano configurato: se un domani
// arriva gia' tradotto, non tocchiamo niente.
// ============================================================
(function benvenutoTradotto() {
  var BENV = {
    it: 'Ciao! Richiedi informazioni sul tuo ordine, crea look o lasciati ispirare dalle ultime tendenze.',
    en: 'Hi! Ask about your order, create looks or get inspired by the latest trends.',
    fr: 'Bonjour ! Demandez des informations sur votre commande, composez des looks ou laissez-vous inspirer par les derni\u00e8res tendances.',
    de: 'Hallo! Fragen Sie nach Ihrer Bestellung, stellen Sie Looks zusammen oder lassen Sie sich von den neuesten Trends inspirieren.',
    es: '\u00a1Hola! Consulta tu pedido, crea looks o d\u00e9jate inspirar por las \u00faltimas tendencias.',
    ja: '\u3053\u3093\u306b\u3061\u306f\u3002\u3054\u6ce8\u6587\u306e\u78ba\u8a8d\u3001\u30eb\u30c3\u30af\u306e\u4f5c\u6210\u3001\u6700\u65b0\u30c8\u30ec\u30f3\u30c9\u306e\u3054\u63d0\u6848\u3092\u627f\u308a\u307e\u3059\u3002',
    ko: '\uc548\ub155\ud558\uc138\uc694! \uc8fc\ubb38 \ud655\uc778, \ub8e9 \uc81c\uc548, \ucd5c\uc2e0 \ud2b8\ub80c\ub4dc \uc601\uac10\uc744 \ub3c4\uc640\ub4dc\ub9bd\ub2c8\ub2e4.'
  };
  var lingua = linguaPagina();
  if (lingua === 'it') return;                 // in italiano va gia' bene
  var nuovo = BENV[lingua];
  if (!nuovo) return;
  var ITA = BENV.it.replace(/\s+/g, ' ').trim();

  function traduci(radice) {
    try {
      radice.querySelectorAll('.other-message .message-text, .other-message .message-content p').forEach(function (el) {
        if (el.getAttribute('data-mr-benvenuto')) return;
        var t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t === ITA) { el.textContent = nuovo; el.setAttribute('data-mr-benvenuto', '1'); }
      });
    } catch (e) { segnala('benvenuto', e); }
  }

  Widget.aOgniCambio(traduci);
})();

// ============================================================
// 21. TITOLO DELLA SCHERMATA D'AVVIO SU PIU' RIGHE (MCR-4846, P264)
// Il player mette tutto start-message in un solo paragrafo; il foglio del tema
// ingrandisce la prima riga (::first-line) in un box di 300px. Con il nome nuovo
// ("Ciao, sono l'Assistente AI di Marni", in giapponese 460px a 24px) la frase
// andava a capo e il pezzo sotto restava piccolo. Qui la frase prima dell'a-capo
// va in un elemento suo, grande anche su due righe, e il resto resta sotto. Il
// player rimette il testo quando ridisegna la schermata: si rifa' a ogni
// cambiamento del widget.
// ============================================================
(function titoloAvvio() {
  var CSS =
    '.chat-player-permission-text.mr-avvio-diviso::first-line{font-size:inherit;line-height:inherit}' +
    '.mr-avvio-titolo{display:block;font-size:24px;line-height:30px;margin-bottom:12px}' +
    '@media (max-height:620px){.mr-avvio-titolo{font-size:20px;line-height:26px;margin-bottom:8px}}';
  function dividi(radice) {
    var testi = radice.querySelectorAll('.chat-player-permission-text');
    if (!testi.length) return;
    if (!radice.querySelector('style[data-mr-avvio]')) {
      var st = document.createElement('style'); st.setAttribute('data-mr-avvio', '1'); st.textContent = CSS; radice.appendChild(st);
    }
    Array.prototype.forEach.call(testi, function (p) {
      if (p.querySelector('.mr-avvio-titolo')) return;
      var t = p.textContent || '', i = t.indexOf('\n');
      if (i < 1) return;
      var a = document.createElement('span');
      a.className = 'mr-avvio-titolo';
      a.textContent = t.slice(0, i);
      p.textContent = '';
      p.appendChild(a);
      p.appendChild(document.createTextNode(t.slice(i + 1)));
      p.classList.add('mr-avvio-diviso');
    });
  }
  Widget.aOgniCambio(dividi);
})();

// ============================================================
// 22. OPZIONI DEL COMPOSER: LA BOLLA DEL CLIENTE NELLA LINGUA DELLA PAGINA (MCR-4834, P268)
// Ogni opzione del composer (Si'/No dei consensi, proposte del benvenuto, "Donna/Uomo" dei flussi) arriva con due
// testi: optionText, tradotto da Algho e mostrato sul bottone ("Yes", "はい"), e optionValue, il valore italiano
// che il bot riceve ("Sì", "Come posso effettuare un reso?"). Al clic il player mette nella bolla del cliente
// optionValue: su /en-us/ e /ja-jp/ il cliente toccava "Yes" e leggeva "Sì" (misurato sulle conversazioni del 24/11,
// history di Algho: optionsTranslated). Il valore inviato al bot resta quello italiano, che e' giusto: qui cambia
// solo il testo che il cliente vede. La coppia valore -> testo si impara al clic e si tiene per la sessione, cosi'
// la cronologia che il player ridisegna dopo un cambio pagina resta tradotta.
// ============================================================
(function opzioniTradotte() {
  var lingua = linguaPagina();
  if (lingua === 'it') return;                 // in italiano valore e testo coincidono
  var CHIAVE = 'mr_opzioni_' + lingua;
  var ATTESA = 4000;                           // la bolla compare subito dopo il clic
  var mappa = {};
  try { mappa = JSON.parse(sessionStorage.getItem(CHIAVE) || '{}') || {}; } catch (e) { mappa = {}; /* storage non disponibile: si traduce solo dopo il clic */ }
  function salva() {
    try { sessionStorage.setItem(CHIAVE, JSON.stringify(mappa)); } catch (e) { /* storage non disponibile: la mappa resta in memoria */ }
  }
  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  var ultimo = null;                           // { testo, quando }: l'ultima opzione toccata

  // i bottoni da non contare: il campo di scrittura e il suo invio (il testo scritto dal cliente non si tocca),
  // la testata, il microfono, e i nostri elementi mr-, che mandano gia' il messaggio che vogliono
  var ESCLUSI = /\bmr-|input|textarea|footer|send|keyboard|header|toolbar|mic|menu|close/i;
  Widget.quando(function (radice) {
    radice.addEventListener('click', function (ev) {
      try {
        var path = ev.composedPath ? ev.composedPath() : [];
        var scelto = null;
        for (var i = 0; i < path.length && path[i] !== radice; i++) {
          var el = path[i];
          if (!el || !el.getAttribute) continue;
          var tag = String(el.tagName || '').toUpperCase();
          var cls = typeof el.className === 'string' ? el.className : '';
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'FORM' || ESCLUSI.test(cls)) return;
          if (!scelto && (tag === 'BUTTON' || el.getAttribute('role') === 'button' || /option|suggestion|chip/i.test(cls))) scelto = el;
        }
        var t = scelto ? norm(scelto.textContent) : '';
        if (t && t.length <= 200) ultimo = { testo: t, quando: Date.now() };
      } catch (e) { segnala('opzioni', e, 'clic'); }
    }, true);
  });

  function traduci(radice) {
    try {
      var mie = radice.querySelectorAll('.myself-message');
      for (var k = 0; k < mie.length; k++) {
        var m = mie[k];
        var box = m.querySelector('.message-text') || m;
        var t = norm(box.textContent);
        if (!t || m.__mrOpzione === t) continue;
        // la bolla appena comparsa dopo il clic su un'opzione, con un testo diverso dal bottone: e' il valore
        // (solo l'ultima bolla: se il player ridisegna la cronologia, le vecchie non prendono il clic di adesso)
        if (!m.__mrOpzione && k === mie.length - 1 && ultimo && Date.now() - ultimo.quando < ATTESA) {
          if (t !== ultimo.testo) { mappa[t] = ultimo.testo; salva(); }
          ultimo = null;
        }
        var nuovo = mappa[t];
        // solo testo semplice (o un solo paragrafo): una bolla con altri elementi non si riscrive
        if (nuovo && box.children.length <= 1) {
          var dove = box.children.length === 1 && box.children[0].children.length === 0 ? box.children[0] : (box.children.length ? null : box);
          if (dove) { dove.textContent = nuovo; t = nuovo; }
        }
        m.__mrOpzione = t;
      }
    } catch (e) { segnala('opzioni', e, 'bolla'); }
  }
  Widget.aOgniCambio(traduci);
})();


// ============================================================
// 23. RITOCCHI UI DEL 15/12/2026 (prove su staging, MCR-4890 MCR-4933 MCR-4889 MCR-4908)
// Regole che valgono subito, senza aspettare il tema che Algho serve col player:
//  - niente quadratino del bot davanti a una bolla che comincia con una card, un carosello o il riquadro
//    dell'ordine (il marcatore nascosto .mr-r fa fallire il vecchio :only-child del tema): era il «■ vuoto»;
//  - card link senza foto: via l'icona catena, resta solo la freccia ↗ (MCR-4890, come il Figma);
//  - la miniatura Marni delle card FAQ dentro lo script (96 px, 4 KB): quella su github.io restava un
//    quadrato grigio sul sito.
// ============================================================
(function ritocchi1512() {
  var MINI = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAYKADAAQAAAABAAAAYAAAAAD/wAARCABgAGADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9sAQwAEBAQEBAQGBAQGCQYGBgkMCQkJCQwPDAwMDAwPEg8PDw8PDxISEhISEhISFhYWFhYWGRkZGRkdHR0dHR0dHR0d/9sAQwEEBQUHBwcMBwcMHhQRFB4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4e/90ABAAG/9oADAMBAAIRAxEAPwDJi+JnjGaNyurXQZCMnzW7/jXmPii8udTuxcXchlmmyzSPuJLE87if517knwvtkjdV8Q6UzFs5Nwucj1yvWqV98LYD+/fW9Jk8pSQq3K5fuQAQOT0ByOetRTko6s6qkeZ6bHnPw3QNqVyjqvmxwsVAXnggkHkZBGQc9q6658LX9zcTXluECyqdpDEdT0xt4I7jtXYeHvAMWh6h/ag1TT5/KjMZjgnV3YEABgqnkjueuATXbBY0+bI2seenHofx7/hWOLtVkmzbDx5I2R5ZaaVNYaY1vcESMFZmOOAWOQAT2x3Nc34S8eeKNHf+zNOvWtrcB2KiQRx7yuQfQdQOvJFeuasInjeNDneCPr3GPqM1xngjwNDqiNFfzW1tJCHJac7QwJAXBxyQc5HpiuOUUrOKO2NmrSZO3xQ8Yvc28X9qyYkWDPluX5fAKtjABHOR1Heuq8Q+MfGFk0L2eoXDoyHdtZj83GOBzU8nwqt2uIJINW09AjIxAk67SDwcdeD+dd//AMIvalFH9pWbBeP9b36elbxTa1RhPkvZM8p0Lxn42nmke8vrsRgYUMXGTn345yMU3xN438Y6dFBJb6nODKSnEjDLAE5AweOnOfwr1J/Ctoyhf7VswFOf9bXiHid7cavNp1yS8CorK6kFA24qSD1wQfx46VSvFWRMVFv3jRm8UeINc8LTPdXlxdgbwI5CcFkJwSCSDgjgn8s184yXcoP+ubeefvEY9s+tfRVnJbQ6CzuUCkyhQOdxJOAAASSfQD3r530zTJdTvoLUssXmuqmRyAi5OMsTwAOp9q9HC1PZ3TOHE01O1j//0PMoFnW6KXTNHG8nL4JUAkc8YOMc9BmvSLvw54JeNXk8TADHU28v14x0rB8B6GvirTpLm8vZoPs7hAUtnnHIB5ZOVx6d+tXvFPgW50xoZLK+W+ikU5VoZI29SSrKCAAOTnjIrjW2h6D1kXdJsPBlnercW3iNFeEhhJ5EpzgEYwegPOfrx6V2mpalp62C3OhakNRYttdVidcLg8/McdeMda8S0jw+kepG11bzrSOVMKyRmQAsCFIXIJBPUDJ4OATV+00fxF4e1R4rESXEYLKHWKTy3Xgg4YA9+4BBqmuZabhFtPU6ga/drdxfawUjRss2DwB3x3rtdI8SeFbm5VLrUVgjwTvCMfpxjvXFaFaanc6vYyanbkxvModWiIXGcEMDkY+te62+i+FFP/HhZf8AfEdTBPW5pNrRopR6v4ETga5nuf3L1h/avC21xFr5I5Kj7PJ3zgZJ/WvQo9I8K8D+z7LJOP8AVx59u1fLc9vPvvPssNwZUaQoBA4TIJKjOAMelW0Qn5npFy9nGzzR6j51vGiksEKl2I5VVJySD36d68w1+6/tl2ns2EjRyLGihTjAAOWbPOCcAd8ZrS0jRNU8Szg3sn2FYgqssm+PchxuCZUjJxyTXq2m6b4X8KySLZ6o1k8oAZXkgY7R0IEkZ7jtilG61BvoeQ6XM1jGLO6mVZpMoWILbAx52gDA68gdQM8nFaQ8E+A4E/e+J4VOMAiGYfzAqtr11qmteIDqWkWdxcplVEs6IM7DjgIoVhxxgcjHWuq1PTtW1vSYbbxXNaWMjt5yR7BayrgEEMBDzjjPJFU5Nu7J5Ukkj//RteE/Flto0d1DG8tpukG4WwEeflHLAYBIzwa1tb8f3keoWkljqd6qPCysxZWP3h1DZBABJHGa8g1a2/sbWNW00ksba7kjye4UlVJ+oArldXv382xUSeWNzdzyMgYOOo4rzoxfLdM9aUk58tj638Ha/FrmoTxXd7dXcuFZRMse07c9SBkEZyMEY6V6Z5Kf3eM4FfLnwpvTJ4gmbIzHbEkDnlsDn35qDWr3V4dcvobe/nSNEZlXzXwCWzkYPHWueviVRScuppGlzSaifSWpW8UaGTGCvPHBHbIr5nbx38ShMzWSs8R+6wjznj1H9K9C8JXV5L4elkup3mOXGWYsei4wSSeDmmeCPDmjaroyXGo6nNZybiixq6AERorMQGBJwCSSDwOTWVetJxjKHU68LTg21UOZ0Xxt8Q59Qij1Uulu5VGLAAfM6jHQckE4PNfRsUCCEYUEkAj+deM+LdF0TSPsEmnalLeGS5gDAsj7VLKynCgYDdvUcipPifcX9rPpIs55IAzEOEdlzynUAjPfr6mqoVZcjlInFRgmuQ9YkgVQZMYycYOf5DoKwbq403T9ct7o2qXN6V2oZ1BixjAAYjIYHoOnOSK888Cm5e6iuZrqSfzITuDyM3zZGQQxIBGMdBW143uoLW3tLnDNcvJtUPnYE5YtsztLAjAJHAJ/DWniFOm6kUc0ad58h295PJcmW4vRBHJhty2xBVdgPAIAGQBgj14Ned3+u+Fbjw/HFaySJeyuI/PvXMu1GG1sKCVAYE4GOD9KboNxPe+Dna9LxmZpWJHykRsTtAxjAwcivlDWrzZpjtvO7cpxg564/P8AnWrcnKyMtEtdT//S5Lx0Efxl4iePDK1yWDKcjvnkdw2QfcGvH/FC3QltBAuSAW44xz15xXYrdTX99qupz4j+2MJvLBJVC4JIBJJPJ/HrVG6sJr+WJ2XYqKRkjBOTngHp+P6120cC3Lksc9bHRSUzuvge8iatfG8IDPbgAkg5+Ze9eq3vhWK8vp7xoYmMg2lsyA7e2cOB+leT+BEWy1wRQrt8yFwSepxg85+nSvb4r4hQ5xjkYHsf1rHF4KCnyyVzswmJlOnzplWDQ49K0SWygl+zpGxmAiJOe5U7ixIY9efpXzxZ+JfEVrcxaVpF40YcqkcYCfekVVIBYHGRgHJxivpC7u0eDy2IUuQAp44JAArz298IW0yzS2+lQmfBCOQQQw4BBHQjtXxee42lgnTU1ufT5ZCVTmsUYdC+IFzcQtrTo8ELRtgyw5HlspGApBOACB+le663p+l659nluVWQwjKhgeM45GDkdB1r5pj8K6/BfW0k0e1BNGxO7sGBPbBr6ASdQilicEckevUCu7Ka1HEwk6eqIzKnKEopsl0rw/pulXDXllCkbEYcoCMjOcHJP8q434qao9xHp8EIXYvmO5JOQFGPQ8cnPviuv/tParIgIJ444/nXA+Konu7ea0tR5khiZQcH5Sx5GByRivpKOBjUfJFHz9XF+xXtLmp4Tvjd+Akt3bc8aTKrAdlJC5HTgAAmvkWWLV7ELdIn2kRsD5Zy2eRjjnpnI4r6r8NwNpXhmOF8iRYJFcdMH5ieoyck14dFJJgemOoP9K9LBZZGopQmeVjszdLlnHqf/9PmdP8AD6W0Ye4jBkwBk4PA6cdjirT2cQ/h788AV0Jh1GXmKGR8nrsb9KhfSNXkPNqwHYkgfzINfpE5Uo6XR+cwVWWyZyz2yoweEFG7MpIPocEYNNVJzgNNLgcj52wPpzXVDw3qrH5hGvH8Tj+mafF4aufmLzwrj1Yn+grmdahfVo640cQtkzmlQtNHJLNKTGQyku2ODkcE469jXXxeIdQQY+0P78jp+XWox4Xcj57yIDPOAaf/AMI0hIH21Pc7T+hzXFXhga1vawT+X/AOyl9dp/BJr5kja3czjY88m3HPPH8qrQ2qyfKlxLgknBduv58VbXw6mcC8XPQ/IR/WryeHygwt8n1Kn/HGadCOCo6Uopei/wCAFWOLqW5238xLXQUYAm4cd8lyT/OrzaNDAGk805xySeT7ZyadFo9yDlL2PPTkN3qyNIvD9+7hbPODnH8q6lXorW5zvDV2rNficPcyW1vdfZ77zEhkYAMG45PIwCACR+fbniurXwx8PyPkjcAdMD+fzVaPhl5c+c9tKOOCT+uQauW/hqAHkW3YEZ/+tRUrUHbllYilQxMfijc//9S5fePYIiVaVU4P3pVH6DmuUuPiLaZ5uE/4Dvf+XFeEO3AI6+44pgUMOucHn0+lfpKw1JaKJ+fe3rS1cj2OT4kQZ+RnP+7GOn/AjVT/AIWC0koCLMFzgsSqr+gJNeYIOOcY9KxPEGoiKwt44CAfOfcR1yoAH8zXHj6kcPS5oLU7MBRliKvLOWiPdJ/EN9ckC3vzEp4IGSfxJH8hV61tbu7HmTeIRHyR80pXtnpgdq+d7PxU6oBMeQAMnn8avnxdCcKB36n6Yr4SrWrTd5M+6o0aNNJRie9XEs2njdDryTsOcFyw+h7/AJVFD4k1S5t1ltpwo+6SCzcjqBux/LpXgk/igTAhTgegrr/C97eXvhPXr2HIFqDtI/hJQnP1JxzTjiK0Y8qkEsPQnNScdj1uwl8U3afaYr5jEMjO9Rn8BVpPEmrWkhjuZZJQOwx19Qcj8iK+cdL8WzQW6pKxPAHBPp39a2x43ix3U+uaI160HdSKlRozVnE93iuNW1hm826mjjPKgsEUD04IzjuTk1y1/f3fh6ZY7y8huFdsB4Wxtz03ck5984NeTy+NW2naxbOcEnpXK6p4jmuY3LHkrjjp1zUNzm25MtezglGKP//Z';
  var P = '.container-message-display .other-message .other-message-body .message-text > .p';
  var CSS =
    P + ':has(> :is(.mr-card-azione,.mr-carosello,.mr-card,.mr-ordine,.mr-ordine-box,.mr-ordine-consegna,.mr-azioni,.mr-chips):first-child)::before,' +
    // 17/12 (screenshot MCR-4971): il riquadro del totale (nascosto finche' lo script non lo riempie) davanti a «Vai al carrello»
    P + ':has(> .mr-carrello-totale:first-child)::before,' +
    P + ':has(> div:first-child > :is(.mr-carosello,.mr-card-azione,.mr-ordine-box):first-child):not(:has(.mr-intro))::before{display:none!important}' +
    '.message-text .mr-card-azione:not(:has(.mr-card-azione-foto))::before,.mr-card-azione:not(:has(.mr-card-azione-foto))::before{content:none!important;display:none!important}' +
    '.message-text .mr-card-azione:not(:has(.mr-card-azione-foto)):not(:has(.mr-card-azione-freccia))::after,' +
    '.mr-card-azione:not(:has(.mr-card-azione-foto)):not(:has(.mr-card-azione-freccia))::after{content:"↗";margin-left:auto;padding-left:12px;flex:none;font-size:16px;line-height:1}' +
    // 16/12 (screenshot di Martina): spazio fra il testo e la griglia delle card (il tema le attaccava: margin-top 0)
    '.message-text .mr-intro ~ .mr-carosello,.message-text p ~ .mr-carosello,.message-text .mr-intro ~ div > .mr-carosello:first-child{margin-top:16px!important}' +
    // MCR-4795 (Martina 15/12): il totale dell'ordine e' la seconda riga della card, mai attaccato al numero
    '.mr-card-azione-testo:has(.mr-card-media-riga){display:block!important}' +
    '.mr-card-media-riga{display:block!important;margin-top:2px;color:#757575;font-size:12px;line-height:16px}' +
    '.message-text .mr-card-media .mr-card-azione-foto--marni,.mr-card-media .mr-card-azione-foto--marni{background:#F2F2F2 url("' + MINI + '") center/cover no-repeat!important}';
  function applica(radice) {
    if (radice.querySelector('style[data-mr-1512]')) return;
    var st = document.createElement('style'); st.setAttribute('data-mr-1512', '1'); st.textContent = CSS; radice.appendChild(st);
  }
  Widget.aOgniCambio(applica);
})();

// ============================================================
// 24. RITOCCHI DEL 16/12/2026 (lista UI di Martina)
//  - MCR-4944 MCR-4834 MCR-4882: le 4 chip di benvenuto mandano al bot il valore italiano (optionValue), e la bolla del
//    cliente lo mostrava in italiano anche su /ja-jp/, /en-us/, /fr-fr/. Qui la bolla prende il testo della lingua della
//    pagina, anche nella cronologia ripristinata; e il bottone coreano ancora in italiano prende il suo testo.
//  - MCR-4864 MCR-4896: «Sì» e «NO» scritti in modo diverso (la traduzione del player): tutte le risposte brevi dei
//    bottoni (Sì, No, Yes, Oui, Non...) con la sola iniziale maiuscola.
//  - MCR-4934: sotto il messaggio «nessun operatore disponibile» il bottone verso il modulo di contatto del mercato.
// ============================================================
(function ritocchi1612() {
  var lingua = linguaPagina();
  var CHIP = {
    'Dove si trova il mio ordine?': { en: 'Where is my order?', fr: 'Où se trouve ma commande ?', de: 'Wo befindet sich meine Bestellung?', es: '¿Dónde está mi pedido?', ja: '私の注文はどこにありますか？', ko: '내 주문은 어디에 있나요?' },
    "Ho bisogno d'aiuto con la taglia": { en: 'I need help with the size', fr: "J'ai besoin d'aide avec la taille", de: 'Ich brauche Hilfe mit der Größe', es: 'Necesito ayuda con la talla', ja: 'サイズについて助けが必要です', ko: '사이즈 선택을 도와주세요' },
    'Ispirami con le novità Marni': { en: 'Inspire me with the latest from Marni', fr: 'Inspire-moi avec les nouveautés Marni', de: 'Inspiriere mich mit den Neuheiten von Marni', es: 'Inspírame con las novedades de Marni', ja: 'Marniの最新情報で私をインスパイアして。', ko: 'Marni의 신상품으로 영감을 주세요' },
    'Come posso modificare o restituire il mio ordine?': { en: 'How can I modify or return my order?', fr: 'Comment puis-je modifier ou retourner ma commande ?', de: 'Wie kann ich meine Bestellung ändern oder zurückgeben?', es: '¿Cómo puedo modificar o devolver mi pedido?', ja: '注文を変更または返品するにはどうすればよいですか？', ko: '주문을 어떻게 변경하거나 반품할 수 있나요?' }
  };
  var BREVI = /^(s[iìí]|no|yes|oui|non|ja|nein|ok)$/i;
  var CONTATTI = { it: 'Contattaci', en: 'Contact us', fr: 'Nous contacter', de: 'Kontakt', es: 'Contáctanos', ja: 'お問い合わせ', ko: '문의하기' };
  var RX_NESSUNO = /(Contattaci|Contact us|Contactez-nous|Kontaktiere uns|Contáctanos|お問い合わせ|문의하기)[\s\S]*marni\.com|marni\.com[\s\S]*(お問い合わせ|문의하기)|modulo di contatto|contact form|formulaire de contact|Kontaktformular|formulario de contacto|お問い合わせフォーム|문의 양식/i;
  // il «No» dei consensi tradotto dove il player lascia l'inglese (ja-jp: «はい» / «NO»)
  var NO = { ja: 'いいえ', ko: '아니요' };
  // MCR-4934 MCR-4896: modulo dell'operatore (nome + Conferma) e bottoni Si'/No come gli altri bottoni Marni
  var CSS16 =
    '.other-message-form .form-field{margin:0 64px 0 40px!important;padding:0!important;background:transparent!important}' +
    '.other-message-form .form-field input{width:100%!important;height:40px!important;box-sizing:border-box!important;background:#FFFFFF!important;border:0!important;border-bottom:1px solid #CCCCCC!important;border-radius:0!important;padding:0!important;font:inherit!important;font-size:14px!important;color:#0D0D0D!important}' +
    '.other-message-form .form-field input:focus{border-bottom-color:#0D0D0D!important;outline:none!important}' +
    '.other-message-form .form-action,.other-message-form .message-form-actions,.other-message-form .message-form-option-content,.other-message-form .message-form-option-items{background:transparent!important;margin:0!important;padding:0!important;justify-content:flex-start!important}' +
    '.other-message-form .form-field ~ .form-action{margin:16px 64px 24px 40px!important}' +
    '.other-message-form .message-button button{height:40px!important;padding:0 24px!important;background:#FFFFFF!important;border:1px solid #0D0D0D!important;border-radius:0!important;color:#0D0D0D!important;font:inherit!important;font-size:14px!important}' +
    '.other-message-form .message-button button[disabled]{border-color:#CCCCCC!important;color:#8C8C8C!important}' +
    // MCR-4880 (17/12): al passaggio alla Live Chat l'agente non scrive nulla (parla Algho): la sua bolla vuota non si vede
    '.other-message:has(.mr-op-vuoto),.message-container:has(.mr-op-vuoto){display:none!important}';
  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  function foglia(el) {   // l'elemento piu' interno che contiene il testo (per non togliere icone o strutture)
    while (el && el.children && el.children.length === 1) el = el.children[0];
    return el && el.children && el.children.length === 0 ? el : null;
  }
  function applica(radice) {
    try {
      if (lingua !== 'it') {
        // bolle del cliente e bottoni ancora in italiano
        var cand = radice.querySelectorAll('.myself-message .message-text, button, [role="button"]');
        for (var i = 0; i < cand.length; i++) {
          var t = norm(cand[i].textContent), tr = CHIP[t] && CHIP[t][lingua];
          if (!tr) continue;
          var f = foglia(cand[i]);
          if (f) f.textContent = tr;
        }
      }
      // Si'/No con la sola iniziale maiuscola
      var bt = radice.querySelectorAll('button, [role="button"]');
      for (var j = 0; j < bt.length; j++) {
        var cls = typeof bt[j].className === 'string' ? bt[j].className : '';
        if (/\bmr-/.test(cls)) continue;
        var s = norm(bt[j].textContent);
        if (!BREVI.test(s)) continue;
        var giusto = s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
        if (/^no$/i.test(s) && NO[lingua]) giusto = NO[lingua];
        // i bottoni dei consensi sono card-item con dentro .card-title e un input radio: il testo sta in .card-title
        if (s !== giusto) { var g = bt[j].querySelector('.card-title, .focused') || foglia(bt[j]); if (g) g.textContent = giusto; }
      }
      // nessun operatore: il bottone verso il modulo di contatto del mercato
      if (!radice.querySelector('style[data-mr-1612]')) { var st = document.createElement('style'); st.setAttribute('data-mr-1612', '1'); st.textContent = CSS16; radice.appendChild(st); }
      var bot = radice.querySelectorAll('.other-message .message-text > .p');
      for (var k = 0; k < bot.length; k++) {
        var p = bot[k];
        if (p.querySelector('[data-mr-contatti]')) continue;
        var mt = p.parentNode;
        var intent = mt && mt.getAttribute ? String(mt.getAttribute('content') || '') : '';
        // il messaggio dell'intent (non la domanda del nome che lo segue) o, se l'intent cambia nome, il testo
        var eIntent = /operatori non disponibili/i.test(intent) && !/\?\s*$/.test(norm(p.textContent));
        if (!eIntent && !RX_NESSUNO.test(p.textContent || '')) continue;
        var loc = (location.pathname.match(/^\/([a-z]{2}-[a-z]{2})\//i) || [null, lingua === 'it' ? 'it-it' : 'en-gb'])[1].toLowerCase();
        var a = document.createElement('a');
        a.className = 'mr-card-azione';
        a.setAttribute('data-mr-contatti', '1');
        a.href = '/' + loc + '/help?content=help-contact-us';
        a.target = '_self';
        var sp = document.createElement('span'); sp.className = 'mr-card-azione-testo'; sp.textContent = CONTATTI[lingua] || CONTATTI.en;
        a.appendChild(sp);
        p.appendChild(a);
      }
    } catch (e) { segnala('ritocchi', e, '1612'); }
  }
  Widget.aOgniCambio(applica);
})();


// ============================================================
// 25. RITOCCHI DEL 23/12/2026 (video del 23/12: «aggiungila al carrello»)
//  - la card del capo resta a meta' riga anche dopo l'aggiunta: la riga «Aggiunto al carrello: ...» scritta dallo script
//    dentro .mr-wrap faceva cadere la regola «card + bottone» e la card si allargava a tutta la bolla;
//  - 12 px fra la card e quello che le sta sotto (esito, errore, bottone), come nel Figma: prima l'esito era attaccato
//    al prezzo.
// ============================================================
(function ritocchi2312() {
  var W = ['.mr-wrap', '.message-text .mr-wrap'];
  var S = '.container-message-display .other-message .other-message-body .message-text .p ';
  var M = '.container-message-display .message-container';
  var T = '.other-message .other-message-body .message-text > .p';
  var CONT = ':is(a.mr-card-media,a.mr-card-azione,.mr-wrap,.mr-carrello-totale,.mr-carosello)';
  var CSS =
    W.map(function (w) { return w + ' > .mr-card:first-child:has(~ .mr-aggiungi)'; }).join(',') +
    '{width:50%!important;max-width:210px!important}' +
    W.map(function (w) { return w + ' > .mr-esito-taglia,' + w + ' > .mr-esito-aggiungi'; }).join(',') +
    '{margin:12px 0 0!important}' +
    W.map(function (w) { return w + ' > .mr-card + .mr-btn-largo:not(.mr-aggiungi--fatto)'; }).join(',') +
    '{margin-top:12px!important}' +
    // testo -> card/bottone che lo segue: 12 px (il testo ha 8 px sotto; i margini si sommano al piu' grande). Il carosello resta a 16
    // (ritocchi del 16/12)
    '.message-text .mr-intro + :is(.mr-wrap,.mr-card-media,.mr-card-azione,.mr-btn-largo,.mr-azioni,.mr-carrello-totale:not([hidden])),' +
    '.message-text .mr-intro + div > .mr-wrap:first-child{margin-top:12px!important}' +
    // 23/12/2026 (prove su staging con il tema Algho vero): il tema ha
    // «.container-message-display .other-message .other-message-body .message-text > .p p {margin:0!important}», piu' specifica
    // delle regole sopra: l'esito «Aggiunto al carrello» restava attaccato al prezzo e «Il tuo carrello (n)» al riquadro del totale.
    // Qui le stesse spaziature con il prefisso del tema (specificita' piu' alta), piu' i 12 px fra «Vai al carrello» e la card e
    // fra le card e il testo che le segue
    [S + '.mr-wrap > p.mr-esito-taglia', S + '.mr-wrap > p.mr-esito-aggiungi'].join(',') + '{margin:12px 0 0!important}' +
    S + '.mr-carrello-totale p.mr-carrello-titolo{margin:0 0 12px!important}' +
    S + '.mr-carrello-totale .mr-box-totale{margin:0!important}' +
    [S + 'p.mr-intro + .mr-carrello-totale:not([hidden])', S + 'a.mr-card-media--carrello + .mr-wrap',
     S + '.mr-carrello-totale:not([hidden]) + a.mr-card-media--carrello'].join(',') + '{margin-top:12px!important}' +
    [S + '.mr-wrap + p.mr-intro', S + '.mr-descrizione-card + p.mr-intro', S + '.mr-carosello + p.mr-intro',
     S + 'a.mr-card-media + p.mr-intro'].join(',') + '{margin-top:12px!important}' +
    // 26/12/2026 (chat vera su staging): Algho divide la risposta in piu' bolle (testo / «Vai al carrello» / card). Fra due bolle
    // si sommavano 8 px sotto la bolla, 12 px sopra la successiva e il margine della card: 32 px fra «Sto aggiungendo…» e «Vai al
    // carrello». Quando la bolla che segue comincia con una card o un riquadro nostro (continua la risposta di prima), fra le
    // due restano i 12 px sopra la bolla; il carosello resta a 16
    M + ':has(+ .message-container ' + T + ' > ' + CONT + ':first-child) .other-message{margin-bottom:0!important}' +
    M + ':has(.other-message) + .message-container ' + T + ' > ' + CONT + ':first-child{margin-top:0!important}' +
    M + ':has(.other-message) + .message-container ' + T + ' > .mr-carosello:first-child{margin-top:4px!important}' +
    M + ' ' + T + ' > ' + CONT + ':last-child{margin-bottom:0!important}' +
    // la bolla con le sole card non ha il quadratino del testo, come quella di «Vai al carrello»
    M + ' ' + T + ':has(> :is(.mr-wrap,.mr-carrello-totale):first-child)::before{display:none!important}' +
    // la card non ha bordo sotto il prezzo: i 16 px di padding del corpo si sommavano ai 12 dell'esito o del bottone (28 px
    // dal prezzo). Con qualcosa sotto la card, dal prezzo restano i 12 px
    S + '.mr-wrap > .mr-card:not(:last-child) .mr-card-corpo{padding-bottom:0!important}' +
    // benvenuto -> primo bottone dei suggerimenti di Algho: 16 px di margine della lista + 4 di padding = 20 (21,5 nelle prove).
    // 8 + 4 = 12, come il resto
    '.container-message-display .message-container .other-message .message-suggestion{margin-top:8px!important}';
  function applica(radice) {
    if (radice.querySelector('style[data-mr-2312]')) return;
    var st = document.createElement('style'); st.setAttribute('data-mr-2312', '1'); st.textContent = CSS; radice.appendChild(st);
  }
  Widget.aOgniCambio(applica);
})();

// ============================================================
// 26/12/2026 (prove su staging del 23/12): tornando sulla pagina la conversazione ripristinata mostrava, al posto di
// quello che il cliente aveva scritto, la domanda riformulata da Algho per il contesto: «la cerco rosa» diventava
// «Cerchi un colore preciso da abbinare al tuo cappotto? La cerco rosa.». Qui si ricorda il testo scritto davvero
// (sessione del browser) e, nello storico, la bolla del cliente che finisce con quel testo torna a mostrare solo quello
// ============================================================
(function testoClienteOriginale() {
  var CHIAVE = 'marni_testi_cliente';
  function leggi() { try { return JSON.parse(sessionStorage.getItem(CHIAVE) || '[]') || []; } catch (e) { return []; } }
  function scrivi(l) { try { sessionStorage.setItem(CHIAVE, JSON.stringify(l.slice(-60))); } catch (e) { /* storage non disponibile: resta il testo di Algho */ } }
  function pulito(t) { return String(t || '').replace(/\s+/g, ' ').trim(); }
  function norm(t) { return pulito(t).replace(/[\s.!?…。！？]+$/, '').toLowerCase(); }
  // le parole (da 3 lettere, o un carattere CJK) del testo scritto: tutte devono stare nella riformulazione
  function parole(t) { return (norm(t).match(/[\p{L}\p{N}]{3,}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || []); }
  function contiene(riformulato, scritto) {
    var p = parole(scritto), r = ' ' + norm(riformulato).replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';
    if (!p.length) return false;
    for (var i = 0; i < p.length; i++) if (r.indexOf(/[\p{L}\p{N}]{3,}/u.test(p[i]) ? ' ' + p[i] : p[i]) < 0) return false;
    return true;
  }
  function ricorda(t) { t = pulito(t); if (t) { var l = leggi(); l.push(t); scrivi(l); } }
  function aggancia(rad) {
    if (rad.__mrTestoCliente) return;
    rad.__mrTestoCliente = true;
    rad.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing) return;
      var c = ev.target && ev.target.matches && ev.target.matches('textarea, input[type="text"]') ? ev.target : null;
      if (c) ricorda(c.value);
    }, true);
    rad.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target : null;
      if (!t) return;
      if (t.closest('.mr-ricomincia')) { scrivi([]); return; }   // conversazione nuova
      if (t.closest('.toolbar-message-keyboard-send-button')) {
        var c = rad.querySelector('textarea, input[type="text"]');
        if (c) ricorda(c.value);
        return;
      }
      // i bottoni di Algho (consensi: .card-item del modulo; suggerimenti) e le nostre chip: la bolla del cliente e' il loro testo
      var b = t.closest('.other-message button, .message-suggestion button, .other-message-form .card-item, .mr-chips .mr-chip, .mr-chips button');
      if (b && !b.closest('.mr-wrap, .mr-carosello, .mr-card')) ricorda((b.querySelector('.card-title') || b).textContent);
    }, true);
  }
  function correggi(rad) {
    aggancia(rad);
    var l = leggi();
    if (!l.length) return;
    var bolle = rad.querySelectorAll('.myself-message .message-text .p > span');
    // dal fondo: l'ultima bolla e' l'ultimo testo scritto. Ci si ferma al primo paio che non torna (allineamento perso)
    for (var i = bolle.length - 1, j = l.length - 1; i >= 0 && j >= 0; i--, j--) {
      var s = bolle[i];
      if (s.children.length) break;
      if (norm(s.textContent) === norm(l[j])) continue;
      if (!contiene(s.textContent, l[j])) break;
      s.textContent = l[j];
    }
  }
  Widget.aOgniCambio(function (rad) { try { correggi(rad); } catch (e) { segnala('testo cliente', e, 'storico'); } });
})();

})();
