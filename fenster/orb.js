// SPDX-License-Identifier: GPL-3.0-only
// Die Animation: ein Cyber-Gehirn, das zeigt, was Jarvis gerade tut, und dahinter ein
// Meer aus Licht (Unterwasser, angelehnt an Cyberpunk). Das Gehirn zeichnet Canvas 2D,
// das Meer ein WebGL-Shader. Keine Bibliothek, keine fremden Quellen.
// Zustände: wartet, hoert, denkt, spricht, braucht.

const TAU = Math.PI * 2;
const KAMERA = 4; // Abstand der Kamera in Gehirn-Einheiten

// Das Gehirn schaut nach rechts und zeigt sich schräg von vorn. Es schwenkt nur sanft hin
// und her; ganz von vorn oder von hinten sähe man bloß zwei runde Hälften.
const BLICK = Math.PI / 2 - 0.12;
const SCHWENK = 0.2;

// Je Zustand: Farben (RGB), Tempo des Schwenks, Signale pro Sekunde, Tempo der Signale,
// Daten in den Leitungen (rein beim Zuhören, raus beim Sprechen), Störung bei Freigaben,
// Helligkeit und Aktivität (fürs Meer und die Scan-Frequenz). Alles bewusst gemächlich.
const ZUSTAENDE = {
  wartet: { haupt: [34, 229, 255], neben: [126, 92, 255], schwenk: 1, signale: 0.45, tempo: 0.7, rein: 0, raus: 0, stoerung: 0, hell: 0.75, aktiv: 0 },
  hoert: { haupt: [80, 255, 228], neben: [34, 229, 255], schwenk: 1, signale: 1.2, tempo: 0.95, rein: 1, raus: 0, stoerung: 0, hell: 0.95, aktiv: 0.5 },
  denkt: { haupt: [168, 104, 255], neben: [255, 46, 214], schwenk: 1.6, signale: 4.5, tempo: 1.35, rein: 0.2, raus: 0.2, stoerung: 0, hell: 1, aktiv: 1 },
  spricht: { haupt: [40, 226, 255], neben: [255, 46, 214], schwenk: 1.2, signale: 2, tempo: 1.1, rein: 0, raus: 1, stoerung: 0, hell: 1, aktiv: 0.6 },
  braucht: { haupt: [255, 178, 36], neben: [255, 60, 96], schwenk: 0.6, signale: 0.9, tempo: 0.85, rein: 0, raus: 0, stoerung: 1, hell: 0.95, aktiv: 0.7 },
};

// Schwarz-Weiß: dieselben Zustände in Weiß und Grau; sie unterscheiden sich dann
// durch Bewegung, Helligkeit und Störung statt durch Farbe.
const SW = {
  wartet: { haupt: [228, 236, 240], neben: [140, 148, 152] },
  hoert: { haupt: [255, 255, 255], neben: [175, 180, 184] },
  denkt: { haupt: [222, 226, 230], neben: [255, 255, 255] },
  spricht: { haupt: [240, 244, 246], neben: [190, 194, 198] },
  braucht: { haupt: [255, 255, 255], neben: [120, 120, 120] },
};
const ZUSTAENDE_SW = {};
for (const n in ZUSTAENDE) ZUSTAENDE_SW[n] = Object.assign({}, ZUSTAENDE[n], SW[n]);
const palette = (sw) => (sw ? ZUSTAENDE_SW : ZUSTAENDE);

const klemme = (x, a, b) => (x < a ? a : x > b ? b : x);
const rgba = (c, a) => "rgba(" + (c[0] | 0) + "," + (c[1] | 0) + "," + (c[2] | 0) + "," + klemme(a, 0, 1).toFixed(3) + ")";

function kopie(z) {
  const o = {};
  for (const n in z) o[n] = Array.isArray(z[n]) ? z[n].slice() : z[n];
  return o;
}

function naehere(ist, ziel, k) {
  for (const n in ziel) {
    const z = ziel[n];
    if (Array.isArray(z)) for (let i = 0; i < z.length; i++) ist[n][i] += (z[i] - ist[n][i]) * k;
    else ist[n] += (z - ist[n]) * k;
  }
}

// Zufall mit fester Saat (Xorshift): Das Gehirn sieht bei jedem Start gleich aus.
function zufall(saat) {
  let s = saat | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

// --- Das Gehirn als Netz -------------------------------------------------------------

// Form aus Ellipsoiden: Mitte (x, y, z) und Halbachsen. x nach rechts, y nach oben, z nach vorn.
// Von der Seite gesehen: runde Stirn vorn, darunter der Schläfenlappen, hinten unten das
// Kleinhirn, in der Mitte nach unten der Hirnstamm.
const FORM = [
  [-0.34, 0.15, -0.06, 0.34, 0.45, 0.8], // Großhirn links
  [0.34, 0.15, -0.06, 0.34, 0.45, 0.8], // Großhirn rechts
  [-0.33, 0.12, 0.34, 0.32, 0.36, 0.5], // Stirnlappen
  [0.33, 0.12, 0.34, 0.32, 0.36, 0.5],
  [-0.31, 0, -0.5, 0.29, 0.34, 0.4], // Hinterhauptlappen, hängt über das Kleinhirn
  [0.31, 0, -0.5, 0.29, 0.34, 0.4],
  [-0.43, -0.32, 0.1, 0.21, 0.19, 0.42], // Schläfenlappen
  [0.43, -0.32, 0.1, 0.21, 0.19, 0.42],
  [-0.2, -0.42, -0.52, 0.23, 0.16, 0.26], // Kleinhirn
  [0.2, -0.42, -0.52, 0.23, 0.16, 0.26],
];
const SCHLAEFE = 6; // ab diesem Eintrag in FORM
const KLEINHIRN = 8;
const DICHTE = [1300, 1300, 480, 480, 420, 420, 380, 380, 220, 220]; // Striche je Ellipsoid
const lappen = (nr) => (nr >= KLEINHIRN ? 2 : nr >= SCHLAEFE ? 1 : 0);
const STRICH = 0.05; // mittlere Länge eines Strichs

// Hirnstamm: eine Säule unter der Mitte, leicht nach hinten geneigt (t = 0 oben, 1 unten)
const stammPunkt = (t) => [0, -0.27 - 0.53 * t, -0.19 - 0.14 * t];

// 3D-Wertrauschen (für die Hirnwindungen)
function hash3(i, j, k) {
  let n = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1274126177)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return ((n >>> 0) / 4294967295) * 2 - 1;
}

function rauschen(x, y, z) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const u = (x - xi) * (x - xi) * (3 - 2 * (x - xi));
  const v = (y - yi) * (y - yi) * (3 - 2 * (y - yi));
  const w = (z - zi) * (z - zi) * (3 - 2 * (z - zi));
  const e = (a, b, c) => hash3(xi + a, yi + b, zi + c);
  const kante = (b, c) => e(0, b, c) + (e(1, b, c) - e(0, b, c)) * u;
  const vorn = kante(0, 0) + (kante(1, 0) - kante(0, 0)) * v;
  const hinten = kante(0, 1) + (kante(1, 1) - kante(0, 1)) * v;
  return vorn + (hinten - vorn) * w;
}

// Hirnwindungen: Die Nulllinien eines verzerrten Rauschens schlängeln sich wie Falten,
// das Kleinhirn bekommt feine, fast parallele Rillen.
function windung(x, y, z, kleinhirn) {
  if (kleinhirn) return Math.sin(y * 62 + Math.sin(x * 9 + z * 4) * 2.2);
  const verzug = 0.18 * rauschen(x * 2.5 + 11, y * 2.5, z * 2.5);
  return rauschen((x + verzug) * 5.2, (y - verzug) * 5.2, z * 5.2) + 0.4 * rauschen(x * 10.4 + 5, y * 10.4, z * 10.4);
}

function verdeckt(x, y, z, nr) {
  for (let i = 0; i < FORM.length; i++) {
    if (i === nr) continue;
    const e = FORM[i];
    if (((x - e[0]) / e[3]) ** 2 + ((y - e[1]) / e[4]) ** 2 + ((z - e[2]) / e[5]) ** 2 < 0.97) return true;
  }
  return false;
}

// Furchen, an denen man ein Gehirn erkennt: zwischen Großhirn, Schläfenlappen und Kleinhirn
// (seitliche Furche) und quer über den Scheitel (Zentralfurche). Dort bleibt ein Spalt.
function furche(x, y, z, nr) {
  for (let i = 0; i < FORM.length; i++) {
    if (lappen(i) === lappen(nr)) continue;
    const e = FORM[i];
    if (((x - e[0]) / e[3]) ** 2 + ((y - e[1]) / e[4]) ** 2 + ((z - e[2]) / e[5]) ** 2 < 1.2) return true;
  }
  return lappen(nr) === 0 && y > -0.05 && Math.abs(z - (0.16 - 0.22 * y) - 0.03 * Math.sin(y * 14)) < 0.022;
}

function baueGehirn() {
  const zz = zufall(20261222);
  const s = []; // Striche: x1 y1 z1 x2 y2 z2
  let grosshirn = 0;
  const d = 0.004;
  // Oberfläche: kurze Striche entlang der Faltenlinien, sie fügen sich zu Windungen
  FORM.forEach((e, nr) => {
    const kleinhirn = nr >= KLEINHIRN;
    const band = kleinhirn ? 0.16 : 0.12;
    const w = (x, y, z) => windung(x, y, z, kleinhirn);
    for (let n = 0, versuch = 0; n < DICHTE[nr] && versuch < DICHTE[nr] * 40; versuch++) {
      const u = zz() * 2 - 1;
      const winkel = zz() * TAU;
      const r = Math.sqrt(1 - u * u);
      let x = e[0] + e[3] * r * Math.cos(winkel);
      let y = e[1] + e[4] * u;
      let z = e[2] + e[5] * r * Math.sin(winkel);
      if (Math.abs(x) < 0.03 && y > -0.3) continue; // Spalt zwischen den Hälften
      if (verdeckt(x, y, z, nr) || furche(x, y, z, nr)) continue;
      const f = w(x, y, z);
      if (Math.abs(f) > band) continue;
      // Normale der Oberfläche und Gefälle des Musters entlang der Oberfläche
      let nx = (x - e[0]) / (e[3] * e[3]);
      let ny = (y - e[1]) / (e[4] * e[4]);
      let nz = (z - e[2]) / (e[5] * e[5]);
      const nl = Math.hypot(nx, ny, nz);
      nx /= nl;
      ny /= nl;
      nz /= nl;
      let gx = (w(x + d, y, z) - w(x - d, y, z)) / (2 * d);
      let gy = (w(x, y + d, z) - w(x, y - d, z)) / (2 * d);
      let gz = (w(x, y, z + d) - w(x, y, z - d)) / (2 * d);
      const gn = gx * nx + gy * ny + gz * nz;
      gx -= gn * nx;
      gy -= gn * ny;
      gz -= gn * nz;
      const g2 = gx * gx + gy * gy + gz * gz;
      if (f * f > g2 * 0.0009) continue; // zu weit von der Linie
      // auf die Nulllinie schieben und entlang der Linie ausrichten
      x -= (f * gx) / g2;
      y -= (f * gy) / g2;
      z -= (f * gz) / g2;
      let tx = ny * gz - nz * gy;
      let ty = nz * gx - nx * gz;
      let tz = nx * gy - ny * gx;
      const l = ((STRICH / 2) * (0.6 + 0.8 * zz())) / Math.hypot(tx, ty, tz);
      tx *= l;
      ty *= l;
      tz *= l;
      s.push(x - tx, y - ty, z - tz, x + tx, y + ty, z + tz);
      n++;
    }
    if (nr === KLEINHIRN - 1) grosshirn = s.length;
  });
  // Hirnstamm: Fasern der Länge nach
  for (let j = 0; j < 14; j++) {
    const a = (j / 14) * TAU + 0.2;
    for (let i = 0; i < 6; i++) {
      const t0 = (i + 0.08) / 6;
      const t1 = (i + 0.9) / 6;
      const r0 = 0.085 - 0.025 * t0;
      const r1 = 0.085 - 0.025 * t1;
      const p0 = stammPunkt(t0);
      const p1 = stammPunkt(t1);
      s.push(Math.cos(a) * r0, p0[1], p0[2] + Math.sin(a) * r0, Math.cos(a) * r1, p1[1], p1[2] + Math.sin(a) * r1);
    }
  }

  // Nervenzellen: jeder 20. Strich des Großhirns, dazu eine Kette im Hirnstamm
  const knoten = [];
  for (let i = 0; i < grosshirn; i += 20 * 6) {
    knoten.push({ x: (s[i] + s[i + 3]) / 2, y: (s[i + 1] + s[i + 4]) / 2, z: (s[i + 2] + s[i + 5]) / 2, e: 0, kanten: [] });
  }
  const stamm = knoten.length;
  for (let i = 0; i < 6; i++) {
    const p = stammPunkt(0.02 + 0.19 * i);
    knoten.push({ x: p[0], y: p[1], z: p[2], e: 0, kanten: [] });
  }

  const kanten = [];
  const schon = new Set();
  const verbinde = (i, j) => {
    const schluessel = i < j ? i * 4096 + j : j * 4096 + i;
    if (i === j || schon.has(schluessel)) return;
    schon.add(schluessel);
    kanten.push([i, j]);
  };
  const naechste = (i, anzahl, grenze) => {
    const k = knoten[i];
    const liste = [];
    for (let j = 0; j < stamm; j++) {
      const m = knoten[j];
      if (j === i) continue;
      // Die Hälften verbinden sich nur selten (Balken), sonst verschwände der Spalt.
      if (k.x * m.x < 0 && k.y > -0.3 && m.y > -0.3 && zz() > 0.05) continue;
      const abstand = (k.x - m.x) ** 2 + (k.y - m.y) ** 2 + (k.z - m.z) ** 2;
      if (abstand < grenze) liste.push([abstand, j]);
    }
    liste.sort((p, o) => p[0] - o[0]);
    return liste.slice(0, anzahl).map((p) => p[1]);
  };
  for (let i = 0; i < stamm; i++) for (const j of naechste(i, 3, 0.12)) verbinde(i, j);
  for (let i = stamm; i < knoten.length - 1; i++) verbinde(i, i + 1);
  for (const j of naechste(stamm, 3, 1)) verbinde(stamm, j);

  const laenge = kanten.map(([i, j]) => {
    const k = knoten[i];
    const m = knoten[j];
    return Math.max(0.05, Math.hypot(k.x - m.x, k.y - m.y, k.z - m.z));
  });
  kanten.forEach(([i, j], nr) => {
    knoten[i].kanten.push(nr);
    knoten[j].kanten.push(nr);
  });

  // Jeder Strich merkt sich die nächste Nervenzelle: Feuert sie, leuchtet die Windung mit.
  const naechster = new Uint16Array(s.length / 6);
  for (let i = 0; i < s.length; i += 6) {
    const x = (s[i] + s[i + 3]) / 2;
    const y = (s[i + 1] + s[i + 4]) / 2;
    const z = (s[i + 2] + s[i + 5]) / 2;
    let best = 0;
    let bestAbstand = Infinity;
    for (let j = 0; j < knoten.length; j++) {
      const k = knoten[j];
      const abstand = (k.x - x) ** 2 + (k.y - y) ** 2 + (k.z - z) ** 2;
      if (abstand < bestAbstand) {
        bestAbstand = abstand;
        best = j;
      }
    }
    naechster[i / 6] = best;
  }
  return { striche: new Float32Array(s), naechster, knoten, kanten, laenge, stamm };
}

// Nervenzelle als kleine Raute mit Schein: eckig wie ein Bauteil, nicht rund wie eine Perle.
function leuchtpunkt(farbe) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d");
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, rgba(farbe, 0.5));
  g.addColorStop(0.3, rgba(farbe, 0.14));
  g.addColorStop(1, rgba(farbe, 0));
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const raute = (r, stil) => {
    x.beginPath();
    x.moveTo(32, 32 - r);
    x.lineTo(32 + r, 32);
    x.lineTo(32, 32 + r);
    x.lineTo(32 - r, 32);
    x.closePath();
    x.fillStyle = stil;
    x.fill();
  };
  raute(11, rgba(farbe, 0.95));
  raute(5, "rgba(255,255,255,1)");
  return c;
}

// Punkt auf einem Streckenzug [x0, y0, x1, y1, …] bei Anteil f der Länge
function aufStrecke(z, f, aus) {
  let gesamt = 0;
  for (let i = 2; i < z.length; i += 2) gesamt += Math.hypot(z[i] - z[i - 2], z[i + 1] - z[i - 1]);
  let rest = klemme(f, 0, 1) * gesamt;
  for (let i = 2; i < z.length; i += 2) {
    const l = Math.hypot(z[i] - z[i - 2], z[i + 1] - z[i - 1]);
    if (rest <= l || i === z.length - 2) {
      const t = l > 0 ? Math.min(1, rest / l) : 0;
      aus[0] = z[i - 2] + (z[i] - z[i - 2]) * t;
      aus[1] = z[i - 1] + (z[i + 1] - z[i - 1]) * t;
      return aus;
    }
    rest -= l;
  }
  return aus;
}

export class Orb {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext("2d");
    this.name = "wartet";
    this.sw = false;
    this.ziel = ZUSTAENDE.wartet;
    this.ist = kopie(ZUSTAENDE.wartet);
    this.hirn = baueGehirn();
    const n = this.hirn.knoten.length;
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.pt = new Float32Array(n); // Tiefe: 0 hinten, 1 vorn
    this.signale = [];
    this.daten = []; // Datenpakete in den Leitungen
    this.bahnen = null;
    this.bahnLaenge = [1, 1, 0.4, 0.4];
    this.saat = 0;
    this.datenSaat = 0;
    this.zeit = 0;
    this.phase = 0;
    this.dreh = BLICK;
    this.neigung = 0.3;
    this.puls = 0;
    this.scanUhr = 5; // der erste Scan kommt bald nach dem Start
    this.scanY = null;
    this.scanStrecke = null;
    this.scanX = null;
    this.farbSchluessel = "";
    this.laeuft = false;
    this.ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.puffer = document.createElement("canvas");
    this.ort = [0, 0];
    new ResizeObserver(() => this.groesse()).observe(canvas);
    this.groesse();
    document.addEventListener("visibilitychange", () => this.starte());
    this.starte();
  }

  setzen(name) {
    if (!ZUSTAENDE[name]) name = "wartet";
    this.name = name;
    this.ziel = palette(this.sw)[name];
  }

  // Schwarz-Weiß an oder aus; die Farben gleiten hinüber, beim Start sofort.
  schwarzWeiss(an, sofort = false) {
    this.sw = !!an;
    this.ziel = palette(this.sw)[this.name];
    if (sofort) this.ist = kopie(this.ziel);
  }

  // Anstoß von außen (Wort gesprochen, Text erkannt, Antwort da): ein paar Signale und
  // manchmal ein Datenpaket, beim Sprechen hinaus, sonst hinein.
  stoss(staerke = 1) {
    this.puls = Math.min(1.2, this.puls + 0.25 * staerke);
    for (let i = 0; i < Math.ceil(staerke * 2); i++) this.feuere(this.zufallsKnoten(), 2, -1);
    if (Math.random() < 0.3 + 0.4 * staerke) this.sende(this.name !== "spricht");
  }

  groesse() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.c.width = Math.max(1, Math.round(this.c.clientWidth * this.dpr));
    this.c.height = Math.max(1, Math.round(this.c.clientHeight * this.dpr));
    const kachel = document.createElement("canvas"); // Scanlinien: jede dritte Zeile dunkler
    kachel.width = 1;
    kachel.height = Math.max(3, Math.round(1.5 * this.dpr));
    kachel.getContext("2d").fillRect(0, 0, 1, Math.max(1, Math.round(0.5 * this.dpr)));
    this.scanlinien = this.ctx.createPattern(kachel, "repeat");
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
    const ruhe = this.ruhig || (this.name === "wartet" && this.puls < 0.02 && this.ist.aktiv < 0.05);
    if (zeit - this.letzte < (ruhe ? 1000 / 30 : 1000 / 60) - 2) {
      requestAnimationFrame((z) => this.bild(z));
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (zeit - this.letzte) / 1000));
    this.letzte = zeit;
    this.schritt(dt);
    if (this.c.width > 2 && this.c.height > 2) this.zeichne();
    requestAnimationFrame((z) => this.bild(z));
  }

  // --- Bewegung ------------------------------------------------------------------

  schritt(dt) {
    const ist = this.ist;
    naehere(ist, this.ziel, 1 - Math.exp(-dt * 1.6)); // Zustände gleiten weich ineinander
    const langsam = this.ruhig ? 0.3 : 1;
    this.zeit += dt;
    this.phase += dt * 0.085 * ist.schwenk * langsam;
    this.dreh = BLICK + SCHWENK * Math.sin(this.phase) + 0.05 * Math.sin(this.phase * 2.3 + 1);
    this.puls *= Math.exp(-dt * 1.8);

    const { knoten, kanten, laenge } = this.hirn;
    this.saat += dt * ist.signale * langsam;
    while (this.saat >= 1) {
      this.saat -= 1;
      this.feuere(this.zufallsKnoten(), 1 + ((Math.random() * 3) | 0), -1);
    }
    for (let n = this.signale.length - 1; n >= 0; n--) {
      const s = this.signale[n];
      s.t += (dt * ist.tempo * 0.25 * s.v) / laenge[s.k];
      if (s.t < 1) continue;
      const [a, b] = kanten[s.k];
      const ziel = s.von === a ? b : a;
      knoten[ziel].e = Math.min(1.3, knoten[ziel].e + 0.5);
      this.signale[n] = this.signale[this.signale.length - 1];
      this.signale.pop();
      if (s.gen > 0) {
        this.feuere(ziel, s.gen - 1, s.k);
        if (Math.random() < 0.2) this.feuere(ziel, s.gen - 1, s.k);
      }
    }
    const abklingen = Math.exp(-dt * 1.4);
    for (const k of knoten) k.e *= abklingen;

    // Scan: eine Lichtebene gleitet von oben nach unten durchs Gehirn.
    this.scanUhr += dt;
    if (this.scanUhr > 11 - 4 * ist.aktiv) this.scanUhr = 0;
    this.scanY = null;
    if (!this.ruhig && this.scanUhr < 3.2) {
      this.scanPhase = this.scanUhr / 3.2;
      this.scanY = 0.62 - this.scanPhase * 1.24;
      for (const k of knoten) if (Math.abs(k.y - this.scanY) < 0.04) k.e = Math.max(k.e, 0.45);
    }

    // Datenpakete in den Leitungen: beim Zuhören hinein, beim Sprechen hinaus, sonst selten.
    this.datenSaat += dt * (0.06 + 1.1 * ist.rein + 1.3 * ist.raus) * langsam;
    while (this.datenSaat >= 1) {
      this.datenSaat -= 1;
      const summe = ist.rein + ist.raus;
      this.sende(summe < 0.05 ? Math.random() < 0.5 : Math.random() * summe < ist.rein);
    }
    for (let n = this.daten.length - 1; n >= 0; n--) {
      const d = this.daten[n];
      d.s += (dt * 0.55 * d.v * langsam) / this.bahnLaenge[d.b];
      if (d.s < 1) continue;
      this.daten.splice(n, 1);
      // Am Hirnstamm angekommen: Das Gehirn nimmt die Daten auf.
      if (d.rein && d.b < 2) this.feuere(knoten.length - 1, 8, -1);
    }
  }

  zufallsKnoten() {
    return (Math.random() * this.hirn.stamm) | 0;
  }

  feuere(i, gen, ausser) {
    const k = this.hirn.knoten[i];
    if (!k || this.signale.length >= 90) return;
    let wahl = k.kanten;
    if (ausser >= 0 && wahl.length > 1) wahl = wahl.filter((e) => e !== ausser);
    if (!wahl.length) return;
    this.signale.push({ k: wahl[(Math.random() * wahl.length) | 0], von: i, t: 0, gen, v: 0.7 + Math.random() * 0.6 });
  }

  sende(rein) {
    if (this.daten.length >= 10) return;
    this.daten.push({ b: (Math.random() * 4) | 0, s: 0, rein, v: 0.8 + Math.random() * 0.4 });
  }

  // --- Bild ----------------------------------------------------------------------

  projiziere(cx, cy, R) {
    const { knoten } = this.hirn;
    const cd = Math.cos(this.dreh);
    const sd = Math.sin(this.dreh);
    const cp = Math.cos(this.neigung);
    const sp = Math.sin(this.neigung);
    for (let i = 0; i < knoten.length; i++) {
      const k = knoten[i];
      const x1 = k.x * cd + k.z * sd;
      const z1 = -k.x * sd + k.z * cd;
      const y1 = k.y * cp - z1 * sp;
      const z2 = k.y * sp + z1 * cp;
      const f = KAMERA / (KAMERA - z2);
      this.px[i] = cx + x1 * f * R;
      this.py[i] = cy - y1 * f * R;
      this.pt[i] = klemme((z2 + 0.9) / 1.8, 0, 1);
    }
  }

  // Hirnwindungen als Lichtlinien. Feuert eine Zelle in der Nähe oder gleitet die
  // Scan-Ebene vorbei, leuchten sie auf.
  oberflaeche(cx, cy, R, hell) {
    const ctx = this.ctx;
    const { striche: s, naechster, knoten } = this.hirn;
    const cd = Math.cos(this.dreh);
    const sd = Math.sin(this.dreh);
    const cp = Math.cos(this.neigung);
    const sp = Math.sin(this.neigung);
    const stufen = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    const warm = new Path2D();
    const heiss = new Path2D();
    const scan = this.scanY;
    let scanLinks = Infinity;
    let scanRechts = -Infinity;
    let scanY = 0;
    let scanN = 0;
    let ax = 0;
    let ay = 0;
    let az = 0;
    const bild = (x, y, z) => {
      const x1 = x * cd + z * sd;
      const z1 = -x * sd + z * cd;
      const y1 = y * cp - z1 * sp;
      az = y * sp + z1 * cp;
      const f = KAMERA / (KAMERA - az);
      ax = cx + x1 * f * R;
      ay = cy - y1 * f * R;
    };
    for (let i = 0; i < s.length; i += 6) {
      bild(s[i], s[i + 1], s[i + 2]);
      const x0 = ax;
      const y0 = ay;
      const z0 = az;
      bild(s[i + 3], s[i + 4], s[i + 5]);
      const e = knoten[naechster[i / 6]].e;
      const imScan = scan !== null && Math.abs(s[i + 1] - scan) < 0.03;
      if (imScan) {
        scanLinks = Math.min(scanLinks, x0, ax);
        scanRechts = Math.max(scanRechts, x0, ax);
        scanY += y0 + ay;
        scanN += 2;
      }
      let pfad;
      if (e > 0.45 || imScan) pfad = heiss;
      else if (e > 0.18) pfad = warm;
      else pfad = stufen[klemme(((z0 + az + 1.8) * 1.1) | 0, 0, 3)];
      pfad.moveTo(x0, y0);
      pfad.lineTo(ax, ay);
    }
    this.scanStrecke = scanN > 6 ? [scanLinks, scanRechts, scanY / scanN] : null;
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.5) / 4;
      ctx.lineWidth = Math.max(0.6 * this.dpr, R * (0.0022 + 0.003 * t));
      ctx.strokeStyle = rgba(this.ist.haupt, (0.08 + 0.47 * t) * hell);
      ctx.stroke(stufen[i]);
    }
    ctx.lineWidth = Math.max(0.9 * this.dpr, R * 0.0055);
    ctx.strokeStyle = rgba(this.ist.haupt, 0.75);
    ctx.stroke(warm);
    ctx.strokeStyle = rgba(this.ist.neben, 0.95);
    ctx.stroke(heiss);
  }

  // Leitungen wie auf einer Platine: Der Hirnstamm hängt an einem Datenbus, an dessen Enden
  // Anschlüsse sitzen. Nur gerade Bahnen und Knicke von 45 Grad.
  leitungen(cx, cy, R, hell) {
    const ctx = this.ctx;
    const unten = this.hirn.knoten.length - 1;
    const sx = this.px[unten];
    const sy = this.py[unten];
    const yb = cy + R * 1.02;
    const k = R * 0.09;
    const a = cx - R * 0.66;
    const c = cx + R * 0.52;
    this.bahnen = [
      [sx, sy, sx, yb - k, sx - k, yb, cx - R * 1.22, yb],
      [sx, sy, sx, yb - k, sx + k, yb, cx + R * 1.22, yb],
      [a, yb, a - k, yb - k, a - R * 0.34, yb - k],
      [c, yb, c + k, yb + k, c + R * 0.32, yb + k],
    ];
    const pfad = new Path2D();
    const anschluss = new Path2D();
    const q = R * 0.026;
    this.bahnen.forEach((z, nr) => {
      let l = 0;
      pfad.moveTo(z[0], z[1]);
      for (let i = 2; i < z.length; i += 2) {
        pfad.lineTo(z[i], z[i + 1]);
        l += Math.hypot(z[i] - z[i - 2], z[i + 1] - z[i - 1]);
      }
      this.bahnLaenge[nr] = Math.max(0.1, l / R);
      const e = z.length - 2;
      anschluss.rect(z[e] - q, z[e + 1] - q, 2 * q, 2 * q);
    });
    const punkt = new Path2D();
    for (const x of [a, c]) punkt.rect(x - q * 0.5, yb - q * 0.5, q, q);
    ctx.lineCap = "butt";
    ctx.lineJoin = "miter";
    ctx.lineWidth = Math.max(1, R * 0.0045);
    // Bei einer Freigabe laufen die Leitungen gestrichelt wie ein Warnband.
    if (this.ist.stoerung > 0.3) {
      ctx.setLineDash([R * 0.05, R * 0.03]);
      ctx.lineDashOffset = -this.zeit * R * 0.04;
    }
    ctx.strokeStyle = rgba(this.ist.haupt, 0.3 * hell);
    ctx.stroke(pfad);
    ctx.setLineDash([]);
    ctx.strokeStyle = rgba(this.ist.haupt, 0.6 * hell);
    ctx.stroke(anschluss);
    ctx.fillStyle = rgba(this.ist.haupt, 0.6 * hell);
    ctx.fill(punkt);
  }

  // Datenpakete: kurze helle Striche, die den Leitungen samt Knicken folgen
  pakete(R) {
    if (!this.daten.length || !this.bahnen) return;
    const ctx = this.ctx;
    const spur = new Path2D();
    const kopf = R * 0.06;
    const o = this.ort;
    for (const d of this.daten) {
      const z = this.bahnen[d.b];
      const L = this.bahnLaenge[d.b];
      const f = d.rein ? 1 - d.s : d.s; // Ort auf der Bahn, 0 = Anfang
      const zurueck = (d.rein ? 1 : -1) * (0.14 / L); // die Spur liegt hinter dem Paket
      for (let i = 0; i <= 4; i++) {
        aufStrecke(z, f + (zurueck * (4 - i)) / 4, o);
        if (i === 0) spur.moveTo(o[0], o[1]);
        else spur.lineTo(o[0], o[1]);
      }
      ctx.globalAlpha = klemme(Math.min(d.s, 1 - d.s) * 8, 0, 1);
      ctx.drawImage(this.spriteN, o[0] - kopf / 2, o[1] - kopf / 2, kopf, kopf);
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.5 * this.dpr;
    ctx.strokeStyle = rgba(this.ist.neben, 0.7);
    ctx.stroke(spur);
  }

  zeichne() {
    const { ctx, ist, dpr } = this;
    const { knoten, kanten, stamm } = this.hirn;
    const b = this.c.width;
    const h = this.c.height;
    const H = ist.haupt;
    const N = ist.neben;
    const p = this.puls;
    const stoert = !this.ruhig && ist.stoerung > 0.5 && this.zeit % 2.4 < 0.06;
    const hell = ist.hell * (1 - 0.2 * ist.stoerung * (0.5 + 0.5 * Math.sin(this.zeit * 2.2)));
    const R = Math.min(b * 0.36, h * 0.44);
    const cx = b / 2;
    const cy = h * 0.42 + Math.sin(this.zeit * 0.35) * h * 0.008; // schwebt im Wasser
    this.neigung = 0.17 + Math.sin(this.zeit * 0.17) * 0.03;

    const schluessel = H.map((v) => v >> 3).join() + "|" + N.map((v) => v >> 3).join();
    if (schluessel !== this.farbSchluessel) {
      this.farbSchluessel = schluessel;
      this.spriteH = leuchtpunkt(H);
      this.spriteN = leuchtpunkt(N);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, b, h);

    // Schein hinter dem Gehirn; endet innerhalb der Fläche, sonst zeichnet sich ihr Rand ab
    const g = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, Math.min(b, h) * 0.5);
    g.addColorStop(0, rgba(H, 0.18 * hell + p * 0.06));
    g.addColorStop(0.55, rgba(H, 0.045 * hell));
    g.addColorStop(1, rgba(H, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, b, h);

    ctx.globalCompositeOperation = "lighter";
    this.projiziere(cx, cy, R);
    this.leitungen(cx, cy, R, hell);

    ctx.lineCap = "round";
    this.oberflaeche(cx, cy, R, hell);

    // Leitungen in vier Tiefenstufen, dazu ein versetzter Geist in der Nebenfarbe
    const stufen = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    for (const [a, c] of kanten) {
      const s = Math.min(3, (((this.pt[a] + this.pt[c]) / 2) * 4) | 0);
      stufen[s].moveTo(this.px[a], this.py[a]);
      stufen[s].lineTo(this.px[c], this.py[c]);
    }
    const versatz = (1.2 + ist.stoerung * 2 + p) * dpr;
    for (let s = 0; s < 4; s++) {
      const t = (s + 0.5) / 4;
      ctx.lineWidth = (0.4 + 0.7 * t) * dpr;
      ctx.setTransform(1, 0, 0, 1, versatz, 0);
      ctx.strokeStyle = rgba(N, (0.03 + 0.08 * t) * hell);
      ctx.stroke(stufen[s]);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.strokeStyle = rgba(H, (0.05 + 0.24 * t) * hell);
      ctx.stroke(stufen[s]);
    }

    // Zellen: hinten klein und matt, vorn größer, aufleuchtend, wenn ein Signal ankommt
    for (let i = 0; i < knoten.length; i++) {
      const t = this.pt[i];
      const e = knoten[i].e;
      const gr = R * (0.04 + 0.04 * t + e * 0.08) * (i >= stamm ? 1.15 : 1);
      ctx.globalAlpha = klemme((0.12 + 0.45 * t) * hell + e * 0.55, 0, 1);
      ctx.drawImage(this.spriteH, this.px[i] - gr / 2, this.py[i] - gr / 2, gr, gr);
    }
    ctx.globalAlpha = 1;

    // Signale: heller Kopf mit kurzer Spur
    const spur = new Path2D();
    const kopf = R * 0.06;
    for (const s of this.signale) {
      const [a, c] = kanten[s.k];
      const von = s.von;
      const nach = von === a ? c : a;
      const dx = this.px[nach] - this.px[von];
      const dy = this.py[nach] - this.py[von];
      const x = this.px[von] + dx * s.t;
      const y = this.py[von] + dy * s.t;
      const t0 = Math.max(0, s.t - 0.4);
      spur.moveTo(this.px[von] + dx * t0, this.py[von] + dy * t0);
      spur.lineTo(x, y);
      ctx.drawImage(this.spriteN, x - kopf / 2, y - kopf / 2, kopf, kopf);
    }
    ctx.lineWidth = 1.3 * dpr;
    ctx.strokeStyle = rgba(N, 0.6);
    ctx.stroke(spur);

    // Scan: ein gerader Strahl mit Endmarken, darüber ein schwacher Lichtschleier
    const st = this.scanStrecke;
    if (st) {
      if (!this.scanX || this.scanUhr < 0.1) this.scanX = [st[0], st[1]];
      this.scanX[0] += (st[0] - this.scanX[0]) * 0.2;
      this.scanX[1] += (st[1] - this.scanX[1]) * 0.2;
      const a = 0.55 * Math.sin(this.scanPhase * Math.PI) * hell;
      const x0 = this.scanX[0] - R * 0.1;
      const x1 = this.scanX[1] + R * 0.1;
      const y = st[2];
      const schleier = ctx.createLinearGradient(0, y - R * 0.14, 0, y);
      schleier.addColorStop(0, rgba(N, 0));
      schleier.addColorStop(1, rgba(N, a * 0.18));
      ctx.fillStyle = schleier;
      ctx.fillRect(x0, y - R * 0.14, x1 - x0, R * 0.14);
      const m = R * 0.03;
      ctx.lineCap = "butt";
      ctx.lineWidth = 1.2 * dpr;
      ctx.strokeStyle = rgba(N, a);
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.moveTo(x0, y - m);
      ctx.lineTo(x0, y + m);
      ctx.moveTo(x1, y - m);
      ctx.lineTo(x1, y + m);
      ctx.stroke();
    } else {
      this.scanX = null;
    }

    this.pakete(R);

    // Scanlinien wie bei einem Hologramm
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = this.scanlinien;
    ctx.fillRect(0, 0, b, h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    // Störung (nur bei Freigaben, selten): Streifen springen kurz zur Seite
    if (stoert) {
      if (this.puffer.width !== b || this.puffer.height !== h) {
        this.puffer.width = b;
        this.puffer.height = h;
      }
      const pc = this.puffer.getContext("2d");
      pc.clearRect(0, 0, b, h);
      pc.drawImage(this.c, 0, 0);
      for (let i = 0; i < 4; i++) {
        const y0 = Math.random() * h;
        const hh = (0.02 + Math.random() * 0.05) * h;
        const dx = (Math.random() - 0.5) * 0.04 * b;
        ctx.clearRect(0, y0, b, hh);
        ctx.drawImage(this.puffer, 0, y0, b, hh, dx, y0, b, hh);
      }
    }
  }
}

// --- Das Meer hinter allem ----------------------------------------------------------

const MEER_VS = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const MEER_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 u_aufl;
uniform float u_zeit;
uniform vec3 u_farbe;
uniform float u_aktiv;
uniform vec2 u_licht;
uniform float u_grau;
varying vec2 v_uv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 hash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}

// Wandernde Zellen; klein an den Zellgrenzen, dort entsteht das Lichtnetz.
float zellrand(vec2 p, float t) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = 0.5 + 0.45 * sin(t + 6.2831 * hash2(i + g));
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; }
      else if (d < d2) { d2 = d; }
    }
  }
  return sqrt(d2) - sqrt(d1);
}

float kaustik(vec2 p, float t) {
  vec2 w = p + 0.18 * vec2(sin(p.y * 1.9 + t * 0.7), cos(p.x * 1.7 - t * 0.6));
  float a = 1.0 - smoothstep(0.0, 0.16, zellrand(w, t * 0.55));
  float b = 1.0 - smoothstep(0.0, 0.13, zellrand(w * 1.6 + 3.7, t * 0.43 + 1.3));
  a = a * a * sqrt(a);
  b = b * b * sqrt(b);
  return a * 0.55 + b * 0.4 + a * b * 0.9;
}

// Sechseck-Raster: 0 auf den Kanten, 0.5 in der Mitte
float sechseck(vec2 p) {
  vec2 s = vec2(1.0, 1.7320508);
  vec2 a = mod(p, s) - s * 0.5;
  vec2 b = mod(p - s * 0.5, s) - s * 0.5;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  vec2 q = abs(g);
  return 0.5 - max(dot(q, s * 0.5), q.x);
}

// Meeresschnee: sinkt langsam, funkelt ein wenig
float schnee(vec2 p, float t, float dichte, float tempo) {
  p *= dichte;
  p.y += t * tempo;
  p.x += sin(p.y * 0.9 + t * 0.25) * 0.25;
  vec2 i = floor(p);
  vec2 f = fract(p) - 0.5;
  vec2 o = (hash2(i) - 0.5) * 0.6;
  float r = 0.03 + 0.04 * hash(i + 4.1);
  float d = length(f - o);
  float da = step(0.45, hash(i + 9.3));
  float funkeln = 0.6 + 0.4 * sin(t * (1.0 + hash(i)) * 2.0 + hash(i + 2.0) * 6.2831);
  return da * funkeln * (1.0 - smoothstep(r * 0.2, r, d));
}

float strahlen(vec2 uv, float t, float asp) {
  float x = (uv.x - 0.5) * asp + (1.0 - uv.y) * 0.45;
  float s = sin(x * 5.0 + t * 0.12) * 0.5 + 0.5;
  s *= sin(x * 11.0 - t * 0.09 + 1.7) * 0.5 + 0.5;
  s *= sin(x * 2.3 + t * 0.05 + 0.4) * 0.5 + 0.5;
  return s * s * smoothstep(0.1, 1.0, uv.y);
}

void main() {
  vec2 uv = clamp(v_uv, 0.0, 1.0);
  float asp = u_aufl.x / u_aufl.y;
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y);
  float t = u_zeit;
  float tiefe = mix(0.35, 1.0, uv.y);

  vec3 col = mix(vec3(0.004, 0.018, 0.03), vec3(0.01, 0.075, 0.105), smoothstep(0.0, 1.0, uv.y));
  col += vec3(0.1, 0.45, 0.55) * strahlen(uv, t, asp) * 0.1;

  float k = kaustik(p * 3.2, t);
  col += vec3(0.2, 0.85, 1.0) * k * 0.085 * tiefe;

  float kante = 1.0 - smoothstep(0.0, 0.045, sechseck(p * 14.0));
  col += vec3(0.15, 0.8, 1.0) * kante * (0.012 + k * 0.11) * tiefe;

  float unten = 1.0 - uv.y;
  col += vec3(1.0, 0.17, 0.84) * unten * unten * unten * 0.05;
  col += vec3(0.6, 0.3, 1.0) * pow(unten, 6.0) * 0.04;

  vec2 lp = vec2((u_licht.x - 0.5) * asp, u_licht.y);
  col += u_farbe * exp(-length(p - lp) * 3.2) * (0.06 + 0.07 * u_aktiv);

  col += vec3(0.55, 0.85, 1.0) * schnee(p, t, 9.0, 0.02) * 0.1;
  col += vec3(0.55, 0.85, 1.0) * schnee(p + 7.3, t, 16.0, 0.012) * 0.07;
  col += vec3(0.3, 1.0, 0.8) * schnee(p + 2.1, t, 7.0, 0.03) * 0.1;

  vec2 v = uv - 0.5;
  col *= 1.0 - dot(v, v) * 0.9;
  col = mix(col, vec3(dot(col, vec3(0.2126, 0.7152, 0.0722)) * 1.25), u_grau);
  col += (hash(gl_FragCoord.xy + fract(t)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

export class Meer {
  // anker: das Element, um das herum das Wasser in der Farbe des Zustands leuchtet
  constructor(canvas, anker) {
    this.c = canvas;
    this.anker = anker;
    this.name = "wartet";
    this.sw = false;
    this.grau = 0;
    this.ziel = ZUSTAENDE.wartet;
    this.farbe = ZUSTAENDE.wartet.haupt.slice();
    this.aktiv = 0;
    this.t = Math.random() * 200; // jedes Mal ein anderes Muster
    this.laeuft = false;
    this.bereit = false;
    this.ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.gl = canvas.getContext("webgl", {
      alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power",
    });
    if (!this.gl || !this.einrichten()) {
      canvas.hidden = true; // ohne WebGL bleibt der Farbverlauf aus dem CSS
      return;
    }
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.bereit = false;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      if (this.einrichten()) this.starte();
    });
    new ResizeObserver(() => this.groesse()).observe(canvas);
    document.addEventListener("visibilitychange", () => this.starte());
    this.starte();
  }

  setzen(name) {
    this.name = ZUSTAENDE[name] ? name : "wartet";
    this.ziel = palette(this.sw)[this.name];
  }

  schwarzWeiss(an, sofort = false) {
    this.sw = !!an;
    this.ziel = palette(this.sw)[this.name];
    if (sofort) {
      this.grau = this.sw ? 1 : 0;
      this.farbe = this.ziel.haupt.slice();
    }
  }

  einrichten() {
    const gl = this.gl;
    const shader = (art, quelle) => {
      const s = gl.createShader(art);
      gl.shaderSource(s, quelle);
      gl.compileShader(s);
      if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s;
      if (!gl.isContextLost()) console.warn("Jarvis: Hintergrund ohne WebGL:", gl.getShaderInfoLog(s));
      return null;
    };
    const vs = shader(gl.VERTEX_SHADER, MEER_VS);
    const fs = shader(gl.FRAGMENT_SHADER, MEER_FS);
    if (!vs || !fs) return false;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, "a_pos");
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    for (const n of ["u_aufl", "u_zeit", "u_farbe", "u_aktiv", "u_licht", "u_grau"]) this.u[n] = gl.getUniformLocation(prog, n);
    this.bereit = true;
    this.groesse();
    return true;
  }

  // Wasser darf weich sein: höchstens 1600 × 1000 Pixel rechnen, den Rest skaliert der Browser.
  groesse() {
    const b = this.c.clientWidth || innerWidth;
    const h = this.c.clientHeight || innerHeight;
    const skala = Math.min(1, 1600 / b, 1000 / h);
    this.c.width = Math.max(1, Math.round(b * skala));
    this.c.height = Math.max(1, Math.round(h * skala));
    if (this.bereit) this.gl.viewport(0, 0, this.c.width, this.c.height);
  }

  starte() {
    if (this.laeuft || document.hidden || !this.bereit) return;
    this.laeuft = true;
    this.letzte = performance.now();
    requestAnimationFrame((z) => this.bild(z));
  }

  bild(zeit) {
    if (document.hidden || !this.bereit) {
      this.laeuft = false;
      return;
    }
    // 30 Bilder pro Sekunde reichen für Wasser; bei „weniger Bewegung“ 10 und langsam.
    if (zeit - this.letzte < (this.ruhig ? 100 : 1000 / 30) - 2) {
      requestAnimationFrame((z) => this.bild(z));
      return;
    }
    const dt = Math.min(0.1, Math.max(0, (zeit - this.letzte) / 1000));
    this.letzte = zeit;
    const k = 1 - Math.exp(-dt * 1.6);
    for (let i = 0; i < 3; i++) this.farbe[i] += (this.ziel.haupt[i] - this.farbe[i]) * k;
    this.aktiv += (this.ziel.aktiv - this.aktiv) * k;
    this.grau += ((this.sw ? 1 : 0) - this.grau) * k;
    this.t += dt * (this.ruhig ? 0.15 : 0.45 + 0.3 * this.aktiv);

    const gl = this.gl;
    const r = this.anker.getBoundingClientRect();
    gl.uniform2f(this.u.u_aufl, this.c.width, this.c.height);
    gl.uniform1f(this.u.u_zeit, this.t % 3600);
    gl.uniform3f(this.u.u_farbe, this.farbe[0] / 255, this.farbe[1] / 255, this.farbe[2] / 255);
    gl.uniform1f(this.u.u_aktiv, this.aktiv);
    gl.uniform1f(this.u.u_grau, this.grau);
    gl.uniform2f(this.u.u_licht, (r.left + r.width / 2) / innerWidth, 1 - (r.top + r.height * 0.42) / innerHeight);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    requestAnimationFrame((z) => this.bild(z));
  }
}
