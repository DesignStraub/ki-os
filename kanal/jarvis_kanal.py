#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Jarvis-Kanal: verbindet das Jarvis-Fenster mit einer Claude-Code-Sitzung.

Claude Code startet dieses Programm als MCP-Server über stdio und lädt es als
Kanal (Channels, Research Preview). Der Kanal
- schickt Nachrichten aus dem Fenster als `notifications/claude/channel` in die Sitzung,
- bietet das Werkzeug `reply`, mit dem Claude ins Fenster antwortet,
- leitet Freigabe-Anfragen ins Fenster weiter und gibt die Entscheidung zurück,
- liefert das Fenster über HTTP aus, nur auf 127.0.0.1 und nur mit Token.

Nur Standardbibliothek; läuft mit Python 3.9 (Mac) und 3.13 (Debian 13).
stdout gehört allein dem MCP-Protokoll, Meldungen gehen nach stderr.
"""

import json
import os
import queue
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

NAME = "jarvis"
VERSION = "0.2.0"

# Fester Port, damit das Fenster immer dieselbe Herkunft hat: Dann bleiben
# Mikrofon-Freigabe und Einstellungen erhalten. 5278 = „JARV“ auf der
# Telefontastatur. Ist er belegt (zweite Sitzung), nimmt der Kanal einen zufälligen.
STANDARD_PORT = 5278

# Nur Revisionen vor 2026-07-28: Auf dieser Revision registriert Claude Code
# einen Server nicht als Kanal (Claude-Code-Doku, „Push messages with channels“).
PROTOKOLLE = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")

FENSTER_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fenster")
DATEIEN = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/orb.js": ("orb.js", "text/javascript; charset=utf-8"),
    "/text.js": ("text.js", "text/javascript; charset=utf-8"),
    "/verlauf.js": ("verlauf.js", "text/javascript; charset=utf-8"),
    "/seite.js": ("seite.js", "text/javascript; charset=utf-8"),
    "/sprache.js": ("sprache.js", "text/javascript; charset=utf-8"),
    "/stil.css": ("stil.css", "text/css; charset=utf-8"),
}
CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "
    "connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
)

MAX_KOERPER = 64 * 1024
MAX_TEXT = 8000
MAX_DETAILS = 200000
VERLAUF = 40
ID_MUSTER = re.compile(r"^[0-9a-f-]{8,40}$")

ANWEISUNG = (
    'Nachrichten aus dem Jarvis-Fenster kommen als <channel source="jarvis" message_id="...">. '
    "Der Nutzer sieht nur dieses Fenster, nicht das Terminal. Was er sehen oder hören soll, "
    "schickst du mit dem Werkzeug reply. In `text` stehen ein bis drei kurze Sätze zum Vorlesen, "
    "ohne Markdown, ohne Listen und ohne Code. Alles Ausführliche (Listen, Code, Dokumente, "
    "Tabellen, Quellen) gehört als Markdown in `details`, mit einem kurzen `titel`. Das Fenster "
    "zeigt es als eigene Seite an und liest es nicht vor. "
    "Antworte in der Sprache des Nutzers. Bei längeren Aufgaben schicke zuerst eine kurze "
    "Zwischenmeldung mit `weiter: true` und am Ende das Ergebnis."
)

WERKZEUGE = [
    {
        "name": "reply",
        "description": (
            "Antwort ins Jarvis-Fenster schicken. `text` wird vorgelesen: ein bis drei kurze Sätze, "
            "ohne Markdown. Ausführliches gehört in `details` (Markdown): Das wird angezeigt, aber "
            "nicht vorgelesen. `weiter: true` für eine Zwischenmeldung, nach der du weiterarbeitest."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "text": {"type": "string", "description": "Kurze Antwort zum Vorlesen (ein bis drei Sätze)."},
                "details": {"type": "string", "description": "Optional: Ausführliches als Markdown, wird nur angezeigt."},
                "titel": {"type": "string", "description": "Optional: kurzer Titel für details (Überschrift der Seite)."},
                "weiter": {"type": "boolean", "description": "true, wenn du nach dieser Meldung weiterarbeitest."},
            },
            "required": ["text"],
        },
    },
    {
        "name": "fenster_oeffnen",
        "description": "Öffnet das Jarvis-Fenster erneut, zum Beispiel wenn der Nutzer es geschlossen hat.",
        "inputSchema": {"type": "object", "properties": {}},
    },
]


def log(text):
    print("jarvis: " + text, file=sys.stderr, flush=True)


def jetzt():
    return int(time.time() * 1000)


def text_von(wert, grenze):
    return wert[:grenze] if isinstance(wert, str) else ""


def ergebnis(text, fehler=False):
    antwort = {"content": [{"type": "text", "text": text}]}
    if fehler:
        antwort["isError"] = True
    return antwort


CHROME_MAC = "/Applications/Google Chrome.app"
CHROME_LINUX = ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable")
CHROME_PROGRAMME = {"Google Chrome", "Chromium", "chromium", "chromium-browser", "chrome",
                    "google-chrome", "google-chrome-stable"}


def chrome_schalter(url, profil, vollbild):
    """Schalter für ein eigenes App-Fenster ohne Adressleiste."""
    schalter = []
    if profil:
        # Eigenes Profil: keine Erweiterungen aus dem normalen Chrome, eigene Freigaben.
        schalter.append("--user-data-dir=" + profil)
    # Vorlesen ohne vorherigen Klick: Sonst lehnt Chrome speechSynthesis mit
    # „not-allowed“ ab, bis man einmal ins Fenster geklickt hat (geprüft mit Chrome 159).
    schalter += ["--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required"]
    if vollbild:
        schalter.append("--start-fullscreen")
    schalter.append("--app=" + url)
    return schalter


def fenster_befehl(url, plattform=None, gibt_es=os.path.isdir, finde=shutil.which, profil=None, vollbild=True):
    """Befehl, der das Fenster öffnet, oder None. Reine Funktion (Tests)."""
    plattform = plattform or sys.platform
    if plattform == "darwin":
        if gibt_es(CHROME_MAC):
            # Über open, nicht direkt: So ordnet macOS das Fenster Chrome zu
            # (etwa bei der Mikrofon-Freigabe) und nicht dem Terminal.
            return ["open", "-na", "Google Chrome", "--args"] + chrome_schalter(url, profil, vollbild)
        return ["open", url]
    for name in CHROME_LINUX:
        pfad = finde(name)
        if pfad:
            return [pfad] + chrome_schalter(url, profil, vollbild)
    pfad = finde("xdg-open")
    return [pfad, url] if pfad else None


def profil_ordner(plattform=None, umgebung=None):
    """Fester Ordner fürs Chrome-Profil des Fensters."""
    umgebung = os.environ if umgebung is None else umgebung
    if umgebung.get("JARVIS_PROFIL"):
        return umgebung["JARVIS_PROFIL"]
    heim = os.path.expanduser("~")
    if (plattform or sys.platform) == "darwin":
        return os.path.join(heim, "Library", "Application Support", "KI-OS", "Fenster")
    basis = umgebung.get("XDG_DATA_HOME") or os.path.join(heim, ".local", "share")
    return os.path.join(basis, "ki-os", "fenster")


def chrome_hauptprozesse(profil, ps_text):
    """PIDs der Chrome-Hauptprozesse mit genau diesem Profil (aus `ps -A -o pid= -o args=`)."""
    merkmal = re.compile(re.escape("--user-data-dir=" + profil) + r"(\s|$)")
    pids = []
    for zeile in ps_text.splitlines():
        teile = zeile.strip().split(None, 1)
        if len(teile) != 2 or not teile[0].isdigit():
            continue
        befehl = teile[1]
        programm = befehl.split(" --", 1)[0].rsplit("/", 1)[-1]  # Mac-Pfade enthalten Leerzeichen
        if programm in CHROME_PROGRAMME and merkmal.search(befehl) and "--type=" not in befehl:
            pids.append(int(teile[0]))
    return pids


def ps_liste():
    try:
        erg = subprocess.run(["ps", "-ww", "-A", "-o", "pid=", "-o", "args="], stdin=subprocess.DEVNULL,
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=5, check=False)
    except (OSError, subprocess.SubprocessError):
        return ""
    return erg.stdout.decode("utf-8", "replace")


class Kanal:
    def __init__(self, token, aus=None, fenster=True, profil=None, profil_temporaer=False, vollbild=True):
        self.token = token
        self.port = 0
        self.ende = threading.Event()
        self._aus = aus if aus is not None else sys.stdout.buffer
        self._fenster = fenster
        self._geoeffnet = False
        self._profil = profil
        self._profil_temporaer = profil_temporaer
        self._vollbild = vollbild
        self._chrome_gestartet = False
        self._aus_lock = threading.Lock()
        self._lock = threading.Lock()
        self._hoerer = []
        self._verlauf = deque(maxlen=VERLAUF)
        self._freigaben = {}

    # --- MCP über stdio -------------------------------------------------

    def senden(self, nachricht):
        zeile = json.dumps(nachricht, ensure_ascii=False, separators=(",", ":")) + "\n"
        with self._aus_lock:
            self._aus.write(zeile.encode("utf-8"))
            self._aus.flush()

    def melden(self, methode, params):
        self.senden({"jsonrpc": "2.0", "method": methode, "params": params})

    def antworten(self, mid, ergebnis_):
        self.senden({"jsonrpc": "2.0", "id": mid, "result": ergebnis_})

    def fehler(self, mid, code, text):
        self.senden({"jsonrpc": "2.0", "id": mid, "error": {"code": code, "message": text}})

    def lauf(self, eingabe):
        """Liest MCP-Nachrichten, bis Claude Code die Verbindung schließt."""
        while True:
            zeile = eingabe.readline()
            if not zeile:
                break
            zeile = zeile.strip()
            if not zeile:
                continue
            try:
                nachricht = json.loads(zeile.decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                log("unlesbare Zeile verworfen")
                continue
            try:
                self.verarbeiten(nachricht)
            except Exception as e:  # der Kanal darf nie abstürzen
                log("Fehler: %r" % (e,))
                if isinstance(nachricht, dict) and nachricht.get("method") and nachricht.get("id") is not None:
                    self.fehler(nachricht["id"], -32603, "interner Fehler")

    def verarbeiten(self, nachricht):
        if not isinstance(nachricht, dict):
            return
        methode = nachricht.get("method")
        mid = nachricht.get("id")
        params = nachricht.get("params")
        if not isinstance(params, dict):
            params = {}
        if not isinstance(methode, str):
            return  # Antwort auf eine Anfrage; dieser Kanal stellt keine
        if mid is None:
            if methode == "notifications/initialized":
                self._erstes_oeffnen()
            elif methode == "notifications/claude/channel/permission_request":
                self.freigabe_anfrage(params)
            return
        if methode == "initialize":
            gewuenscht = params.get("protocolVersion")
            version = gewuenscht if gewuenscht in PROTOKOLLE else PROTOKOLLE[0]
            self.antworten(mid, {
                "protocolVersion": version,
                "capabilities": {
                    "tools": {},
                    "experimental": {"claude/channel": {}, "claude/channel/permission": {}},
                },
                "serverInfo": {"name": NAME, "version": VERSION},
                "instructions": ANWEISUNG,
            })
        elif methode == "ping":
            self.antworten(mid, {})
        elif methode == "tools/list":
            self.antworten(mid, {"tools": WERKZEUGE})
        elif methode == "tools/call":
            self.antworten(mid, self.werkzeug(params.get("name"), params.get("arguments")))
        else:
            self.fehler(mid, -32601, "Methode nicht unterstützt: %s" % methode)

    def werkzeug(self, name, args):
        if not isinstance(args, dict):
            args = {}
        if name == "reply":
            text = args.get("text")
            if not isinstance(text, str) or not text.strip():
                return ergebnis("`text` fehlt.", fehler=True)
            details = args.get("details")
            ereignis = {
                "typ": "antwort",
                "id": uuid.uuid4().hex,
                "text": text.strip()[:MAX_TEXT],
                "details": details[:MAX_DETAILS] if isinstance(details, str) else "",
                "titel": text_von(args.get("titel"), 120).strip(),
                "weiter": args.get("weiter") is True,
                "zeit": jetzt(),
            }
            if self.verteilen(ereignis, merken=True):
                return ergebnis("Im Fenster angezeigt.")
            return ergebnis("Gespeichert: Das Fenster ist gerade nicht verbunden. "
                            "Die Antwort erscheint, sobald es wieder offen ist.")
        if name == "fenster_oeffnen":
            if self.fenster_oeffnen():
                return ergebnis("Fenster geöffnet.")
            return ergebnis("Das Fenster ließ sich nicht öffnen.", fehler=True)
        return ergebnis("Unbekanntes Werkzeug: %s" % name, fehler=True)

    # --- Freigaben ------------------------------------------------------

    def freigabe_anfrage(self, params):
        rid = params.get("request_id")
        if not isinstance(rid, str) or not rid:
            return
        ereignis = {
            "typ": "freigabe",
            "request_id": rid[:40],
            "werkzeug": text_von(params.get("tool_name"), 200),
            "beschreibung": text_von(params.get("description"), 4000),
            "vorschau": text_von(params.get("input_preview"), 20000),
            "zeit": jetzt(),
        }
        with self._lock:
            self._freigaben[ereignis["request_id"]] = ereignis
        self.verteilen(ereignis)

    def freigabe_entscheiden(self, rid, erlauben):
        with self._lock:
            offen = self._freigaben.pop(rid, None)
        if offen is None:
            return False
        self.melden("notifications/claude/channel/permission",
                    {"request_id": rid, "behavior": "allow" if erlauben else "deny"})
        self.verteilen({"typ": "freigabe_erledigt", "request_id": rid, "erlaubt": bool(erlauben)})
        return True

    # --- Fenster --------------------------------------------------------

    def nachricht(self, text, mid=None):
        mid = mid or uuid.uuid4().hex
        self.melden("notifications/claude/channel", {"content": text, "meta": {"message_id": mid}})
        self.verteilen({"typ": "nachricht", "id": mid, "text": text, "zeit": jetzt()}, merken=True)
        return mid

    def verteilen(self, ereignis, merken=False):
        """Schickt ein Ereignis an alle offenen Fenster; gibt ihre Zahl zurück."""
        with self._lock:
            if merken:
                self._verlauf.append(ereignis)
            hoerer = list(self._hoerer)
        zahl = 0
        for q in hoerer:
            try:
                q.put_nowait(ereignis)
                zahl += 1
            except queue.Full:
                pass
        return zahl

    def hoerer_anmelden(self):
        q = queue.Queue(maxsize=500)
        with self._lock:
            self._hoerer.append(q)
            stand = {"typ": "stand", "verlauf": list(self._verlauf),
                     "freigaben": list(self._freigaben.values())}
        return q, stand

    def hoerer_abmelden(self, q):
        with self._lock:
            if q in self._hoerer:
                self._hoerer.remove(q)

    def adresse(self):
        return "http://127.0.0.1:%d/#%s" % (self.port, self.token)

    def _erstes_oeffnen(self):
        if not self._geoeffnet:
            self._geoeffnet = True
            self.fenster_oeffnen()

    def fenster_oeffnen(self):
        if not self._fenster:
            return False
        if self._profil is None and self._profil_temporaer:
            # Zufälliger Port: wechselnde Herkunft, also ein Profil nur für diese Sitzung.
            self._profil = tempfile.mkdtemp(prefix="jarvis-fenster-")
        befehl = fenster_befehl(self.adresse(), profil=self._profil, vollbild=self._vollbild)
        if not befehl:
            log("kein Programm zum Öffnen gefunden; Fenster: http://127.0.0.1:%d/" % self.port)
            return False
        mit_profil = any(s.startswith("--user-data-dir=") for s in befehl)
        if mit_profil:
            try:
                os.makedirs(self._profil, mode=0o700, exist_ok=True)
            except OSError as e:
                log("Profilordner ließ sich nicht anlegen: %s" % e)
        try:
            # Nie unser stdout weitergeben: Es gehört dem MCP-Protokoll.
            subprocess.Popen(befehl, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, start_new_session=True)
        except OSError as e:
            log("Fenster ließ sich nicht öffnen: %s" % e)
            return False
        self._chrome_gestartet = self._chrome_gestartet or mit_profil
        return True

    def fenster_schliessen(self):
        """Beendet das Chrome-Fenster dieser Sitzung. Ohne Fenster bliebe Chrome sonst offen."""
        if not self._chrome_gestartet:
            return
        for pid in chrome_hauptprozesse(self._profil, ps_liste()):
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass
        if self._profil_temporaer:
            for _ in range(30):
                if not chrome_hauptprozesse(self._profil, ps_liste()):
                    break
                time.sleep(0.1)
            shutil.rmtree(self._profil, ignore_errors=True)


class Anfrage(BaseHTTPRequestHandler):
    server_version = "jarvis"
    sys_version = ""

    def log_message(self, format, *args):  # keine Zugriffsprotokolle
        pass

    @property
    def kanal(self):
        return self.server.kanal

    def _host_ok(self):
        port = self.kanal.port
        return self.headers.get("Host", "") in ("127.0.0.1:%d" % port, "localhost:%d" % port)

    def _herkunft_ok(self, pflicht):
        herkunft = self.headers.get("Origin")
        if herkunft is None:
            return not pflicht
        port = self.kanal.port
        return herkunft in ("http://127.0.0.1:%d" % port, "http://localhost:%d" % port)

    def _token_ok(self):
        mitgebracht = self.headers.get("X-Jarvis-Token", "")
        return secrets.compare_digest(mitgebracht.encode("utf-8", "replace"),
                                      self.kanal.token.encode("utf-8"))

    def _koepfe(self):
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")

    def _antwort(self, status, koerper=b"", typ="text/plain; charset=utf-8"):
        self.send_response(status)
        if status != 204:
            self.send_header("Content-Type", typ)
            self.send_header("Content-Length", str(len(koerper)))
        self._koepfe()
        self.end_headers()
        if koerper and status != 204:
            self.wfile.write(koerper)

    def do_GET(self):
        if not self._host_ok():
            return self._antwort(403, b"verboten")
        pfad = self.path.split("?", 1)[0]
        if pfad == "/ereignisse":
            return self._ereignisse()
        eintrag = DATEIEN.get(pfad)
        if eintrag is None:
            return self._antwort(404, b"nicht gefunden")
        name, typ = eintrag
        try:
            with open(os.path.join(FENSTER_DIR, name), "rb") as f:
                inhalt = f.read()
        except OSError:
            return self._antwort(500, b"Datei fehlt")
        return self._antwort(200, inhalt, typ)

    def do_POST(self):
        if not (self._host_ok() and self._herkunft_ok(pflicht=True) and self._token_ok()):
            return self._antwort(403, b"verboten")
        if self.headers.get("Content-Type", "").split(";")[0].strip().lower() != "application/json":
            return self._antwort(415, b"nur JSON")
        try:
            laenge = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self._antwort(411, b"Laenge fehlt")
        if laenge < 0 or laenge > MAX_KOERPER:
            return self._antwort(413, b"zu gross")
        try:
            daten = json.loads(self.rfile.read(laenge).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return self._antwort(400, b"kein gueltiges JSON")
        if not isinstance(daten, dict):
            return self._antwort(400, b"kein gueltiges JSON")
        pfad = self.path.split("?", 1)[0]
        if pfad == "/nachricht":
            text = daten.get("text")
            if not isinstance(text, str) or not text.strip():
                return self._antwort(400, b"leer")
            if len(text) > MAX_TEXT:
                return self._antwort(413, b"zu lang")
            mid = daten.get("id")
            if not (isinstance(mid, str) and ID_MUSTER.match(mid)):
                mid = None
            mid = self.kanal.nachricht(text.strip(), mid)
            return self._antwort(200, json.dumps({"id": mid}).encode("utf-8"), "application/json")
        if pfad == "/freigabe":
            rid = daten.get("request_id")
            erlauben = daten.get("erlauben")
            if not isinstance(rid, str) or not isinstance(erlauben, bool):
                return self._antwort(400, b"falsche Angaben")
            if not self.kanal.freigabe_entscheiden(rid, erlauben):
                return self._antwort(404, b"keine offene Freigabe")
            return self._antwort(204)
        return self._antwort(404, b"nicht gefunden")

    def _ereignisse(self):
        """Ereignisstrom fürs Fenster: eine JSON-Zeile je Ereignis."""
        if not (self._herkunft_ok(pflicht=False) and self._token_ok()):
            return self._antwort(403, b"verboten")
        q, stand = self.kanal.hoerer_anmelden()
        try:
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
            self._koepfe()
            self.end_headers()
            self._zeile(stand)
            while not self.kanal.ende.is_set():
                try:
                    ereignis = q.get(timeout=15)
                except queue.Empty:
                    ereignis = {"typ": "ping"}
                self._zeile(ereignis)
        except OSError:
            pass  # Fenster geschlossen
        finally:
            self.kanal.hoerer_abmelden(q)

    def _zeile(self, ereignis):
        self.wfile.write((json.dumps(ereignis, ensure_ascii=False) + "\n").encode("utf-8"))
        self.wfile.flush()


class Server(ThreadingHTTPServer):
    daemon_threads = True


def binde_server(ports):
    """HTTP-Server auf dem ersten freien Port der Liste (0 = zufällig), nur 127.0.0.1."""
    letzter = OSError("kein Port angegeben")
    for port in ports:
        try:
            return Server(("127.0.0.1", port), Anfrage)
        except OSError as e:
            letzter = e
    raise letzter


def _beenden(signum, rahmen):
    raise SystemExit(0)


def main():
    token = os.environ.get("JARVIS_TOKEN") or secrets.token_hex(16)
    if not re.fullmatch(r"[0-9a-f]{32,128}", token):
        log("JARVIS_TOKEN braucht 32 bis 128 Hex-Zeichen")
        return 2
    port_text = os.environ.get("JARVIS_PORT", "")
    if port_text:
        try:
            port = int(port_text)
        except ValueError:
            port = -1
        if not 0 <= port <= 65535:
            log("JARVIS_PORT ist keine gültige Portnummer")
            return 2
        ports = [port]
    else:
        ports = [STANDARD_PORT, 0]
    try:
        server = binde_server(ports)
    except OSError as e:
        log("kein Port frei: %s" % e)
        return 1
    port = server.server_address[1]
    fest = port != 0 and (port == STANDARD_PORT or port_text not in ("", "0"))
    if os.environ.get("JARVIS_PROFIL") or fest:
        profil, temporaer = profil_ordner(), False
    else:
        profil, temporaer = None, True
    kanal = Kanal(token, fenster=os.environ.get("JARVIS_FENSTER", "1") != "0", profil=profil,
                  profil_temporaer=temporaer, vollbild=os.environ.get("JARVIS_VOLLBILD", "1") != "0")
    server.kanal = kanal
    kanal.port = port
    # Beenden über Signal soll aufräumen (Fenster zu). Strg+C im Terminal gilt
    # Claude Code, nicht dem Kanal: Er endet, wenn Claude Code stdin schließt.
    signal.signal(signal.SIGTERM, _beenden)
    if hasattr(signal, "SIGHUP"):
        signal.signal(signal.SIGHUP, _beenden)
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    threading.Thread(target=server.serve_forever, name="http", daemon=True).start()
    log("Fenster unter http://127.0.0.1:%d/" % port)
    try:
        kanal.lauf(sys.stdin.buffer)
    finally:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        kanal.ende.set()
        kanal.fenster_schliessen()
        server.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
