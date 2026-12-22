# SPDX-License-Identifier: GPL-3.0-only
"""Tests für den Jarvis-Kanal: MCP-Protokoll, Fenster-Schnittstelle, Sicherheit.

Der Kanal läuft dabei als eigener Prozess, so wie Claude Code ihn startet.
Ausführen: python3 -m unittest discover -s tests -v
"""

import http.client
import importlib.util
import json
import os
import queue
import re
import subprocess
import sys
import threading
import unittest

HIER = os.path.dirname(os.path.abspath(__file__))
KANAL = os.path.join(os.path.dirname(HIER), "kanal", "jarvis_kanal.py")
TOKEN = "0123456789abcdef0123456789abcdef"


def lade_modul():
    spec = importlib.util.spec_from_file_location("jarvis_kanal", KANAL)
    modul = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modul)
    return modul


class KanalProzess:
    def __init__(self):
        env = dict(os.environ, JARVIS_TOKEN=TOKEN, JARVIS_FENSTER="0", JARVIS_PORT="0")
        self.p = subprocess.Popen([sys.executable, "-I", KANAL], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
        self.aus = queue.Queue()
        self.err = queue.Queue()
        threading.Thread(target=self._lies, args=(self.p.stdout, self.aus), daemon=True).start()
        threading.Thread(target=self._lies, args=(self.p.stderr, self.err), daemon=True).start()
        zeile = self.err.get(timeout=5).decode("utf-8")
        self.port = int(re.search(r"127\.0\.0\.1:(\d+)", zeile).group(1))
        self.herkunft = "http://127.0.0.1:%d" % self.port

    @staticmethod
    def _lies(strom, ziel):
        for zeile in iter(strom.readline, b""):
            ziel.put(zeile)

    def schicke(self, nachricht):
        self.p.stdin.write((json.dumps(nachricht) + "\n").encode("utf-8"))
        self.p.stdin.flush()

    def naechste(self, timeout=5):
        return json.loads(self.aus.get(timeout=timeout).decode("utf-8"))

    def anfrage(self, mid, methode, params=None):
        self.schicke({"jsonrpc": "2.0", "id": mid, "method": methode, "params": params or {}})
        antwort = self.naechste()
        assert antwort.get("id") == mid, antwort
        return antwort

    def http(self, methode, pfad, koerper=None, koepfe=None, host=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.putrequest(methode, pfad, skip_host=host is not None, skip_accept_encoding=True)
        if host is not None:
            conn.putheader("Host", host)
        daten = koerper.encode("utf-8") if isinstance(koerper, str) else koerper
        for name, wert in (koepfe or {}).items():
            conn.putheader(name, wert)
        if daten is not None:
            conn.putheader("Content-Length", str(len(daten)))
        conn.endheaders(daten)
        antwort = conn.getresponse()
        inhalt = antwort.read()
        conn.close()
        return antwort, inhalt

    def post(self, pfad, daten, token=TOKEN, herkunft=True):
        koepfe = {"Content-Type": "application/json"}
        if token is not None:
            koepfe["X-Jarvis-Token"] = token
        if herkunft is True:
            koepfe["Origin"] = self.herkunft
        elif herkunft:
            koepfe["Origin"] = herkunft
        return self.http("POST", pfad, json.dumps(daten), koepfe)

    def strom(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.request("GET", "/ereignisse", headers={"X-Jarvis-Token": TOKEN})
        antwort = conn.getresponse()
        return conn, antwort

    def beenden(self):
        self.p.stdin.close()
        self.p.wait(timeout=5)
        self.p.stdout.close()
        self.p.stderr.close()


def lies_ereignis(antwort, typ):
    while True:
        ereignis = json.loads(antwort.readline().decode("utf-8"))
        if ereignis.get("typ") == typ:
            return ereignis


class MitKanal(unittest.TestCase):
    def setUp(self):
        self.k = KanalProzess()
        self.k.anfrage(1, "initialize", {"protocolVersion": "2025-11-25", "capabilities": {},
                                         "clientInfo": {"name": "test", "version": "0"}})
        self.k.schicke({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def tearDown(self):
        self.k.beenden()


class Protokoll(unittest.TestCase):
    def test_handshake_meldet_kanal_freigaben_und_werkzeuge(self):
        k = KanalProzess()
        try:
            antwort = k.anfrage(1, "initialize", {"protocolVersion": "2025-11-25", "capabilities": {},
                                                  "clientInfo": {"name": "test", "version": "0"}})
            ergebnis = antwort["result"]
            self.assertEqual(ergebnis["protocolVersion"], "2025-11-25")
            self.assertEqual(ergebnis["capabilities"]["experimental"],
                             {"claude/channel": {}, "claude/channel/permission": {}})
            self.assertEqual(ergebnis["capabilities"]["tools"], {})
            self.assertIn("reply", ergebnis["instructions"])
            k.schicke({"jsonrpc": "2.0", "method": "notifications/initialized"})
            werkzeuge = k.anfrage(2, "tools/list")["result"]["tools"]
            self.assertEqual({w["name"] for w in werkzeuge}, {"reply", "fenster_oeffnen"})
        finally:
            k.beenden()

    def test_revision_2026_07_28_wird_nicht_ausgehandelt(self):
        k = KanalProzess()
        try:
            antwort = k.anfrage(1, "initialize", {"protocolVersion": "2026-07-28", "capabilities": {},
                                                  "clientInfo": {"name": "test", "version": "0"}})
            self.assertEqual(antwort["result"]["protocolVersion"], "2025-11-25")
        finally:
            k.beenden()

    def test_unbekannte_methode_bricht_nichts_ab(self):
        k = KanalProzess()
        try:
            antwort = k.anfrage(5, "irgendwas/neues")
            self.assertEqual(antwort["error"]["code"], -32601)
            self.assertEqual(k.anfrage(6, "ping")["result"], {})
        finally:
            k.beenden()


class Fenster(MitKanal):
    def test_seite_nur_mit_eigenem_host(self):
        antwort, inhalt = self.k.http("GET", "/")
        self.assertEqual(antwort.status, 200)
        self.assertIn(b"<canvas", inhalt)
        self.assertIn("script-src 'self'", antwort.getheader("Content-Security-Policy"))
        self.assertEqual(antwort.getheader("X-Content-Type-Options"), "nosniff")
        antwort, _ = self.k.http("GET", "/", host="localhost:%d" % self.k.port)
        self.assertEqual(antwort.status, 200)
        antwort, _ = self.k.http("GET", "/", host="boese.example")  # DNS-Rebinding
        self.assertEqual(antwort.status, 403)
        antwort, _ = self.k.http("GET", "/../kanal/jarvis_kanal.py")
        self.assertEqual(antwort.status, 404)

    def test_nachricht_braucht_token_und_eigene_herkunft(self):
        text = {"text": "Hallo Jarvis"}
        self.assertEqual(self.k.post("/nachricht", text, token=None)[0].status, 403)
        self.assertEqual(self.k.post("/nachricht", text, token="f" * 32)[0].status, 403)
        self.assertEqual(self.k.post("/nachricht", text, herkunft="http://boese.example")[0].status, 403)
        self.assertEqual(self.k.post("/nachricht", text, herkunft=False)[0].status, 403)
        self.assertTrue(self.k.aus.empty(), "abgelehnte Nachrichten dürfen Claude nicht erreichen")
        antwort, inhalt = self.k.post("/nachricht", {"text": "Hallo Jarvis", "id": "abc12345-0000"})
        self.assertEqual(antwort.status, 200)
        self.assertEqual(json.loads(inhalt)["id"], "abc12345-0000")
        meldung = self.k.naechste()
        self.assertEqual(meldung["method"], "notifications/claude/channel")
        self.assertEqual(meldung["params"], {"content": "Hallo Jarvis", "meta": {"message_id": "abc12345-0000"}})

    def test_kaputte_und_zu_grosse_nachrichten(self):
        self.assertEqual(self.k.post("/nachricht", {"text": "   "})[0].status, 400)
        self.assertEqual(self.k.post("/nachricht", {"text": "x" * 9000})[0].status, 413)
        koepfe = {"Content-Type": "application/json", "X-Jarvis-Token": TOKEN, "Origin": self.k.herkunft}
        self.assertEqual(self.k.http("POST", "/nachricht", "{kaputt", koepfe)[0].status, 400)
        self.assertEqual(self.k.http("POST", "/nachricht", "x" * 70000, koepfe)[0].status, 413)
        koepfe["Content-Type"] = "text/plain"
        self.assertEqual(self.k.http("POST", "/nachricht", '{"text": "hi"}', koepfe)[0].status, 415)
        self.assertTrue(self.k.aus.empty())

    def test_ereignisse_nur_mit_token(self):
        antwort, _ = self.k.http("GET", "/ereignisse")
        self.assertEqual(antwort.status, 403)

    def test_antwort_kommt_im_fenster_an(self):
        ohne = self.k.anfrage(10, "tools/call", {"name": "reply", "arguments": {"text": "Vorher"}})
        self.assertIn("nicht verbunden", ohne["result"]["content"][0]["text"])
        conn, strom = self.k.strom()
        try:
            self.assertEqual(strom.status, 200)
            stand = lies_ereignis(strom, "stand")
            self.assertEqual([e["text"] for e in stand["verlauf"]], ["Vorher"])
            ergebnis = self.k.anfrage(11, "tools/call", {"name": "reply", "arguments": {
                "text": "Erledigt.", "details": "# Liste\n- eins", "titel": "Liste", "weiter": True}})["result"]
            self.assertEqual(ergebnis["content"][0]["text"], "Im Fenster angezeigt.")
            ereignis = lies_ereignis(strom, "antwort")
            self.assertEqual((ereignis["text"], ereignis["details"], ereignis["titel"], ereignis["weiter"]),
                             ("Erledigt.", "# Liste\n- eins", "Liste", True))
        finally:
            conn.close()

    def test_antwort_ohne_text_ist_fehler(self):
        ergebnis = self.k.anfrage(12, "tools/call", {"name": "reply", "arguments": {}})["result"]
        self.assertTrue(ergebnis.get("isError"))

    def test_freigabe_hin_und_zurueck(self):
        conn, strom = self.k.strom()
        try:
            lies_ereignis(strom, "stand")
            self.k.schicke({"jsonrpc": "2.0", "method": "notifications/claude/channel/permission_request",
                            "params": {"request_id": "abcde", "tool_name": "Bash",
                                       "description": "Listet Dateien", "input_preview": '{"command": "ls"}'}})
            ereignis = lies_ereignis(strom, "freigabe")
            self.assertEqual((ereignis["request_id"], ereignis["werkzeug"], ereignis["vorschau"]),
                             ("abcde", "Bash", '{"command": "ls"}'))
            self.assertEqual(self.k.post("/freigabe", {"request_id": "abcde", "erlauben": "ja"})[0].status, 400)
            self.assertEqual(self.k.post("/freigabe", {"request_id": "abcde", "erlauben": True},
                                         token=None)[0].status, 403)
            self.assertEqual(self.k.post("/freigabe", {"request_id": "abcde", "erlauben": True})[0].status, 204)
            meldung = self.k.naechste()
            self.assertEqual(meldung["method"], "notifications/claude/channel/permission")
            self.assertEqual(meldung["params"], {"request_id": "abcde", "behavior": "allow"})
            self.assertEqual(lies_ereignis(strom, "freigabe_erledigt")["request_id"], "abcde")
            self.assertEqual(self.k.post("/freigabe", {"request_id": "abcde", "erlauben": False})[0].status, 404)
        finally:
            conn.close()

    def test_ablehnen_schickt_deny(self):
        self.k.schicke({"jsonrpc": "2.0", "method": "notifications/claude/channel/permission_request",
                        "params": {"request_id": "qwert", "tool_name": "Write",
                                   "description": "Schreibt eine Datei", "input_preview": "{}"}})
        self.k.anfrage(20, "ping")  # sicherstellen, dass die Anfrage verarbeitet ist
        self.assertEqual(self.k.post("/freigabe", {"request_id": "qwert", "erlauben": False})[0].status, 204)
        self.assertEqual(self.k.naechste()["params"], {"request_id": "qwert", "behavior": "deny"})


class FensterBefehl(unittest.TestCase):
    def setUp(self):
        self.m = lade_modul()

    def test_mac_mit_chrome_eigenes_profil_und_vollbild(self):
        befehl = self.m.fenster_befehl("http://127.0.0.1:1/#t", plattform="darwin", gibt_es=lambda p: True,
                                       profil="/p/Fenster")
        self.assertEqual(befehl, ["open", "-na", "Google Chrome", "--args", "--user-data-dir=/p/Fenster",
                                  "--no-first-run", "--no-default-browser-check",
                                  "--autoplay-policy=no-user-gesture-required", "--start-fullscreen",
                                  "--app=http://127.0.0.1:1/#t"])
        ohne = self.m.fenster_befehl("http://x/", plattform="darwin", gibt_es=lambda p: True, vollbild=False)
        self.assertNotIn("--start-fullscreen", ohne)
        self.assertFalse(any(s.startswith("--user-data-dir=") for s in ohne))

    def test_mac_ohne_chrome_im_standard_browser(self):
        befehl = self.m.fenster_befehl("http://x/", plattform="darwin", gibt_es=lambda p: False, profil="/p")
        self.assertEqual(befehl, ["open", "http://x/"])

    def test_linux(self):
        chromium = self.m.fenster_befehl("http://x/", plattform="linux", profil="/p",
                                         finde=lambda n: "/usr/bin/chromium" if n == "chromium" else None)
        self.assertEqual(chromium[0], "/usr/bin/chromium")
        self.assertEqual(chromium[-1], "--app=http://x/")
        self.assertIn("--user-data-dir=/p", chromium)
        xdg = self.m.fenster_befehl("http://x/", plattform="linux",
                                    finde=lambda n: "/usr/bin/xdg-open" if n == "xdg-open" else None)
        self.assertEqual(xdg, ["/usr/bin/xdg-open", "http://x/"])
        self.assertIsNone(self.m.fenster_befehl("http://x/", plattform="linux", finde=lambda n: None))

    def test_profil_ordner(self):
        mac = self.m.profil_ordner("darwin", {})
        self.assertTrue(mac.endswith(os.path.join("Library", "Application Support", "KI-OS", "Fenster")), mac)
        self.assertEqual(self.m.profil_ordner("linux", {"XDG_DATA_HOME": "/x"}), os.path.join("/x", "ki-os", "fenster"))
        self.assertEqual(self.m.profil_ordner("linux", {"JARVIS_PROFIL": "/eigen"}), "/eigen")

    def test_findet_nur_eigene_chrome_hauptprozesse(self):
        profil = "/Users/a/Library/Application Support/KI-OS/Fenster"
        ps = "\n".join([
            "  101 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=%s "
            "--no-first-run --app=http://127.0.0.1:5278/#t" % profil,
            "  102 /Applications/Google Chrome.app/Contents/Frameworks/Helper --type=renderer --user-data-dir=%s" % profil,
            "  103 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=%s-2 --app=x" % profil,
            "  104 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "  105 /bin/zsh -c echo --user-data-dir=%s" % profil,
            "  106 open -na Google Chrome --args --user-data-dir=%s --app=x" % profil,
            "  107 /usr/lib/chromium/chromium --user-data-dir=%s --app=x" % profil,
        ])
        self.assertEqual(self.m.chrome_hauptprozesse(profil, ps), [101, 107])
        self.assertEqual(self.m.chrome_hauptprozesse("/anderes", ps), [])


class Start(unittest.TestCase):
    def test_belegter_port_weicht_aus(self):
        m = lade_modul()
        belegt = m.binde_server([0])
        try:
            port = belegt.server_address[1]
            server = m.binde_server([port, 0])
            try:
                self.assertNotEqual(server.server_address[1], port)
                self.assertEqual(server.server_address[0], "127.0.0.1")
            finally:
                server.server_close()
        finally:
            belegt.server_close()

    def test_sigterm_beendet_sauber(self):
        k = KanalProzess()
        try:
            k.p.terminate()
            self.assertEqual(k.p.wait(timeout=5), 0)
        finally:
            k.p.stdin.close()
            k.p.stdout.close()
            k.p.stderr.close()


if __name__ == "__main__":
    unittest.main()
