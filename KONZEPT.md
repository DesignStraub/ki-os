# KI-OS: Konzept

Stand 22.12.2026, so abgestimmt.

## Ziel

Eine Sprach-Oberfläche für Claude Code, Arbeitstitel „Jarvis“. Man spricht oder tippt, Jarvis antwortet kurz gesprochen und zeigt Ausführliches an: Text, Code, Dokumente. Mehrere Vorgänge laufen nebeneinander, so wie Sitzungen in Claude Code. Erst als App auf dem Mac, später als Gerät: ein schlankes Debian, das direkt in Jarvis startet.

Das Projekt ist komplett Open Source (GPL-3.0, wie One Humanity OS). Claude Code selbst gehört Anthropic und ist nicht quelloffen.

## Grundidee

- Keine eigene KI und kein eigenes Betriebssystem. Claude Code bleibt unverändert und aktualisiert sich selbst.
- Angebunden wird nur über offizielle Schnittstellen (Channels, Hooks, MCP). Jarvis liest nie die Terminal-Ausgabe und bestätigt nie Dialoge. So muss Jarvis bei Änderungen an Claude Code kaum nachziehen.
- Claude ist das Gehirn. Andere KIs ließen sich später über ein Zwischenstück anschließen; gebaut wird jetzt nur Claude.
- Keine Reibung und keine Sperren.

## Bausteine

| Baustein | Aufgabe | Ab |
|---|---|---|
| Gehirn | Claude Code mit dem eigenen Abo | 0.1 |
| Kanal | eigener Channel: Nachrichten rein, Antworten raus, Freigaben ins Fenster | 0.1 |
| Gesicht | Vollbild-Fenster mit Cyber-Gehirn (wartet, hört zu, denkt, spricht, braucht dich), Sprechblasen und eine Seite für Ausführliches | 0.2 |
| Ohren und Mund | auf dem Gerät: Spracherkennung, Wachwort „Hey Jarvis“ und Stimmen über Chrome, später vielleicht Whisper und eine eigene Stimme | 0.2 |
| Kern | Vorgänge (Sitzung plus Ordner), Bestätigung vor Aktionen nach außen | später |
| Hände | Werkzeuge von Claude Code, MCP-Server, Befehle wie `lp` | später |

## Bedingungen (Stand 22.12.2026)

- Das Abo ist ausdrücklich nur im unveränderten Claude Code erlaubt, und genau das nutzt ein Kanal. Eigene Programme mit dem Agent SDK sollen einen API-Schlüssel nutzen. Den gibt es derzeit nicht, also vorerst kein Plan B über die API.
- Channels sind eine Research Preview. Ein eigener Kanal läuft nur mit `--dangerously-load-development-channels`, und Claude Code fragt bei jedem Start nach. Das bestätigt der Nutzer selbst.
- Ein Kanal darf nicht auf der MCP-Revision 2026-07-28 verbinden, sonst registriert Claude Code ihn nicht. Der Jarvis-Kanal bleibt deshalb auf 2025-11-25.
- Notlösung, falls Channels wegfallen: Claude Code im Terminal, VoiceMode für die Stimme und Hooks für die Animation (nicht ausprobiert).

## Was es schon gibt (geprüft am 22.12.2026)

- [ethanplusai/jarvis](https://github.com/ethanplusai/jarvis): nah an der Idee, aber Builds ohne Rückfragen (`--dangerously-skip-permissions`), eine kostenpflichtige Stimme als Pflicht und eine Lizenz nur für privaten Gebrauch.
- [adewaskar/jarvis](https://github.com/adewaskar/jarvis) (MIT): 3D-Gesicht, nutzt das Abo aber über das Agent SDK. Das sieht Anthropic für fremde Programme nicht vor.
- [VoiceMode](https://github.com/mbailey/voicemode) (MIT): Stimme für Claude Code über MCP, auch lokal, ohne Fenster.
- [fakechat](https://github.com/anthropics/claude-plugins-official/tree/main/external_plugins/fakechat) (Anthropic, Apache 2.0): Demo-Kanal mit Webseite. Jarvis übernimmt das Prinzip, ergänzt Freigaben und prüft, wer verbinden darf.

## Schritt 0.1: das kleine Fenster

- Kanal in Python (nur Standardbibliothek), Fenster in HTML, CSS und JavaScript ohne Framework.
- Tippen oder Mac-Diktat. Die Antwort steht im Fenster und wird vorgelesen. Freigaben mit Erlauben und Ablehnen.
- Eine Sitzung, nichts geht nach außen.
- Fertig, wenn der Nutzer im Fenster etwas fragt, die Antwort hört und eine Freigabe erteilt.
- Stand 22.12.: Frage aus dem Fenster kam in Claude Code an, Claude antwortete über das Fenster (live getestet). Hören und eine echte Freigabe stehen noch aus.

## Schritt 0.2: Vollbild-App (vom Nutzer gewünscht am 22.12.2026)

- Vollbild in einem eigenen Chrome-Profil mit fester Adresse (127.0.0.1:5278), damit Mikrofon-Erlaubnis und Einstellungen bleiben. Schrift und Kugel wachsen mit dem Bildschirm, bis 4K.
- Sprechblasen: Das Neueste steht im Fokus, Älteres und schon Gesprochenes klappt ein, ein Klick öffnet es wieder.
- Ausführliches als eigene Seite neben dem Gespräch, so gesetzt, dass es möglichst auf eine Seite passt. Mehrere Dokumente als Reiter, Kopieren und Speichern.
- Mikrofon-Taste mit Spracherkennung auf dem Gerät (`processLocally`). Das Sprachpaket lädt Chrome erst nach Rückfrage im Fenster.
- Vorlesen mit Wort-Markierung, unterbrechbar per Mikrofon-Taste oder Esc. Anzeige, wie lange Claude schon nachdenkt.
- Fertig, wenn der Nutzer am Mac per Sprache fragt, die Antwort hört und eine Freigabe erteilt.

## Schritt 0.3: Cyber-Gehirn, Schwarz-Weiß, Wachwort (vom Nutzer gewünscht am 22.12.2026)

- Animation als holografisches Gehirn mit Windungen, Nervennetz und Signalen, darunter ein Meer im Tiefsee-Stil (WebGL), Oberfläche im Unterwasser-Cyberpunk-Stil. Läuft mit höchstens 60 Bildern pro Sekunde, in Ruhe mit 30.
- Schwarz-Weiß-Version per Taste, die Wahl bleibt gespeichert.
- Wachwort „Hey Jarvis“: dauerhafte Spracherkennung auf dem Gerät, nur nach Einschalten. Was nach dem Weckruf kommt, geht als Nachricht raus. Freigaben gehen weiterhin nur per Klick.
- Geprüft im eingebauten Browser mit nachgestellter Spracherkennung. Mit echtem Mikrofon noch nicht getestet.

## Schritt 0.3.1: Ruhiger, Gehirn von der Seite (vom Nutzer gewünscht am 22.12.2026)

- Das Gehirn zeigt sich von der Seite (Stirn, Schläfenlappen, Kleinhirn, Hirnstamm, Furchen dazwischen) und schwenkt nur sanft hin und her, statt sich ganz zu drehen. Von vorn sah es aus wie zwei runde Hälften.
- Keine runden Grafiken mehr: Ringe, Blasen und Sonar sind weg. Darunter liegen Leiterbahnen mit Knicken von 45 Grad; beim Zuhören fließen Daten hinein, beim Sprechen hinaus. Der Scan ist ein gerader Strahl. Knöpfe und Lämpchen sind eckig.
- Alles gemächlicher: ein Schwenk dauert gut eine Minute, weniger Signale, Scan seltener, das Meer fließt langsamer, kein Flackern mehr beim Wechsel des Zustands.
- Ein doppeltes „Hey Jarvis“ geht nicht mehr als Nachricht raus.
- Geprüft mit Bildern aus einem unsichtbaren Chrome; die Zeichenzeit pro Bild ist wie vorher. Im echten Fenster des Nutzers noch nicht gesehen.

## Danach (Ideen, nicht beschlossen)

- Gehirn als Karte statt Chatverlauf: Jedes Projekt bekommt einen Bereich im Gehirn, Gespräche landen dort als Einträge, man zoomt hinein. Am Anfang einmal die Projektordner sichten (Wunsch vom 22.12.2026, Konzept noch offen).
- Ausdrucksstärkere Stimme: ein Sprachmodell auf dem Gerät oder ein Dienst im Netz. Ein Dienst hieße, dass Text den Rechner verlässt; das entscheidet der Nutzer (Wunsch vom 22.12.2026).

- Zwei Vorgänge nebeneinander. Whisper, falls Chromes Erkennung auf dem Gerät nicht reicht.
- Gerät: Debian 13 minimal, startet direkt in Jarvis, Claude Code aus Anthropics apt-Quelle, Basis aus One Humanity OS.
- Für ein Gerät ein eigener Name statt „Jarvis“ (Figur aus Iron Man), dann mit eigenem Wachwort. „Claude Code“ darf nicht im Namen stehen.
