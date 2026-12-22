# KI-OS – Projektregeln

Sprach-Oberfläche „Jarvis“ für Claude Code: erst auf dem Mac, später als Debian-Gerät. Konzept und Stand: `KONZEPT.md`.

## Arbeitsweise
- Kleine, prüfbare Schritte. Kleine Commits mit klarer Nachricht.
- Nicht raten: Befehle, Pakete und Schnittstellen nachsehen oder ausprobieren.
- Nie behaupten, dass etwas funktioniert, ohne es getestet zu haben. Ungetestetes klar kennzeichnen.
- Bei Unklarheit oder Fehlschlag: anhalten, Problem beschreiben, nachfragen.
- Kein `sudo` ohne Bestätigung. Jede Installation auf dem Mac vorher nennen.

## Open Source
- GPL-3.0-only. Neue Dateien bekommen die Zeile `SPDX-License-Identifier: GPL-3.0-only`.
- Nichts Persönliches ins Repo: keine Pfade mit Benutzernamen, keine E-Mail-Adressen, keine Geheimnisse.
- Veröffentlichen (GitHub, Push) nur nach ausdrücklichem Ja.

## Schlank
- Kanal: Python 3, nur Standardbibliothek. Läuft mit Python 3.9 (Mac) und 3.13 (Debian 13): kein `match`, keine `X | Y`-Typannotationen.
- Fenster: reines HTML/CSS/JS, kein Framework, kein Build-Schritt, keine externen Quellen.

## Claude Code anbinden (verbindlich)
- Nur dokumentierte Schnittstellen: Channels, Hooks, MCP. Nie die Terminal-Ausgabe auslesen, nie Dialoge per Tastendruck bestätigen.
- Bestätigungen (Entwickler-Kanal, Vertrauen in einen Ordner, Freigaben) gibt immer der Nutzer selbst.
- Der Kanal verhandelt nie die MCP-Revision 2026-07-28 (dann registriert Claude Code ihn nicht als Kanal).

## Sicherheit (verbindlich)
- HTTP nur auf 127.0.0.1. Token pro Start (`secrets`, ≥ 128 Bit), Übergabe im URL-Fragment, Rückgabe im Header `X-Jarvis-Token`, Vergleich mit `secrets.compare_digest`. Host- und Origin-Header prüfen.
- Fenster mit strenger CSP: kein Inline-Script, keine fremden Quellen. Text von Claude oder aus Freigaben nur als Text einsetzen (`textContent`), nie als HTML.
- Vorlesen nur mit Stimmen, die auf dem Gerät laufen (`localService`).
- Spracheingabe nur auf dem Gerät (`processLocally`), nie über einen Server. Sprachpakete lädt Chrome erst, wenn der Nutzer im Fenster zugestimmt hat.
- stdout des Kanals gehört allein dem MCP-Protokoll; Meldungen gehen nach stderr. Kindprozesse bekommen nie dieses stdout.
- Kein `shell=True`, Argumente immer als Liste.

## Befehle
```
./jarvis                                   # Claude Code mit Jarvis-Fenster starten (im Ordner, in dem Claude arbeiten soll)
./jarvis -c                                # dasselbe, letzte Unterhaltung fortsetzen
python3 -m unittest discover -s tests -v   # Tests
```
