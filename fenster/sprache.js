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

const optionenFuer = (sprache) => ({ langs: [sprache], processLocally: true });

// Ist die Spracherkennung auf dem Gerät bereit? Ergebnis: "bereit", "laden" (Sprachpaket
// fehlt, der Nutzer muss zustimmen), "klick" (Chrome braucht erst einen Klick ins Fenster)
// oder "nein" (geht für diese Sprache nicht).
async function pruefeErkennung(SR, sprache, ausKlick) {
  const optionen = optionenFuer(sprache);
  const stand = await SR.available(optionen);
  if (stand === "unavailable") return "nein";
  if (stand === "available") return "bereit";
  // Chrome sagt aus Datenschutzgründen erst nach install(), ob ein Paket schon da ist.
  if (localStorage.getItem(PAKET) !== sprache) return "laden";
  if (await SR.install(optionen).catch(() => false)) return "bereit";
  if (!ausKlick) return "klick"; // ohne Klick darf install() scheitern, das Paket ist trotzdem da
  localStorage.removeItem(PAKET);
  return "laden";
}

function erkennungMoeglich(SR) {
  return !!(SR && SR.available && "processLocally" in SR.prototype);
}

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
    return optionenFuer(this.sprache);
  }

  // Nur aus einem Klick heraus aufrufen: Ein Sprachpaket darf Chrome nur dann laden.
  async start() {
    if (this.aktiv || this.startet) return;
    if (!erkennungMoeglich(this.SR)) {
      this.beiHinweis("Spracheingabe auf dem Gerät kann dieser Browser nicht. Diktieren geht mit der Diktat-Taste des Macs.");
      return;
    }
    this.startet = true;
    try {
      const stand = await pruefeErkennung(this.SR, this.sprache, true);
      if (stand === "nein") {
        this.beiHinweis("Für " + this.sprache + " gibt es hier keine Spracheingabe auf dem Gerät.");
        return;
      }
      if (stand !== "bereit") {
        this.beiRueckfrage();
        return;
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
    return ok;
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

// --- Wachwort „Hey Jarvis“ ------------------------------------------------------------

// So kann die Erkennung „Jarvis“ schreiben; davor oft ein Gruß, manchmal fehlt er.
const NAME = "(?:jarvis|jarwis|javis|jervis|jarves|charvis|dschawis|dschavis|tschawis|tschavis)";
const GRUSS = "(?:hey|hei|hej|he|ey|hallo|okay|ok)";
const TRENN = "[\\s,.!?;:]+";
const ENDE = "(?=[\\s,.!?;:]|$)";
const AM_ANFANG = new RegExp("^[\\s,.!?;:]*(?:" + GRUSS + TRENN + ")?" + NAME + ENDE, "iu");
const MIT_GRUSS = new RegExp("(?:^|[\\s,.!?;:])" + GRUSS + TRENN + NAME + ENDE, "iu");

// Gibt zurück, was nach dem Weckruf kam ("" wenn nichts), oder null ohne Weckruf.
// nurMitGruss: Während Jarvis selbst spricht, zählt nur „Hey Jarvis“, nicht „Jarvis“ allein.
export function findeWeckruf(text, nurMitGruss = false) {
  const m = (!nurMitGruss && AM_ANFANG.exec(text)) || MIT_GRUSS.exec(text);
  if (!m) return null;
  return ohneWeckruf(text.slice(m.index + m[0].length));
}

// Der Auftrag ohne Weckruf am Anfang. Wer unsicher ist, ob Jarvis zuhört, sagt „Hey Jarvis“
// oft zweimal; auch das zweite gehört nicht in die Nachricht.
function ohneWeckruf(text) {
  let rest = text;
  for (let m = AM_ANFANG.exec(rest); m; m = AM_ANFANG.exec(rest)) rest = rest.slice(m[0].length);
  return gross(rest.replace(/^[\s,.!?;:]+/, "").trim());
}

const gross = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : "");

// Hört auf dem Gerät dauerhaft mit, bis „Hey Jarvis“ fällt. Was danach kommt (im selben
// Satz oder im nächsten), ist der Auftrag. Nichts davon verlässt den Rechner.
export class Wachwort {
  constructor({ sprichtGerade, beiWach, beiText, beiBefehl, beiZustand, beiHinweis, beiRueckfrage }) {
    this.sprichtGerade = sprichtGerade;
    this.beiWach = beiWach;
    this.beiText = beiText;
    this.beiBefehl = beiBefehl;
    this.beiZustand = beiZustand;
    this.beiHinweis = beiHinweis;
    this.beiRueckfrage = beiRueckfrage;
    this.SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.sprache = sprachcode();
    this.an = false; // vom Nutzer eingeschaltet
    this.wach = false; // Weckruf gehört, nimmt den Auftrag auf
    this.pause = false; // das Mikrofon gehört gerade dem Diktat über den Knopf
    this.erkennung = null;
    this.ausKlick = false;
    this.mitPhrasen = true;
    this.fehlschlaege = 0;
    this.neustartUhr = 0;
    this.wachUhr = 0;
    this.wachStueck = -1;
    this.gesehenBis = -1; // höchstes Stück dieser Sitzung
    this.ignoriereBis = -1; // verworfene Stücke nicht noch einmal als Weckruf nehmen
    this.klickWartet = null;
    this.startet = null;
  }

  // ausKlick: Der Nutzer hat gerade geklickt; nur dann darf die Frage nach dem Sprachpaket kommen.
  einschalten(ausKlick) {
    if (this.an) return Promise.resolve(true);
    if (!this.startet) {
      this.startet = this._einschalten(ausKlick).finally(() => {
        this.startet = null;
      });
    }
    return this.startet;
  }

  async _einschalten(ausKlick) {
    if (!erkennungMoeglich(this.SR)) {
      this.beiHinweis("„Hey Jarvis“ braucht die Spracherkennung auf dem Gerät, die kann dieser Browser nicht.");
      return false;
    }
    let stand;
    try {
      stand = await pruefeErkennung(this.SR, this.sprache, ausKlick);
    } catch (e) {
      stand = "fehler";
    }
    if (stand === "laden" && ausKlick) {
      this.beiRueckfrage();
      return false;
    }
    if (stand === "laden" || stand === "klick") {
      this._beimNaechstenKlick();
      return false;
    }
    if (stand !== "bereit") {
      this.beiHinweis(stand === "nein" ? "Für " + this.sprache + " gibt es hier keine Spracherkennung auf dem Gerät." : "„Hey Jarvis“ ließ sich nicht starten.");
      return false;
    }
    this.an = true;
    this.ausKlick = ausKlick;
    this.fehlschlaege = 0;
    this.beiZustand();
    this._los();
    return true;
  }

  ausschalten() {
    this.an = false;
    this._schlafen();
    clearTimeout(this.neustartUhr);
    if (this.erkennung) this.erkennung.abort();
    this.beiZustand();
  }

  // Solange das Diktat über den Mikrofon-Knopf läuft, hat es das Mikrofon für sich.
  pausieren() {
    this.pause = true;
    this._schlafen();
    clearTimeout(this.neustartUhr);
    if (this.erkennung) this.erkennung.abort();
  }

  fortsetzen() {
    this.pause = false;
    if (this.an && !this.erkennung) this._spaeter(300);
  }

  // Weckruf verwerfen (Esc oder selbst getippt)
  verwerfen() {
    if (this.wach) this.ignoriereBis = this.gesehenBis;
    this._schlafen();
  }

  _schlafen() {
    clearTimeout(this.wachUhr);
    if (!this.wach) return;
    this.wach = false;
    this.beiZustand();
  }

  _beimNaechstenKlick() {
    if (this.klickWartet) return;
    this.beiHinweis("Tippe einmal ins Fenster, dann hört Jarvis auf „Hey Jarvis“.", true);
    this.klickWartet = () => {
      document.removeEventListener("click", this.klickWartet, true);
      document.removeEventListener("keydown", this.klickWartet, true);
      this.klickWartet = null;
      this.einschalten(true);
    };
    document.addEventListener("click", this.klickWartet, true);
    document.addEventListener("keydown", this.klickWartet, true);
  }

  _spaeter(ms) {
    clearTimeout(this.neustartUhr);
    this.neustartUhr = setTimeout(() => {
      if (this.an && !this.pause && !this.erkennung) this._los();
    }, ms);
  }

  _los() {
    const r = new this.SR();
    r.lang = this.sprache;
    r.processLocally = true;
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    if (this.mitPhrasen && window.SpeechRecognitionPhrase && "phrases" in r) {
      try {
        r.phrases = [new SpeechRecognitionPhrase("Hey Jarvis", 4), new SpeechRecognitionPhrase("Jarvis", 2)];
      } catch (e) {
        // dann eben ohne Hilfe beim Namen
      }
    }
    let fehler = null;
    let gehoert = false;
    const beginn = Date.now();
    this.wachStueck = -1; // neue Sitzung: Stücke zählen wieder ab 0
    this.gesehenBis = -1;
    this.ignoriereBis = -1;
    r.onresult = (e) => {
      gehoert = true;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        this._hoere(i, e.results[i][0].transcript, e.results[i].isFinal);
      }
    };
    r.onerror = (e) => {
      fehler = e.error;
    };
    r.onend = () => {
      if (this.erkennung === r) this.erkennung = null;
      if (!this.an || this.pause) return;
      if (fehler === "phrases-not-supported") {
        this.mitPhrasen = false;
        this._spaeter(100);
        return;
      }
      if (fehler === "not-allowed" && !this.ausKlick) {
        // Chrome will vielleicht erst einen Klick sehen
        this.an = false;
        this._schlafen();
        this.beiZustand();
        this._beimNaechstenKlick();
        return;
      }
      if (fehler === "not-allowed" || fehler === "audio-capture" || fehler === "service-not-allowed" || fehler === "language-not-supported") {
        this.an = false;
        this._schlafen();
        this.beiZustand();
        this.beiHinweis(fehler === "not-allowed" || fehler === "audio-capture"
          ? "„Hey Jarvis“ darf das Mikrofon nicht nutzen. Erlauben in Chrome und in den Systemeinstellungen unter Datenschutz › Mikrofon."
          : "„Hey Jarvis“ ist aus: Die Spracherkennung auf dem Gerät ist nicht bereit.");
        return;
      }
      // Läuft dauerhaft: nach jedem Ende neu starten, aber nicht im Kreis, wenn es sofort wieder endet.
      if (!gehoert && Date.now() - beginn < 1500) this.fehlschlaege++;
      else this.fehlschlaege = 0;
      this._spaeter(this.fehlschlaege ? Math.min(30000, 1000 * 2 ** (this.fehlschlaege - 1)) : 250);
    };
    this.erkennung = r;
    try {
      r.start();
    } catch (e) {
      this.erkennung = null;
      this.fehlschlaege++;
      this._spaeter(Math.min(30000, 1000 * 2 ** (this.fehlschlaege - 1)));
    }
  }

  _hoere(i, text, fest) {
    this.gesehenBis = Math.max(this.gesehenBis, i);
    if (i <= this.ignoriereBis) return;
    if (!this.wach) {
      if (findeWeckruf(text, this.sprichtGerade()) === null) return;
      this.wach = true;
      this.wachStueck = i;
      this.beiWach();
      this.beiZustand();
    }
    let auftrag;
    if (i === this.wachStueck) {
      const rest = findeWeckruf(text, false);
      if (rest === null) {
        // Die Erkennung hat sich umentschieden: doch kein Weckruf
        if (fest) {
          this._schlafen();
          this.beiText("");
        }
        return;
      }
      auftrag = rest;
    } else if (i > this.wachStueck) {
      auftrag = ohneWeckruf(text);
    } else {
      return;
    }
    this.beiText(auftrag);
    clearTimeout(this.wachUhr);
    if (fest && auftrag.length > 1) {
      this._schlafen();
      this.beiBefehl(auftrag);
      return;
    }
    // Nach „Hey Jarvis“ allein auf den Auftrag warten, aber nicht ewig
    this.wachUhr = setTimeout(() => {
      if (!this.wach) return;
      this.ignoriereBis = this.gesehenBis;
      this._schlafen();
      this.beiText("");
      this.beiHinweis("Ich habe nichts gehört.");
    }, 8000);
  }
}
