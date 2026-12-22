// SPDX-License-Identifier: GPL-3.0-only
// Sprechblasen. Das Neueste steht im Fokus, Älteres klappt ein und öffnet sich
// per Klick wieder. Gesprochene Antworten klappen nach dem Vorlesen von selbst ein.
// Text von Claude landet nur als Text im Fenster, nie als HTML.

const MAX_BLASEN = 150;
const ZU_NACH_MS = 1600;
const SYMBOL_DOK = "M7 3h7l5 5v13H7zM14 3v5h5";
const SYMBOL_TON = "M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7";

export function symbol(pfad) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", pfad);
  svg.append(p);
  return svg;
}

export class Verlauf {
  constructor(liste, { beiDokument, beiVorlesen }) {
    this.liste = liste;
    this.beiDokument = beiDokument;
    this.beiVorlesen = beiVorlesen;
    this.blasen = new Map(); // id -> li
    this.texte = new WeakMap(); // li -> Text
    this.uhren = new WeakMap(); // li -> Zeitgeber fürs Einklappen
    this.ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  du(id, text, alt = false) {
    if (!alt) this.einklappen();
    return this._blase(id, "du", text);
  }

  jarvis(id, text, { weiter = false, dok = null } = {}) {
    for (const li of this.liste.querySelectorAll(".blase.jarvis")) {
      li.classList.remove("fokus");
      if (li.classList.contains("zwischen")) this.zu(li);
    }
    const li = this._blase(id, weiter ? "jarvis zwischen" : "jarvis fokus", text);
    const leiste = document.createElement("div");
    leiste.className = "blase-leiste";
    if (dok) {
      const zeigen = this._chip(SYMBOL_DOK, dok.titel, "Dokument zeigen");
      zeigen.addEventListener("click", () => this.beiDokument(dok.id));
      leiste.append(zeigen);
    }
    const nochmal = this._chip(SYMBOL_TON, "Vorlesen", "Noch einmal vorlesen");
    nochmal.addEventListener("click", () => this.beiVorlesen(id, text));
    leiste.append(nochmal);
    li.append(leiste);
    return li;
  }

  info(text) {
    return this._blase(null, "info", text);
  }

  // Nach dem Neuladen: nur die letzte Frage und was danach kam bleibt offen.
  fokusAufLetztes() {
    const alle = [...this.liste.querySelectorAll(".blase:not(.info)")];
    const letzteFrage = alle.filter((li) => li.classList.contains("du")).pop();
    const ab = letzteFrage ? alle.indexOf(letzteFrage) : 0;
    alle.slice(0, ab).forEach((li) => this.zu(li));
  }

  einklappen() {
    for (const li of this.liste.querySelectorAll(".blase.offen:not(.info)")) {
      delete li.dataset.angeheftet;
      this.zu(li);
    }
  }

  umschalten(li) {
    if (li.classList.contains("zu")) {
      this.auf(li);
      li.dataset.angeheftet = "1"; // selbst geöffnet: nicht wieder von allein zuklappen
    } else {
      delete li.dataset.angeheftet;
      this.zu(li);
    }
  }

  auf(li) {
    li.classList.remove("zu");
    li.classList.add("offen");
    li.setAttribute("aria-expanded", "true");
  }

  zu(li) {
    clearTimeout(this.uhren.get(li));
    li.classList.remove("offen", "fokus");
    li.classList.add("zu");
    li.setAttribute("aria-expanded", "false");
  }

  // --- Vorlesen mitverfolgen ----------------------------------------------

  beginnt(id) {
    const li = this.blasen.get(id);
    if (!li) return;
    clearTimeout(this.uhren.get(li));
    this.auf(li);
    li.classList.add("spricht");
  }

  markiere(id, start, laenge) {
    const li = this.blasen.get(id);
    if (!li) return;
    const text = this.texte.get(li) || "";
    if (!laenge) {
      const m = /^\S+/.exec(text.slice(start));
      laenge = m ? m[0].length : 0;
    }
    const teil = (art, von, bis) => {
      const k = document.createElement(art === "wort" ? "mark" : "span");
      k.className = art;
      k.textContent = text.slice(von, bis);
      return k;
    };
    li.querySelector(".blase-text").replaceChildren(
      teil("vor", 0, start), teil("wort", start, start + laenge), teil("nach", start + laenge, text.length));
  }

  gesprochen(id, ganz) {
    const li = this.blasen.get(id);
    if (!li) return;
    li.classList.remove("spricht");
    li.querySelector(".blase-text").textContent = this.texte.get(li) || "";
    if (!ganz || li.dataset.angeheftet) return; // abgebrochen: stehen lassen
    clearTimeout(this.uhren.get(li));
    this.uhren.set(li, setTimeout(() => {
      if (!li.dataset.angeheftet && !li.matches(":hover") && document.activeElement !== li) this.zu(li);
    }, ZU_NACH_MS));
  }

  // --- intern ---------------------------------------------------------------

  _chip(pfad, text, titel) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.title = titel;
    const t = document.createElement("span");
    t.textContent = text;
    b.append(symbol(pfad), t);
    return b;
  }

  _blase(id, art, text) {
    const li = document.createElement("li");
    li.className = "blase offen " + art;
    const p = document.createElement("p");
    p.className = "blase-text";
    p.textContent = text;
    li.append(p);
    this.texte.set(li, text);
    if (id) {
      li.dataset.id = id;
      this.blasen.set(id, li);
    }
    if (art !== "info") {
      li.tabIndex = 0;
      li.setAttribute("aria-expanded", "true");
      li.addEventListener("click", (e) => {
        if (e.target.closest("button") || String(getSelection())) return; // Markieren zum Kopieren erlauben
        this.umschalten(li);
      });
      li.addEventListener("keydown", (e) => {
        if (e.target === li && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          this.umschalten(li);
        }
      });
    }
    this.liste.append(li);
    while (this.liste.children.length > MAX_BLASEN) {
      const alt = this.liste.firstElementChild;
      if (alt.dataset.id) this.blasen.delete(alt.dataset.id);
      alt.remove();
    }
    this.zumEnde();
    return li;
  }

  zumEnde() {
    this.liste.scrollTo({ top: this.liste.scrollHeight, behavior: this.ruhig ? "auto" : "smooth" });
  }
}
