# KI-OS

Eine Sprach-Oberfläche für [Claude Code](https://code.claude.com), Arbeitstitel „Jarvis“: ein Fenster mit Animation, in dem man mit Claude spricht oder tippt. Claude Code bleibt unverändert. Jarvis hängt sich als [Kanal](https://code.claude.com/docs/en/channels-reference) an (Channels sind eine Research Preview).

Stand: 0.1 in Arbeit. Konzept: [KONZEPT.md](KONZEPT.md).

## Voraussetzungen

- Claude Code, angemeldet mit einem claude.ai-Abo (Pro, Max oder Ultra) oder einem API-Schlüssel der Console. Bei Team und Enterprise muss ein Admin Channels erst freischalten.
- Python 3.9 oder neuer (nur Standardbibliothek).
- macOS. Linux ist vorbereitet, aber nicht getestet.

## Starten

Im Ordner, in dem Claude arbeiten soll:

```sh
/pfad/zu/KI-OS/jarvis
```

Claude Code fragt beim Start, ob du den Entwickler-Kanal laden willst. Das bestätigst du selbst. Danach öffnet sich das Jarvis-Fenster (mit Google Chrome als eigenes Fenster, sonst im Standard-Browser). Beenden: Claude Code im Terminal beenden.

## Tests

```sh
python3 -m unittest discover -s tests -v
```

## Lizenz

GNU General Public License v3.0 (GPL-3.0-only), siehe [LICENSE](LICENSE). Claude Code selbst gehört Anthropic und fällt nicht darunter.
