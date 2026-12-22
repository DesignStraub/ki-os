// SPDX-License-Identifier: GPL-3.0-only
// Die Kugel zeigt, was Jarvis gerade tut. Canvas 2D, keine Bibliothek.
// Zustände: wartet, hoert, denkt, spricht, braucht.

const ZUSTAENDE = {
  //        Farbton  Sätt.  Größe  Schein  Welle  Tempo  Ring  Teilchen  Blinken
  wartet:  { h: 198, s: 85, r: 1.00, glow: 0.55, welle: 0.020, tempo: 0.35, ring: 0.00, teilchen: 0.25, blink: 0 },
  hoert:   { h: 186, s: 95, r: 1.05, glow: 0.85, welle: 0.035, tempo: 0.90, ring: 0.20, teilchen: 0.40, blink: 0 },
  denkt:   { h: 258, s: 80, r: 0.95, glow: 0.70, welle: 0.025, tempo: 1.60, ring: 1.00, teilchen: 1.00, blink: 0 },
  spricht: { h: 192, s: 95, r: 1.07, glow: 1.00, welle: 0.055, tempo: 1.20, ring: 0.35, teilchen: 0.55, blink: 0 },
  braucht: { h: 36,  s: 95, r: 1.02, glow: 0.90, welle: 0.025, tempo: 0.70, ring: 0.70, teilchen: 0.30, blink: 1 },
};

const RINGE = [
  { rr: 1.32, v: 1.0, laenge: 1.9, dicke: 2.0 },
  { rr: 1.48, v: -0.6, laenge: 1.1, dicke: 1.4 },
  { rr: 1.62, v: 0.35, laenge: 0.7, dicke: 1.0 },
];

export class Orb {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext("2d");
    this.ist = { ...ZUSTAENDE.wartet };
    this.ziel = ZUSTAENDE.wartet;
    this.t = 0;
    this.puls = 0;
    this.laeuft = false;
    this.ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.phasen = [0, 1, 2].map(() => Math.random() * Math.PI * 2);
    this.teilchen = Array.from({ length: 56 }, () => ({
      w: Math.random() * Math.PI * 2,
      r: 1.18 + Math.random() * 0.55,
      v: 0.25 + Math.random() * 0.75,
      g: 0.6 + Math.random() * 1.4,
    }));
    new ResizeObserver(() => this.groesse()).observe(canvas);
    this.groesse();
    document.addEventListener("visibilitychange", () => this.starte());
    this.starte();
  }

  setzen(name) {
    this.ziel = ZUSTAENDE[name] || ZUSTAENDE.wartet;
  }

  stoss(staerke = 1) {
    this.puls = Math.min(1.5, this.puls + 0.35 * staerke);
  }

  groesse() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.c.width = Math.max(1, Math.round(this.c.clientWidth * this.dpr));
    this.c.height = Math.max(1, Math.round(this.c.clientHeight * this.dpr));
  }

  starte() {
    if (this.laeuft || document.hidden) return;
    this.laeuft = true;
    this.letzte = performance.now();
    requestAnimationFrame((z) => this.bild(z));
  }

  bild(zeit) {
    // Verdeckt: nicht zeichnen, das spart Strom.
    if (document.hidden) {
      this.laeuft = false;
      return;
    }
    // Höchstens 60 Bilder pro Sekunde, in Ruhe 30: Bildschirme mit 120 oder 144 Hz
    // würden sonst mehr als doppelt so viel rechnen, ohne dass man es sieht.
    const ruhe = this.ruhig || (this.ziel === ZUSTAENDE.wartet && this.puls < 0.02);
    if (zeit - this.letzte < (ruhe ? 1000 / 30 : 1000 / 60) - 2) {
      requestAnimationFrame((z) => this.bild(z));
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (zeit - this.letzte) / 1000));
    this.letzte = zeit;
    const k = 1 - Math.exp(-dt * 4);
    for (const name in this.ziel) {
      if (name === "h") {
        let d = this.ziel.h - this.ist.h;
        if (d > 180) d -= 360;
        if (d < -180) d += 360;
        this.ist.h = (this.ist.h + d * k + 360) % 360;
      } else {
        this.ist[name] += (this.ziel[name] - this.ist[name]) * k;
      }
    }
    const tempo = this.ist.tempo * (this.ruhig ? 0.3 : 1);
    this.t += dt * tempo;
    this.puls *= Math.exp(-dt * 3);
    for (const q of this.teilchen) q.w += dt * tempo * q.v * 0.8;
    this.zeichne();
    requestAnimationFrame((z) => this.bild(z));
  }

  zeichne() {
    const { ctx, ist, dpr } = this;
    const b = this.c.width;
    const h = this.c.height;
    ctx.clearRect(0, 0, b, h);
    const cx = b / 2;
    const cy = h / 2;
    const p = this.puls;
    const welle = this.ruhig ? ist.welle * 0.4 : ist.welle;
    const r = Math.min(b, h) * 0.25 * (ist.r + p * 0.06 + Math.sin(this.t * 1.3) * 0.012);
    const H = ist.h.toFixed(1);
    const S = ist.s.toFixed(0);
    const schein = ist.glow * (1 - 0.3 * ist.blink * (0.5 + 0.5 * Math.sin(this.t * 5)));

    // Schein: endet innerhalb der Fläche, sonst zeichnet sich ihr Rand ab
    let g = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, Math.min(b, h) * 0.5);
    g.addColorStop(0, `hsla(${H}, ${S}%, 60%, ${0.32 * schein + p * 0.1})`);
    g.addColorStop(1, `hsla(${H}, ${S}%, 50%, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, b, h);

    // Ringe
    if (ist.ring > 0.02) {
      ctx.lineCap = "round";
      for (const ring of RINGE) {
        ctx.strokeStyle = `hsla(${H}, 100%, 75%, ${0.55 * ist.ring})`;
        ctx.lineWidth = ring.dicke * dpr;
        for (let s = 0; s < 2; s++) {
          const start = this.t * ring.v * 1.5 + s * Math.PI;
          ctx.beginPath();
          ctx.arc(cx, cy, r * ring.rr, start, start + ring.laenge);
          ctx.stroke();
        }
      }
    }

    // Teilchen
    if (ist.teilchen > 0.02) {
      ctx.fillStyle = `hsla(${H}, 100%, 82%, ${0.65 * ist.teilchen})`;
      for (const q of this.teilchen) {
        const rr = r * q.r * (1 + 0.03 * Math.sin(this.t * 2 + q.w * 3));
        ctx.beginPath();
        ctx.arc(cx + Math.cos(q.w) * rr, cy + Math.sin(q.w) * rr, q.g * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Kugel mit welligem Rand
    const a = welle + p * 0.04;
    ctx.beginPath();
    for (let i = 0; i <= 96; i++) {
      const w = (i / 96) * Math.PI * 2;
      const f = 1 + a * (
        Math.sin(3 * w + this.t * 2.1 + this.phasen[0]) * 0.6 +
        Math.sin(5 * w - this.t * 1.7 + this.phasen[1]) * 0.3 +
        Math.sin(2 * w + this.t * 1.1 + this.phasen[2]) * 0.5
      );
      const x = cx + Math.cos(w) * r * f;
      const y = cy + Math.sin(w) * r * f;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
    g = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.05, cx, cy, r * 1.05);
    g.addColorStop(0, `hsla(${H}, 100%, 92%, 0.95)`);
    g.addColorStop(0.35, `hsla(${H}, ${S}%, 62%, 0.75)`);
    g.addColorStop(1, `hsla(${H}, ${S}%, 35%, 0.2)`);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = `hsla(${H}, 100%, 80%, ${0.35 + 0.3 * schein})`;
    ctx.stroke();
  }
}
