// SPDX-License-Identifier: GPL-3.0-only
// Einfaches Markdown als DOM, ohne HTML zu interpretieren: Text von Claude
// landet nur als Textknoten im Fenster.

export function zeigeMarkdown(ziel, md) {
  ziel.replaceChildren();
  const zeilen = String(md || "").replace(/\r\n?/g, "\n").split("\n");
  let absatz = [];
  let liste = null;

  const absatzAus = () => {
    if (absatz.length) {
      const p = el("p");
      inline(p, absatz.join(" "));
      ziel.append(p);
      absatz = [];
    }
  };

  let i = 0;
  while (i < zeilen.length) {
    const z = zeilen[i];

    const zaun = z.match(/^\s*(```|~~~)/);
    if (zaun) {
      absatzAus();
      liste = null;
      const code = [];
      i++;
      while (i < zeilen.length && !zeilen[i].trim().startsWith(zaun[1])) code.push(zeilen[i++]);
      i++;
      ziel.append(vorformatiert(code.join("\n")));
      continue;
    }

    if (/^\s*\|/.test(z)) {
      // Tabellen bleiben in fester Schrift lesbar.
      absatzAus();
      liste = null;
      const tabelle = [];
      while (i < zeilen.length && /^\s*\|/.test(zeilen[i])) tabelle.push(zeilen[i++].trim());
      ziel.append(vorformatiert(tabelle.join("\n")));
      continue;
    }

    const titel = z.match(/^(#{1,6})\s+(.*)$/);
    if (titel) {
      absatzAus();
      liste = null;
      const h = el(titel[1].length <= 2 ? "h3" : "h4");
      inline(h, titel[2]);
      ziel.append(h);
      i++;
      continue;
    }

    const punkt = z.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
    if (punkt) {
      absatzAus();
      const nummeriert = /\d/.test(punkt[1]);
      if (!liste || liste.nummeriert !== nummeriert) {
        liste = { knoten: el(nummeriert ? "ol" : "ul"), nummeriert };
        ziel.append(liste.knoten);
      }
      const li = el("li");
      inline(li, punkt[2]);
      liste.knoten.append(li);
      i++;
      continue;
    }

    if (!z.trim()) {
      absatzAus();
      liste = null;
    } else {
      liste = null;
      absatz.push(z.trim());
    }
    i++;
  }
  absatzAus();
}

function el(name) {
  return document.createElement(name);
}

function vorformatiert(text) {
  const pre = el("pre");
  const code = el("code");
  code.textContent = text;
  pre.append(code);
  return pre;
}

function inline(ziel, text) {
  for (const teil of text.split(/(`[^`]+`|\*\*[^*]+\*\*)/)) {
    if (!teil) continue;
    if (teil.length > 2 && teil.startsWith("`") && teil.endsWith("`")) {
      const c = el("code");
      c.textContent = teil.slice(1, -1);
      ziel.append(c);
    } else if (teil.length > 4 && teil.startsWith("**") && teil.endsWith("**")) {
      const b = el("strong");
      b.textContent = teil.slice(2, -2);
      ziel.append(b);
    } else {
      ziel.append(document.createTextNode(teil));
    }
  }
}
