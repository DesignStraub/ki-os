// SPDX-License-Identifier: GPL-3.0-only
// Vorlesen und Zuhören, beides nur auf dem Gerät: Stimmen mit localService und
// Spracherkennung mit processLocally. Weder Text noch Ton gehen an einen Server.

const PAKET = "jarvis-sprachpaket"; // Sprache, deren Paket schon einmal geladen wurde

export function sprachcode() {
  const l = navigator.language || "de-DE";
  if (/^de(-|$)/i.test(l)) return "de-DE";
  if (/^en(-|$)/i.test(l)) return "en-US";
  return l;
}

function waehleStimme() {
  const lokal = speechSynthesis.getVoices().filter((v) => v.localService);
  const sprache = sprachcode().slice(0, 2).toLowerCase();
  const passend = lokal.filter((v) => (v.lang || "").toLowerCase().startsWith(sprache));
  const gut = (v) => /premium|enhanced|erweitert/i.test(v.name);
  return passend.find(gut) || passend.find((v) => v.default) || passend[0] || lokal.find(gut) || lokal[0] || null;
}

// --- Vorlesen -------------------------------------------------------------------

export class Vorleser {
  constructor({ beiZustand }) {
    this.beiZustand = beiZustand;
    this.an = true;
    this.moeglich = "speechSynthesis" in window;
    this.schlange = [];
    this.aktuell = null;
    this.stimme = null;
  }

  get spricht() {
    return this.aktuell !== null;
  }

  // rueck: { start(), wort(index, laenge), ende(ganz, fehler) }; ganz = bis zum Ende gesprochen
  sag(text, rueck = {}, trotzdem = false) {
    if (!this.moeglich || !text || !(this.an || trotzdem)) return false;
    this.schlange.push({ text, rueck });
    if (!this.aktuell) this._weiter();
    return true;
  }

  stopp() {
    const war = this.aktuell;
    this.schlange = [];
    this.aktuell = null;
    if (this.moeglich) speechSynthesis.cancel();
    if (war && war.rueck.ende) war.rueck.ende(false);
    this.beiZustand();
  }

  async _weiter() {
    const naechstes = this.schlange.shift();
    if (!naechstes) {
      this.aktuell = null;
      this.beiZustand();
      return;
    }
    this.aktuell = naechstes;
    const stimme = await this._stimme();
    if (this.aktuell !== naechstes) return; // inzwischen gestoppt
    if (!stimme) {
      // Keine Stimme auf dem Gerät: lieber still als über einen Server.
      this.schlange = [];
      this.aktuell = null;
      this.beiZustand();
      return;
    }
    const u = new SpeechSynthesisUtterance(naechstes.text);
    u.voice = stimme;
    u.lang = stimme.lang;
    u.rate = 1.05;
    const r = naechstes.rueck;
    let begonnen = false;
    u.onstart = () => {
      if (this.aktuell !== naechstes) return;
      begonnen = true;
      this.beiZustand();
      if (r.start) r.start();
    };
    u.onboundary = (e) => {
      if (this.aktuell === naechstes && e.name === "word" && r.wort) r.wort(e.charIndex, e.charLength || 0);
    };
    const fertig = (ganz, fehler) => {
      if (this.aktuell !== naechstes) return;
      this.aktuell = null;
      if (r.ende) r.ende(ganz && begonnen, fehler || null); // nie gestartet: nicht als gesprochen werten
      this._weiter();
    };
    u.onend = () => fertig(true);
    u.onerror = (e) => fertig(false, e.error);
    speechSynthesis.speak(u);
    this.beiZustand();
  }

  // Chrome lädt die Stimmen des Systems erst nach und nach.
  _stimme() {
    if (this.stimme) return Promise.resolve(this.stimme);
    return new Promise((fertig) => {
      const versuch = () => {
        this.stimme = waehleStimme();
        return this.stimme;
      };
      if (versuch()) return fertig(this.stimme);
      const geaendert = () => {
        if (versuch()) {
          speechSynthesis.removeEventListener("voiceschanged", geaendert);
          fertig(this.stimme);
        }
      };
      speechSynthesis.addEventListener("voiceschanged", geaendert);
      setTimeout(() => {
        speechSynthesis.removeEventListener("voiceschanged", geaendert);
        fertig(this.stimme);
      }, 3000);
    });
  }
}

// --- Zuhören ----------------------------------------------------------------------

export class Ohr {
  constructor({ beiText, beiFertig, beiZustand, beiHinweis, beiRueckfrage }) {
    this.beiText = beiText;
    this.beiFertig = beiFertig;
    this.beiZustand = beiZustand;
    this.beiHinweis = beiHinweis;
    this.beiRueckfrage = beiRueckfrage;
    this.SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.sprache = sprachcode();
    this.erkennung = null;
    this.startet = false;
  }

  get aktiv() {
    return this.erkennung !== null;
  }

  get optionen() {
    return { langs: [this.sprache], processLocally: true };
  }

  // Nur aus einem Klick heraus aufrufen: Ein Sprachpaket darf Chrome nur dann laden.
  async start() {
    if (this.aktiv || this.startet) return;
    if (!this.SR || !this.SR.available || !("processLocally" in this.SR.prototype)) {
      this.beiHinweis("Spracheingabe auf dem Gerät kann dieser Browser nicht. Diktieren geht mit der Diktat-Taste des Macs.");
      return;
    }
    this.startet = true;
    try {
      const stand = await this.SR.available(this.optionen);
      if (stand === "unavailable") {
        this.beiHinweis("Für " + this.sprache + " gibt es hier keine Spracheingabe auf dem Gerät.");
        return;
      }
      if (stand !== "available") {
        // Chrome sagt aus Datenschutzgründen erst nach install(), ob ein Paket schon da ist.
        const schonGeladen = localStorage.getItem(PAKET) === this.sprache;
        const bereit = schonGeladen && await this.SR.install(this.optionen).catch(() => false);
        if (!bereit) {
          localStorage.removeItem(PAKET);
          this.beiRueckfrage();
          return;
        }
      }
      this._los();
    } catch (e) {
      this.beiHinweis("Die Spracheingabe ließ sich nicht starten.");
    } finally {
      this.startet = false;
    }
  }

  // Aus dem Knopf der Rückfrage: lädt das Sprachpaket einmal herunter.
  async laden() {
    this.beiHinweis("Lade das Sprachpaket …", true);
    let ok = false;
    try {
      ok = await this.SR.install(this.optionen);
    } catch (e) {
      ok = false;
    }
    if (ok) {
      localStorage.setItem(PAKET, this.sprache);
      this.beiHinweis("Das Sprachpaket ist da. Tippe aufs Mikrofon und sprich.");
    } else {
      this.beiHinweis("Das Sprachpaket ließ sich nicht laden.");
    }
  }

  stopp() {
    if (this.erkennung) this.erkennung.stop(); // schickt ab, was bis jetzt erkannt ist
  }

  abbrechen() {
    if (!this.erkennung) return;
    this.abgebrochen = true;
    this.erkennung.abort();
  }

  _los() {
    const r = new this.SR();
    r.lang = this.sprache;
    r.processLocally = true;
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    let erkannt = ""; // bester Stand: Festes plus noch Vorläufiges
    let fehler = null;
    this.abgebrochen = false;
    r.onresult = (e) => {
      if (this.abgebrochen) return;
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      erkannt = text.trim();
      this.beiText(erkannt);
    };
    r.onerror = (e) => {
      fehler = e.error;
    };
    r.onend = () => {
      this.erkennung = null;
      this.beiZustand(false);
      if (this.abgebrochen || fehler === "aborted") return;
      if (fehler === "service-not-allowed" || fehler === "language-not-supported") {
        localStorage.removeItem(PAKET);
        this.beiHinweis("Die Spracheingabe auf dem Gerät ist noch nicht bereit. Tippe noch einmal aufs Mikrofon.");
      } else if (fehler === "not-allowed" || fehler === "audio-capture") {
        this.beiHinweis("Jarvis darf das Mikrofon nicht nutzen. Erlauben in Chrome und in den Systemeinstellungen unter Datenschutz › Mikrofon.");
      } else if (fehler === "no-speech") {
        this.beiHinweis("Ich habe nichts gehört.");
      } else if (fehler) {
        this.beiHinweis("Die Spracheingabe hat nicht geklappt (" + fehler + ").");
      } else if (erkannt) {
        this.beiFertig(erkannt); // auch nach „Fertig“-Tippen, wenn noch nichts fest war
      }
    };
    this.erkennung = r;
    this.beiZustand(true);
    try {
      r.start();
    } catch (e) {
      this.erkennung = null;
      this.beiZustand(false);
      this.beiHinweis("Das Mikrofon ließ sich nicht starten.");
    }
  }
}
