// SPDX-License-Identifier: GPL-3.0-only
// Jarvis-Fenster: spricht nur mit dem eigenen Kanal (gleiche Herkunft, Token im Kopf).
import { Orb, Meer } from "./orb.js";
import { Verlauf } from "./verlauf.js";
import { Seite, titelAus } from "./seite.js";
import { Vorleser, Ohr, Wachwort } from "./sprache.js";

const $ = (id) => document.getElementById(id);
const STATUS = {
  wartet: "Bereit",
  hoert: "Ich höre …",
  denkt: "Denke nach …",
  spricht: "Spreche …",
  braucht: "Ich brauche deine Freigabe",
};
const HINWEIS = $("hinweis").textContent;
const HINWEIS_WACH = "Sag „Hey Jarvis“ · Enter sendet · Esc stoppt";
const MAC = /Mac/i.test(navigator.platform || navigator.userAgent);

const token = holeToken();
const orb = new Orb($("orb"));
const meer = new Meer($("meer"), $("orb"));
const freigaben = new Map(); // request_id -> { karte, werkzeug }
const bekannt = new Set(); // ids schon gezeigter Nachrichten und Antworten
let zustand = "";
let denkt = false; // Nachricht gesendet, Antwort steht aus
let denktSeit = 0;
let hinweisUhr = 0;
let vorText = ""; // was schon im Feld stand, bevor das Mikrofon anging
let nachDemLaden = null; // was nach dem Laden des Sprachpakets weitergeht

const mitVorText = (text) => (vorText ? vorText + " " : "") + text;

const seite = new Seite({
  bereich: $("seite"),
  titel: $("seite-titel"),
  reiter: $("reiter"),
  inhalt: $("seite-inhalt"),
  kopieren: $("kopieren"),
  speichern: $("speichern"),
  schliessen: $("seite-zu"),
});
const vorleser = new Vorleser({ beiZustand: () => setzeZustand() });
vorleser.an = localStorage.getItem("jarvis-ton") !== "aus";
const verlauf = new Verlauf($("verlauf"), {
  beiDokument: (id) => seite.zeige(id),
  beiVorlesen: (id, text) => {
    vorleser.stopp();
    vorlesen(id, text, true);
  },
});
const ohr = new Ohr({
  beiText: (text) => {
    $("text").value = mitVorText(text);
    passeHoeheAn();
    orb.stoss(0.25);
  },
  beiFertig: (text) => {
    $("text").value = mitVorText(text);
    $("eingabe").requestSubmit();
  },
  beiZustand: (an) => {
    $("mikro").setAttribute("aria-pressed", String(an));
    $("mikro").title = an ? "Fertig gesprochen (Esc bricht ab)" : "Sprechen";
    $("text").placeholder = an ? "Ich höre zu …" : "Frag Jarvis …";
    if (!an) wachwort.fortsetzen(); // Diktat vorbei: wieder auf „Hey Jarvis“ hören
    setzeZustand();
  },
  beiHinweis: zeigeHinweis,
  beiRueckfrage: () => {
    nachDemLaden = null;
    frageSprachpaket();
  },
});
const wachwort = new Wachwort({
  sprichtGerade: () => vorleser.spricht,
  beiWach: () => {
    vorleser.stopp(); // „Hey Jarvis“ unterbricht auch das Vorlesen
    versteckeRueckfrage();
    vorText = $("text").value.trim();
    orb.stoss(0.6);
  },
  beiText: (text) => {
    $("text").value = text ? mitVorText(text) : vorText;
    passeHoeheAn();
    if (text) orb.stoss(0.25);
  },
  beiBefehl: (text) => {
    $("text").value = mitVorText(text);
    $("eingabe").requestSubmit();
  },
  beiZustand: () => {
    $("text").placeholder = ohr.aktiv || wachwort.wach ? "Ich höre zu …" : "Frag Jarvis …";
    zeigeWachwort();
    setzeZustand();
  },
  beiHinweis: zeigeHinweis,
  beiRueckfrage: () => {
    nachDemLaden = schalteWachwortEin; // nach dem Laden gleich weiter
    frageSprachpaket();
  },
});

function holeToken() {
  let t = location.hash.slice(1);
  if (t) {
    sessionStorage.setItem("jarvis-token", t);
    history.replaceState(null, "", location.pathname); // Token nicht sichtbar stehen lassen
  } else {
    t = sessionStorage.getItem("jarvis-token") || "";
  }
  return t;
}

function koepfe(json) {
  const k = { "X-Jarvis-Token": token };
  if (json) k["Content-Type"] = "application/json";
  return k;
}

// --- Zustand -------------------------------------------------------------

function setzeZustand() {
  let z = "wartet";
  if (freigaben.size) z = "braucht";
  else if (ohr.aktiv || wachwort.wach) z = "hoert";
  else if (vorleser.spricht) z = "spricht";
  else if (denkt) z = "denkt";
  else if (document.activeElement === $("text") && $("text").value.trim()) z = "hoert";
  if (z !== zustand) {
    zustand = z;
    orb.setzen(z);
    meer.setzen(z);
    document.body.dataset.zustand = z;
  }
  zeigeStatus();
}

function zeigeStatus() {
  let text = STATUS[zustand];
  if (zustand === "denkt" && denktSeit) {
    const s = Math.max(0, Math.floor((Date.now() - denktSeit) / 1000));
    if (s >= 60) text += " " + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") + " min";
    else if (s >= 3) text += " " + s + " s";
  }
  $("status").textContent = text;
}

function setzeDenkt(an, seit) {
  if (an && (!denkt || seit)) denktSeit = seit || Date.now();
  if (!an) denktSeit = 0;
  denkt = an;
}

function zeigeVerbindung(art, text) {
  $("verbindung").dataset.zustand = art;
  $("verbindung").textContent = text;
}

function grundHinweis() {
  return wachwort.an ? HINWEIS_WACH : HINWEIS;
}

function zeigeHinweis(text, bleibt) {
  const h = $("hinweis");
  h.textContent = text;
  h.dataset.art = "meldung";
  clearTimeout(hinweisUhr);
  if (!bleibt) {
    hinweisUhr = setTimeout(() => {
      h.textContent = grundHinweis();
      delete h.dataset.art;
    }, 7000);
  }
}

// --- Ereignisstrom vom Kanal ------------------------------------------------

async function verbinden() {
  if (!token) {
    zeigeVerbindung("fehlt", "kein Zugang – bitte Jarvis über ./jarvis starten");
    return;
  }
  const abbruch = new AbortController();
  let zuletzt = Date.now();
  const wache = setInterval(() => {
    if (Date.now() - zuletzt > 45000) abbruch.abort(); // kein Lebenszeichen mehr
  }, 5000);
  try {
    const antwort = await fetch("/ereignisse", { headers: koepfe(false), cache: "no-store", signal: abbruch.signal });
    if (antwort.status === 403) {
      zeigeVerbindung("fehlt", "kein Zugang – dieses Fenster gehört zu einer beendeten Sitzung");
      clearInterval(wache);
      return;
    }
    if (!antwort.ok || !antwort.body) throw new Error("HTTP " + antwort.status);
    zeigeVerbindung("ok", "verbunden");
    const leser = antwort.body.getReader();
    const dekoder = new TextDecoder();
    let puffer = "";
    for (;;) {
      const { value, done } = await leser.read();
      if (done) break;
      zuletzt = Date.now();
      puffer += dekoder.decode(value, { stream: true });
      let i;
      while ((i = puffer.indexOf("\n")) >= 0) {
        const zeile = puffer.slice(0, i);
        puffer = puffer.slice(i + 1);
        if (zeile.trim()) verarbeite(JSON.parse(zeile));
      }
    }
  } catch (e) {
    // fällt durch: neu verbinden
  }
  clearInterval(wache);
  zeigeVerbindung("weg", "getrennt – verbinde neu …");
  setTimeout(verbinden, 2000);
}

function verarbeite(ev) {
  switch (ev.typ) {
    case "stand": {
      let neu = false;
      let dok = null;
      for (const e of ev.verlauf) {
        if (zeigeEintrag(e, true)) {
          neu = true;
          if (e.typ === "antwort" && e.details) dok = e.id;
        }
      }
      if (neu) verlauf.fokusAufLetztes();
      if (dok) seite.zeige(dok);
      const offen = new Set(ev.freigaben.map((f) => f.request_id));
      for (const rid of [...freigaben.keys()]) if (!offen.has(rid)) beendeFreigabe(rid, null);
      for (const f of ev.freigaben) zeigeFreigabe(f, true);
      const letzter = ev.verlauf[ev.verlauf.length - 1];
      setzeDenkt(!!letzter && (letzter.typ === "nachricht" || letzter.weiter === true), letzter && letzter.zeit);
      break;
    }
    case "nachricht":
    case "antwort":
      zeigeEintrag(ev, false);
      break;
    case "freigabe":
      zeigeFreigabe(ev, false);
      break;
    case "freigabe_erledigt":
      beendeFreigabe(ev.request_id, ev.erlaubt);
      break;
  }
  setzeZustand();
}

function zeigeEintrag(ev, alt) {
  if (bekannt.has(ev.id)) return false;
  bekannt.add(ev.id);
  if (ev.typ === "nachricht") {
    verlauf.du(ev.id, ev.text, alt);
    if (!alt) setzeDenkt(true, ev.zeit);
  } else if (ev.typ === "antwort") {
    let dok = null;
    if (ev.details) {
      dok = { id: ev.id, titel: ev.titel || titelAus(ev.details), md: ev.details };
      seite.hinzufuegen(dok, !alt);
    }
    verlauf.jarvis(ev.id, ev.text, { weiter: ev.weiter === true, dok });
    if (!alt) {
      setzeDenkt(ev.weiter === true);
      orb.stoss(1);
      vorlesen(ev.id, ev.text, false);
    }
  }
  return true;
}

function vorlesen(id, text, trotzdem) {
  return vorleser.sag(text, {
    start: () => verlauf.beginnt(id),
    wort: (index, laenge) => {
      verlauf.markiere(id, index, laenge);
      orb.stoss(0.5);
    },
    ende: (ganz, fehler) => {
      verlauf.gesprochen(id, ganz);
      if (fehler === "not-allowed") zeigeHinweis("Chrome liest erst vor, wenn du einmal ins Fenster geklickt oder getippt hast.");
    },
  }, trotzdem);
}

// --- Freigaben ---------------------------------------------------------------

function zeigeFreigabe(f, alt) {
  if (freigaben.has(f.request_id)) return;
  const karte = $("vorlage-freigabe").content.firstElementChild.cloneNode(true);
  karte.querySelector(".freigabe-werkzeug").textContent = f.werkzeug || "Werkzeug";
  karte.querySelector(".freigabe-beschreibung").textContent = f.beschreibung || "";
  const vorschau = karte.querySelector(".freigabe-vorschau");
  if (f.vorschau) vorschau.textContent = f.vorschau;
  else vorschau.hidden = true;
  karte.querySelector(".knopf-ja").addEventListener("click", () => entscheide(f.request_id, true, karte));
  karte.querySelector(".knopf-nein").addEventListener("click", () => entscheide(f.request_id, false, karte));
  const vorher = freigaben.size;
  $("freigaben").append(karte);
  freigaben.set(f.request_id, { karte, werkzeug: f.werkzeug || "Werkzeug" });
  if (!alt && vorher === 0) vorleser.sag("Ich brauche deine Freigabe.");
}

// erlaubt: true/false, null = anderswo erledigt
function beendeFreigabe(rid, erlaubt) {
  const f = freigaben.get(rid);
  if (!f) return;
  f.karte.remove();
  freigaben.delete(rid);
  if (erlaubt !== null && erlaubt !== undefined) verlauf.info((erlaubt ? "Erlaubt: " : "Abgelehnt: ") + f.werkzeug);
}

async function entscheide(rid, erlauben, karte) {
  for (const k of karte.querySelectorAll("button")) k.disabled = true;
  try {
    const r = await fetch("/freigabe", {
      method: "POST",
      headers: koepfe(true),
      body: JSON.stringify({ request_id: rid, erlauben }),
    });
    if (!r.ok && r.status !== 404) throw new Error("HTTP " + r.status);
    beendeFreigabe(rid, r.ok ? erlauben : null); // 404: schon anderswo beantwortet
  } catch (e) {
    for (const k of karte.querySelectorAll("button")) k.disabled = false;
    karte.querySelector(".freigabe-beschreibung").textContent = "Senden fehlgeschlagen (" + e.message + "). Bitte noch einmal.";
  }
  setzeZustand();
}

// --- Nachricht senden ----------------------------------------------------------

async function senden(e) {
  e.preventDefault();
  const feld = $("text");
  const text = feld.value.trim();
  if (!text) return;
  if (ohr.aktiv) ohr.abbrechen();
  wachwort.verwerfen();
  vorleser.stopp();
  const id = crypto.randomUUID();
  bekannt.add(id);
  verlauf.du(id, text);
  feld.value = "";
  passeHoeheAn();
  setzeDenkt(true);
  setzeZustand();
  try {
    const r = await fetch("/nachricht", { method: "POST", headers: koepfe(true), body: JSON.stringify({ id, text }) });
    if (!r.ok) throw new Error("HTTP " + r.status);
  } catch (err) {
    setzeDenkt(false);
    verlauf.info("Die Nachricht kam nicht an (" + err.message + ").");
    setzeZustand();
  }
}

function passeHoeheAn() {
  const feld = $("text");
  feld.style.height = "auto";
  feld.style.height = Math.min(feld.scrollHeight, Math.round(innerHeight * 0.25)) + "px";
}

// --- Sprachpaket, Ton, Vollbild ------------------------------------------------

function frageSprachpaket() {
  $("rueckfrage-text").textContent =
    "Für die Spracheingabe lädt Chrome einmal ein Sprachpaket herunter. Danach erkennt dein Rechner " +
    "die Sprache selbst, ohne Server.";
  $("rueckfrage-ja").textContent = "Sprachpaket laden";
  $("rueckfrage").hidden = false;
  $("rueckfrage-ja").focus();
}

function versteckeRueckfrage() {
  $("rueckfrage").hidden = true;
}

function zeigeWachwort() {
  const k = $("wachwort");
  k.setAttribute("aria-pressed", String(wachwort.an));
  k.title = wachwort.an ? "„Hey Jarvis“ ausschalten" : "„Hey Jarvis“ einschalten";
  const h = $("hinweis");
  if (!h.dataset.art) h.textContent = grundHinweis();
}

function zeigeTon() {
  $("ton").setAttribute("aria-pressed", String(vorleser.an));
  $("ton").title = vorleser.an ? "Vorlesen aus" : "Vorlesen an";
}

// Schwarz-Weiß oder Farbe; die Wahl bleibt gespeichert.
function setzeThema(sw, sofort) {
  document.body.dataset.thema = sw ? "sw" : "farbe";
  orb.schwarzWeiss(sw, sofort);
  meer.schwarzWeiss(sw, sofort);
  $("farbe").setAttribute("aria-pressed", String(sw));
  $("farbe").title = sw ? "Farbe" : "Schwarz-Weiß";
}

function istVollbild() {
  return !!document.fullscreenElement || matchMedia("(display-mode: fullscreen)").matches;
}

function zeigeVollbild() {
  $("vollbild").setAttribute("aria-pressed", String(istVollbild()));
  $("vollbild").title = istVollbild() ? "Vollbild beenden" : "Vollbild";
}

async function vollbildUmschalten() {
  if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => {});
  } else if (istVollbild()) {
    // Chrome im Vollbild gestartet: Das kann nur Chrome selbst beenden.
    zeigeHinweis(MAC ? "Vollbild beenden: ⌃⌘F (Control, Command, F)" : "Vollbild beenden: F11");
  } else {
    await document.documentElement.requestFullscreen().catch(() => {});
  }
  zeigeVollbild();
}

// --- Start ---------------------------------------------------------------------

$("eingabe").addEventListener("submit", senden);
$("text").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("eingabe").requestSubmit();
  }
});
$("text").addEventListener("input", () => {
  if (ohr.aktiv) ohr.abbrechen(); // selbst tippen geht vor
  if (wachwort.wach) wachwort.verwerfen();
  passeHoeheAn();
  orb.stoss(0.15);
  setzeZustand();
});
$("text").addEventListener("focus", setzeZustand);
$("text").addEventListener("blur", setzeZustand);
$("mikro").addEventListener("click", async () => {
  if (ohr.aktiv) {
    ohr.stopp();
    return;
  }
  versteckeRueckfrage();
  vorleser.stopp(); // Jarvis soll sich nicht selbst zuhören
  vorText = $("text").value.trim();
  wachwort.pausieren(); // das Diktat bekommt das Mikrofon für sich
  await ohr.start();
  if (!ohr.aktiv) wachwort.fortsetzen();
});
$("rueckfrage-ja").addEventListener("click", async () => {
  versteckeRueckfrage();
  const weiter = nachDemLaden;
  nachDemLaden = null;
  if ((await ohr.laden()) && weiter) weiter();
});
$("rueckfrage-nein").addEventListener("click", () => {
  nachDemLaden = null;
  versteckeRueckfrage();
});
async function schalteWachwortEin() {
  if (await wachwort.einschalten(true)) {
    localStorage.setItem("jarvis-wachwort", "an");
    zeigeHinweis("„Hey Jarvis“ ist an. Jarvis hört mit, alles bleibt auf diesem Rechner.");
  }
}

$("wachwort").addEventListener("click", () => {
  if (wachwort.an) {
    wachwort.ausschalten();
    localStorage.setItem("jarvis-wachwort", "aus");
  } else {
    schalteWachwortEin();
  }
});
$("orb").addEventListener("click", () => vorleser.stopp());
$("ton").addEventListener("click", () => {
  vorleser.an = !vorleser.an;
  localStorage.setItem("jarvis-ton", vorleser.an ? "an" : "aus");
  if (!vorleser.an) vorleser.stopp();
  zeigeTon();
});
$("vollbild").addEventListener("click", vollbildUmschalten);
$("farbe").addEventListener("click", () => {
  const sw = document.body.dataset.thema !== "sw";
  localStorage.setItem("jarvis-thema", sw ? "sw" : "farbe");
  setzeThema(sw, false);
});
setzeThema(localStorage.getItem("jarvis-thema") === "sw", true);
document.addEventListener("fullscreenchange", zeigeVollbild);
matchMedia("(display-mode: fullscreen)").addEventListener("change", zeigeVollbild);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (ohr.aktiv) {
    ohr.abbrechen();
    $("text").value = vorText; // Diktat verwerfen, Getipptes behalten
    passeHoeheAn();
  } else if (wachwort.wach) {
    wachwort.verwerfen();
    $("text").value = vorText;
    passeHoeheAn();
  } else if (vorleser.spricht) vorleser.stopp();
  else if (!$("rueckfrage").hidden) versteckeRueckfrage();
  else if (seite.offen) seite.schliessen();
});
setInterval(() => {
  if (zustand === "denkt") zeigeStatus();
}, 1000);

zeigeTon();
zeigeVollbild();
zeigeWachwort();
setzeZustand();
if (localStorage.getItem("jarvis-wachwort") === "an") wachwort.einschalten(false);
$("text").focus();
verbinden();
