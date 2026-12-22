// SPDX-License-Identifier: GPL-3.0-only
// Die Seite zeigt Ausführliches (details) als Dokument neben den Sprechblasen.
// Die Schrift passt sich an, damit ein Dokument möglichst auf eine Bildschirmseite
// passt. Ist es dafür zu lang, bleibt die normale Schrift und man scrollt.
import { zeigeMarkdown } from "./text.js";

const MAX_DOKS = 12;
const SCHRIFT_GROSS = 1.12;
const SCHRIFT_KLEIN = 0.85;

export function titelAus(md) {
  const zeilen = String(md || "").split("\n");
  for (const z of zeilen) {
    const m = /^#{1,6}\s+(.+)$/.exec(z.trim());
    if (m) return kurz(m[1]);
  }
  const erste = zeilen.find((z) => z.trim() && !/^\s*(```|~~~|\|)/.test(z));
  return erste ? kurz(erste.replace(/^[\s>#*+-]+/, "")) : "Dokument";
}

function kurz(text) {
  const t = text.replace(/[*`]/g, "").trim() || "Dokument";
  return t.length > 60 ? t.slice(0, 59) + "…" : t;
}

export class Seite {
  constructor({ bereich, titel, reiter, inhalt, kopieren, speichern, schliessen }) {
    this.bereich = bereich;
    this.titel = titel;
    this.reiter = reiter;
    this.inhalt = inhalt;
    this.doks = new Map(); // id -> { id, titel, md }
    this.aktiv = null;
    kopieren.addEventListener("click", () => this._kopiere(kopieren, this.dok() && this.dok().md));
    speichern.addEventListener("click", () => this._speichere());
    schliessen.addEventListener("click", () => this.schliessen());
    let geplant = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(geplant);
      geplant = requestAnimationFrame(() => this.einpassen());
    }).observe(inhalt);
  }

  get offen() {
    return !this.bereich.hidden;
  }

  dok() {
    return this.doks.get(this.aktiv);
  }

  hinzufuegen(dok, zeigen) {
    this.doks.set(dok.id, dok);
    while (this.doks.size > MAX_DOKS) this.doks.delete(this.doks.keys().next().value);
    if (zeigen) this.zeige(dok.id);
    else this._reiter();
  }

  zeige(id) {
    const dok = this.doks.get(id);
    if (!dok) return;
    this.aktiv = id;
    this.titel.textContent = dok.titel;
    zeigeMarkdown(this.inhalt, dok.md);
    const erstes = this.inhalt.firstElementChild;
    if (erstes && /^H[34]$/.test(erstes.tagName) && erstes.textContent.trim() === dok.titel) erstes.remove(); // steht schon im Kopf
    for (const pre of this.inhalt.querySelectorAll("pre")) {
      const code = pre.querySelector("code");
      const knopf = document.createElement("button");
      knopf.type = "button";
      knopf.className = "kopier-knopf";
      knopf.textContent = "Kopieren";
      knopf.addEventListener("click", () => this._kopiere(knopf, code ? code.textContent : ""));
      pre.append(knopf);
    }
    this.bereich.hidden = false;
    document.body.dataset.seite = "offen";
    this.inhalt.scrollTop = 0;
    this._reiter();
    this.einpassen();
  }

  schliessen() {
    this.bereich.hidden = true;
    document.body.dataset.seite = "zu";
  }

  einpassen() {
    if (this.bereich.hidden) return;
    const k = this.inhalt;
    const passt = () => k.scrollHeight <= k.clientHeight + 1;
    const setze = (f) => k.style.setProperty("--schrift", f.toFixed(3));
    setze(SCHRIFT_GROSS);
    if (passt()) return;
    setze(SCHRIFT_KLEIN);
    if (!passt()) {
      setze(1); // passt nicht auf eine Seite: gut lesbar und scrollen
      return;
    }
    let klein = SCHRIFT_KLEIN;
    let gross = SCHRIFT_GROSS;
    for (let i = 0; i < 6; i++) {
      const mitte = (klein + gross) / 2;
      setze(mitte);
      if (passt()) klein = mitte;
      else gross = mitte;
    }
    setze(klein);
  }

  _reiter() {
    this.reiter.replaceChildren();
    this.reiter.hidden = this.doks.size < 2;
    for (const [id, dok] of this.doks) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = dok.titel;
      b.title = dok.titel;
      if (id === this.aktiv) b.setAttribute("aria-current", "true");
      b.addEventListener("click", () => this.zeige(id));
      this.reiter.append(b);
    }
  }

  async _kopiere(knopf, text) {
    if (!text) return;
    const ziel = knopf.querySelector("span") || knopf;
    const vorher = ziel.textContent;
    try {
      await navigator.clipboard.writeText(text);
      ziel.textContent = "Kopiert";
    } catch (e) {
      ziel.textContent = "Ging nicht";
    }
    setTimeout(() => { ziel.textContent = vorher; }, 1500);
  }

  _speichere() {
    const dok = this.dok();
    if (!dok) return;
    const name = dok.titel.replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s+/g, "-").slice(0, 60) || "dokument";
    const adresse = URL.createObjectURL(new Blob([dok.md], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = adresse;
    a.download = "jarvis-" + name + ".md";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(adresse), 2000);
  }
}
