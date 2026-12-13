#!/usr/bin/env python3
"""Offline deterministic desktop E2E smoke test against local sample fixtures."""

import base64
import json
import os
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SAMPLES = REPO / "samples"
VERIFY = REPO / ".agents/skills/verify-taoba/taoba-verify"
PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
)


def load_sample(name):
    return json.loads((SAMPLES / name).read_text())


def build_fixtures():
    all_stops = load_sample("allStops_first30.json")
    all_stops["items"].append(
        {
            "name": "復興中正路口(桃園火車站)",
            "lon": 121.313636,
            "lat": 24.990577,
            "stop_id": "13209",
        }
    )
    route_groups = load_sample("routeGroup.json")[:1]
    rbc = load_sample("rbc.json")
    return {
        "all_stops": all_stops,
        "route_groups": route_groups,
        "rbc": rbc,
        "nearby": load_sample("nearby_taoyuanStation_300m.json"),
        "stop_arrivals": load_sample("stopArrivals_spot_13209.json"),
        "route_live": load_sample("routeLive_route1_running.json"),
        "route_shape": load_sample("routeDetails_route1.json"),
        "sch_change": load_sample("schChange.json"),
        "tt_change": load_sample("ttChange.json"),
        "timetable": load_sample("routeWeekTimeTable_route1_week.json"),
    }


def start_mock_server():
    fixtures = build_fixtures()
    state = {"nearby_mode": "ok"}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def send_json(self, status, payload):
            raw = json.dumps(payload).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def read_json_body(self):
            length = int(self.headers.get("Content-Length", "0"))
            return json.loads(self.rfile.read(length)) if length else {}

        def do_GET(self):
            if self.path == "/ibusWeb/":
                self.send_response(200)
                self.send_header("Set-Cookie", "csrftoken=smoke-token; Path=/")
                self.send_header("Content-Length", "2")
                self.end_headers()
                self.wfile.write(b"ok")
            elif self.path == "/ibusWeb/ibus_gis/getAllStops/":
                self.send_json(200, fixtures["all_stops"])
            elif self.path == "/ibusWeb/ibus_gis/getRouteGroup/":
                self.send_json(200, fixtures["route_groups"])
            elif self.path.startswith("/wmts/"):
                self.send_response(200)
                self.send_header("Content-Type", "image/png")
                self.send_header("Content-Length", str(len(PNG_1X1)))
                self.end_headers()
                self.wfile.write(PNG_1X1)
            else:
                self.send_json(404, {"error": f"unexpected GET {self.path}"})

        def do_POST(self):
            body = self.read_json_body()
            if self.path == "/ibusWeb/api/nearby/":
                if state["nearby_mode"] == "format_changed":
                    self.send_json(200, {"broken": True})
                else:
                    self.send_json(200, fixtures["nearby"])
            elif self.path == "/ibusWeb/api/stopArrivals/":
                self.send_json(200, fixtures["stop_arrivals"])
            elif self.path == "/ibusWeb/api/routeLive/":
                key = "route_shape" if body.get("withShape") else "route_live"
                self.send_json(200, fixtures[key])
            elif self.path == "/ibusWeb/ibus_gis/getRoutesByClass/":
                self.send_json(200, fixtures["rbc"])
            elif self.path == "/ibusWeb/ibus_gis/getSchChange/":
                self.send_json(200, fixtures["sch_change"])
            elif self.path == "/ibusWeb/api/ttChange/":
                self.send_json(200, fixtures["tt_change"])
            elif self.path == "/ibusWeb/ibus_gis/getRouteWeekTimeTable/":
                self.send_json(200, fixtures["timetable"])
            elif self.path == "/ibusWeb/api/favTimes/":
                items = [
                    {"ok": True, "time": ["5分", "5 min"]}
                    for _ in body.get("items", [])
                ]
                self.send_json(200, {"items": items})
            else:
                self.send_json(404, {"error": f"unexpected POST {self.path}"})

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, state


def run_verify(env, *args):
    result = subprocess.run(
        [str(VERIFY), *args],
        cwd=REPO,
        env=env,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout).strip()
        raise RuntimeError(f"taoba-verify {' '.join(args)} failed: {detail}")
    return result.stdout.strip()


def run_happy_path(env, run_dir):
    expected_version = json.loads((REPO / "package.json").read_text())["version"]

    run_verify(env, "launch", run_dir, "dark")
    run_verify(env, "doctor", run_dir)

    run_verify(env, "click", run_dir, '//button[@aria-label="設定"]')
    version_xpath = '//div[contains(@class,"tb-kv")][span[1][.="版本"]]/span[2]'
    run_verify(env, "wait", run_dir, f'{version_xpath}[normalize-space(.)!="…"]')
    got_version = run_verify(env, "text", run_dir, version_xpath)
    if got_version != expected_version:
        raise RuntimeError(f"version mismatch: got {got_version!r}, expected {expected_version!r}")
    run_verify(env, "click", run_dir, '//button[@aria-label="返回"]')

    run_verify(env, "wait", run_dir, '//a[contains(@href,"#")][contains(.,"大林延平路口")]')
    run_verify(env, "wait", run_dir, '//span[contains(.,"秒前更新")]')

    run_verify(env, "click", run_dir, '(//a[contains(@href,"#")])[1]')
    run_verify(env, "wait", run_dir, '//h1[contains(.,"復興中正路口")]')
    run_verify(env, "wait", run_dir, '//button[@aria-expanded]')

    run_verify(env, "click", run_dir, '(//button[contains(@aria-label,"加入最愛")])[1]')
    run_verify(env, "wait", run_dir, '//button[@aria-pressed="true" and starts-with(@aria-label,"從最愛移除")]')
    run_verify(env, "click", run_dir, '//button[@role="tab" and normalize-space(.)="最愛"]')
    run_verify(env, "wait", run_dir, '//button[@role="tab" and normalize-space(.)="最愛" and @aria-selected="true"]')
    run_verify(env, "wait", run_dir, '//button[@aria-expanded="false"]')

    search_box = '//input[@aria-label="搜尋路線或站名"]'
    run_verify(env, "type", run_dir, search_box, "101")
    run_verify(env, "wait", run_dir, '//ul[@aria-label="搜尋結果"]//button')
    run_verify(env, "click", run_dir, '(//ul[@aria-label="搜尋結果"]//button)[1]')
    run_verify(env, "wait", run_dir, '//h1[starts-with(.,"往 ")]')
    run_verify(env, "wait", run_dir, '//span[contains(.,"秒前更新")]')
    run_verify(env, "click", run_dir, '//button[@aria-label="返回" or @aria-label="回到搜尋結果"]')
    run_verify(env, "wait", run_dir, '//ul[@aria-label="搜尋結果"]')
    run_verify(env, "click", run_dir, '//button[normalize-space(.)="取消"]')

    run_verify(env, "size", run_dir, "390x844")
    run_verify(env, "doctor", run_dir)


def run_failure_and_recovery(env, run_dir, state):
    state["nearby_mode"] = "format_changed"
    run_verify(env, "launch", run_dir, "dark")
    run_verify(env, "wait", run_dir, '//*[contains(.,"公車網站改版了")]')
    run_verify(env, "wait", run_dir, '//button[contains(.,"立即更新")]')

    state["nearby_mode"] = "ok"
    run_verify(env, "click", run_dir, '//button[contains(.,"立即更新")]')
    run_verify(env, "wait", run_dir, '//a[contains(@href,"#")][contains(.,"大林延平路口")]')
    run_verify(env, "wait", run_dir, '//span[contains(.,"秒前更新")]')


def with_run(env, fn):
    with tempfile.TemporaryDirectory(prefix="taoba-e2e-smoke-") as run_dir:
        try:
            fn(run_dir)
        finally:
            if (Path(run_dir) / "state.json").exists():
                subprocess.run([str(VERIFY), "stop", run_dir], cwd=REPO, env=env)


def main():
    server, state = start_mock_server()
    port = server.server_address[1]
    env = dict(os.environ)
    env["TAOBA_EBUS_HOME"] = f"http://127.0.0.1:{port}/ibusWeb/"
    env["TAOBA_NLSC_WMTS"] = f"http://127.0.0.1:{port}/wmts/"
    try:
        with_run(env, lambda run_dir: run_happy_path(env, run_dir))
        with_run(env, lambda run_dir: run_failure_and_recovery(env, run_dir, state))
    finally:
        server.shutdown()
    print("e2e-smoke: all offline checks passed")


if __name__ == "__main__":
    try:
        main()
    except Exception as err:
        print(f"e2e-smoke: {err}", file=sys.stderr)
        sys.exit(1)
