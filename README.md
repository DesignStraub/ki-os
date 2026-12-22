# KI-OS

Eine Sprach-Oberfläche für [Claude Code](https://code.claude.com), Arbeitstitel „Jarvis“: ein Vollbild-Fenster mit Animation, in dem man mit Claude spricht oder tippt. Claude Code bleibt unverändert. Jarvis hängt sich als [Kanal](https://code.claude.com/docs/en/channels-reference) an (Channels sind eine Research Preview).

Stand: 0.3. Konzept: [KONZEPT.md](KONZEPT.md).

![Jarvis im Vollbild: links das Cyber-Gehirn und das Gespräch, rechts eine Seite mit Ausführlichem, unten das Eingabefeld](docs/jarvis-farbe.jpg)

## Voraussetzungen

- Claude Code, angemeldet mit einem claude.ai-Abo (Pro, Max oder Ultra) oder einem API-Schlüssel der Console. Bei Team und Enterprise muss ein Admin Channels erst freischalten.
- Python 3.9 oder neuer (nur Standardbibliothek).
- Google Chrome (für Vollbild, Spracheingabe und Vorlesen auf dem Gerät). Ohne Chrome öffnet sich der Standard-Browser, dann ohne Vollbild und meist ohne Spracheingabe.
- macOS. Linux (Chromium) ist vorbereitet, aber nicht getestet.

## Starten

Im Ordner, in dem Claude arbeiten soll:

```sh
/pfad/zu/KI-OS/jarvis
```

Die letzte Unterhaltung fortsetzen: `/pfad/zu/KI-OS/jarvis -c`. Weitere Schalter gehen unverändert an Claude Code. Achtung: `-c` nimmt die neueste Unterhaltung in diesem Ordner, auch eine aus der Claude-App. Im Zweifel ohne `-c` starten.

Claude Code fragt beim Start, ob du den Entwickler-Kanal laden willst. Das bestätigst du selbst. Die Meldung „no MCP server configured with that name“ beim Start ist harmlos: Der Kanal kommt über `--mcp-config` und läuft trotzdem.

Danach öffnet sich Jarvis im Vollbild, als eigenes Chrome-Fenster mit eigenem Profil (im Dock steht dann ein zweites Chrome-Symbol). Beenden: Claude Code im Terminal beenden, das Fenster schließt sich mit.

## Bedienen

- **Sprechen:** Mikrofon-Taste antippen und sprechen. Nach einer Pause schickt Jarvis ab; nochmal tippen schickt sofort ab, Esc verwirft.
- **„Hey Jarvis“:** Die Funkwellen-Taste oben schaltet das Wachwort ein. Dann hört Jarvis mit und reagiert auf „Hey Jarvis, …“: Der Rest des Satzes geht als Nachricht raus. Sagst du nur „Hey Jarvis“, wartet Jarvis auf den nächsten Satz. Der Weckruf unterbricht auch das Vorlesen. Esc verwirft.
- **Tippen:** Enter sendet, Shift+Enter macht eine neue Zeile.
- **Antworten:** Jarvis liest kurz vor und markiert das gesprochene Wort. Danach klappt die Blase ein; ein Klick öffnet sie wieder. „Vorlesen“ liest noch einmal.
- **Ausführliches** (Listen, Code, Dokumente) erscheint als eigene Seite neben dem Gespräch und wird nicht vorgelesen. Kopieren und Speichern (als Markdown) oben rechts, mehrere Dokumente als Reiter.
- **Freigaben** kommen als Karte mit Erlauben und Ablehnen. Die Entscheidung trifft immer der Nutzer.
- **Esc** bricht der Reihe nach ab: Zuhören, Weckruf, Vorlesen, Rückfrage, Dokument.
- Tasten oben: Wachwort, Schwarz-Weiß oder Farbe, Vorlesen aus oder an, Vollbild. Vollbild verlassen: ⌃⌘F.

![Dieselbe Ansicht in Schwarz-Weiß](docs/jarvis-sw.jpg)

## Spracheingabe und Vorlesen

Beides läuft nur auf dem Gerät: Die Spracherkennung nutzt Chromes Erkennung auf dem Rechner (`processLocally`), vorgelesen wird nur mit Stimmen des Systems. Weder Ton noch Text gehen dafür an einen Server.

Beim ersten Mal fragt Jarvis, ob Chrome das Sprachpaket herunterladen darf (einmalig). macOS und Chrome fragen außerdem einmal nach dem Mikrofon.

Das Wachwort ist von Haus aus aus. Eingeschaltet hört Jarvis dauerhaft mit, solange das Fenster offen ist; Chrome zeigt dann die Mikrofon-Anzeige. Erkannt wird auch dabei nur auf dem Gerät. Die Erkennung kennt den Namen nicht immer, deshalb zählen auch ähnliche Schreibweisen und „Jarvis“ allein am Satzanfang.

## Einstellungen

Über Umgebungsvariablen, alle optional:

| Variable | Wirkung |
|---|---|
| `JARVIS_PORT` | Port des Fensters (Standard 5278, nur auf 127.0.0.1). Ist er belegt, nimmt Jarvis einen freien Port und ein Wegwerf-Profil. |
| `JARVIS_PROFIL` | Ordner für das Chrome-Profil (Standard: `~/Library/Application Support/KI-OS/Fenster`, unter Linux `~/.local/share/ki-os/fenster`). |
| `JARVIS_VOLLBILD=0` | Fenster statt Vollbild. |

## Tests

```sh
python3 -m unittest discover -s tests -v
```

## Lizenz

GNU General Public License v3.0 (GPL-3.0-only), siehe [LICENSE](LICENSE). Claude Code selbst gehört Anthropic und fällt nicht darunter.
