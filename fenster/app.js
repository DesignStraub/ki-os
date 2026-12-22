// SPDX-License-Identifier: GPL-3.0-only
// Jarvis-Fenster: spricht nur mit dem eigenen Kanal (gleiche Herkunft, Token im Kopf).
import { Orb } from "./orb.js";
import { zeigeMarkdown } from "./text.js";

const $ = (id) => document.getElementById(id);
const STATUS = {
  wartet: "Bereit",
  hoert: "Ich höre …",
  denkt: "Denke nach …",
  spricht: "Spreche …",
  braucht: "Ich brauche deine Freigabe",
};

const token = holeToken();
const orb = new Orb($("orb"));
const freigaben = new Map(); // request_id -> Karte
const bekannt = new Set(); // ids schon gezeigter Nachrichten und Antworten
let zustand = "";
let denkt = false; // Nachricht gesendet, Antwort steht aus
let sprichtGerade = false;
let tonAn = localStorage.getItem("jarvis-ton") !== "aus";
let stimme = null;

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
  else if (sprichtGerade) z = "spricht";
  else if (denkt) z = "denkt";
  else if (document.activeElement === $("text") && $("text").value.trim()) z = "hoert";
  if (z === zustand) return;
  zustand = z;
  orb.setzen(z);
  $("status").textContent = STATUS[z];
  document.body.dataset.zustand = z;
}

function zeigeVerbindung(art, text) {
  $("verbindung").dataset.zustand = art;
  $("verbindung").textContent = text;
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
      for (const e of ev.verlauf) zeigeEintrag(e, true);
      const offen = new Set(ev.freigaben.map((f) => f.request_id));
      for (const rid of [...freigaben.keys()]) if (!offen.has(rid)) entferneFreigabe(rid);
      for (const f of ev.freigaben) zeigeFreigabe(f, true);
      const letzter = ev.verlauf[ev.verlauf.length - 1];
      denkt = !!letzter && (letzter.typ === "nachricht" || letzter.weiter === true);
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
      entferneFreigabe(ev.request_id);
      break;
  }
  setzeZustand();
}

function zeigeEintrag(ev, alt) {
  if (bekannt.has(ev.id)) return;
  bekannt.add(ev.id);
  if (ev.typ === "nachricht") {
    $("frage").textContent = ev.text;
    $("frage").hidden = false;
    $("antwort").textContent = "";
    zeigeMarkdown($("details"), "");
    $("details").hidden = true;
    if (!alt) denkt = true;
  } else if (ev.typ === "antwort") {
    $("antwort").textContent = ev.text;
    if (ev.details) {
      zeigeMarkdown($("details"), ev.details);
      $("details").hidden = false;
    } else if (!ev.weiter) {
      $("details").hidden = true;
    }
    if (!alt) {
      denkt = ev.weiter === true;
      orb.stoss(1);
      sprich(ev.text);
    }
  }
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
  freigaben.set(f.request_id, karte);
  if (!alt && vorher === 0) sprich("Ich brauche deine Freigabe.");
}

function entferneFreigabe(rid) {
  const karte = freigaben.get(rid);
  if (karte) karte.remove();
  freigaben.delete(rid);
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
    entferneFreigabe(rid); // 404: schon anderswo beantwortet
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
  const id = crypto.randomUUID();
  bekannt.add(id);
  $("frage").textContent = text;
  $("frage").hidden = false;
  $("antwort").textContent = "";
  $("details").hidden = true;
  feld.value = "";
  passeHoeheAn();
  denkt = true;
  setzeZustand();
  try {
    const r = await fetch("/nachricht", { method: "POST", headers: koepfe(true), body: JSON.stringify({ id, text }) });
    if (!r.ok) throw new Error("HTTP " + r.status);
  } catch (err) {
    denkt = false;
    $("antwort").textContent = "Die Nachricht kam nicht an (" + err.message + ").";
    setzeZustand();
  }
}

function passeHoeheAn() {
  const feld = $("text");
  feld.style.height = "auto";
  feld.style.height = Math.min(feld.scrollHeight, 160) + "px";
}

// --- Stimme ------------------------------------------------------------------

function waehleStimme() {
  // Nur Stimmen, die auf dem Gerät laufen: Text soll den Rechner nicht verlassen.
  const lokal = speechSynthesis.getVoices().filter((v) => v.localService);
  const deutsch = lokal.filter((v) => v.lang && v.lang.toLowerCase().startsWith("de"));
  const gut = (v) => /premium|enhanced|erweitert/i.test(v.name);
  stimme = deutsch.find(gut) || deutsch[0] || lokal.find(gut) || lokal[0] || null;
}

function sprich(text) {
  if (!tonAn || !("speechSynthesis" in window)) return;
  if (!stimme) waehleStimme();
  if (!stimme) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = stimme;
  u.lang = stimme.lang;
  u.rate = 1.05;
  u.onstart = () => {
    sprichtGerade = true;
    setzeZustand();
  };
  u.onboundary = () => orb.stoss(0.6);
  u.onend = u.onerror = () => {
    sprichtGerade = false;
    setzeZustand();
  };
  speechSynthesis.speak(u);
}

function verstumme() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  sprichtGerade = false;
  setzeZustand();
}

function zeigeTon() {
  $("ton").textContent = tonAn ? "Ton an" : "Ton aus";
  $("ton").setAttribute("aria-pressed", String(tonAn));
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
  passeHoeheAn();
  orb.stoss(0.15);
  setzeZustand();
});
$("text").addEventListener("focus", setzeZustand);
$("text").addEventListener("blur", setzeZustand);
$("orb").addEventListener("click", verstumme);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") verstumme();
});
$("ton").addEventListener("click", () => {
  tonAn = !tonAn;
  localStorage.setItem("jarvis-ton", tonAn ? "an" : "aus");
  if (!tonAn) verstumme();
  zeigeTon();
});
if ("speechSynthesis" in window) speechSynthesis.addEventListener("voiceschanged", waehleStimme);

zeigeTon();
setzeZustand();
$("text").focus();
verbinden();
