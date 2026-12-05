"""Exercise a real service worker upgrade with two same-origin app windows."""
import os
import shutil
import subprocess
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright

repo = Path(__file__).resolve().parents[1]


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


with TemporaryDirectory() as temp, sync_playwright() as playwright:
    root = Path(temp)
    public = root / "public"
    shutil.copytree(repo / "public", public)
    (root / "scripts").mkdir()
    build = root / "scripts/build.mjs"
    shutil.copy(repo / "scripts/build.mjs", build)
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=public))
    Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/"
    browser = playwright.chromium.launch(executable_path=os.getenv("CHROME_EXECUTABLE"),
        args=["--no-sandbox", "--disable-dev-shm-usage"])
    context = browser.new_context()
    # No external data feeds are needed for a shell update.
    context.route("https://**/*", lambda route: route.abort())
    context.add_init_script("sessionStorage.loads = Number(sessionStorage.loads || 0) + 1")
    page = context.new_page()
    page.goto(url)
    page.locator("#app").wait_for(state="visible")
    page.wait_for_function("!!navigator.serviceWorker.controller")
    assert page.evaluate("sessionStorage.loads") == "1"
    idle = context.new_page()
    idle.goto(url)
    idle.locator("#app").wait_for(state="visible")
    page.get_by_role("button", name="Manual entry").click()
    page.locator("#ask").fill("116000")
    page.get_by_text("Factory options & MSRP", exact=True).click()
    page.locator("#custom-option").fill("Unsubmitted option")
    first_title = page.title()
    index = public / "index.html"
    index.write_text(index.read_text().replace("<title>", "<title>Release two · "))
    subprocess.run(["node", str(build)], check=True)
    css = public / "style.css"
    original_css = css.read_bytes()
    css.write_bytes(original_css + b"/* stale CDN response */")
    state = page.evaluate("""async () => {
      const reg = await navigator.serviceWorker.ready;
      return new Promise((resolve, reject) => {
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          worker.onstatechange = () => {
            if (['redundant','activated'].includes(worker.state)) resolve(worker.state);
          };
        }, {once:true});
        reg.update().catch(reject);
      });
    }""")
    assert state == "redundant" and page.title() == first_title
    # An incomplete release must leave the previous bundle usable offline.
    context.set_offline(True)
    idle.reload()
    idle.locator("#app").wait_for(state="visible")
    assert idle.title() == first_title
    idle.get_by_role("button", name="Manual entry").click()
    idle.locator("#ask").fill("120000")
    idle.locator("#ask").blur()
    css.write_bytes(original_css)
    context.set_offline(False)
    idle.evaluate("window.dispatchEvent(new Event('online'))")
    idle.wait_for_function("document.title.startsWith('Release two')", timeout=30000)
    assert page.title() == first_title and page.locator("#custom-option").input_value() == "Unsubmitted option"
    page.locator("#custom-option").blur()
    page.wait_for_function("document.title.startsWith('Release two')", timeout=30000)
    page.locator("#app").wait_for(state="visible")
    assert page.locator("#custom-option").is_visible()
    assert page.locator("#custom-option").input_value() == "Unsubmitted option"
    assert page.locator("#ask").input_value() == "116000" and page.locator("#ask").is_visible()
    assert page.evaluate("sessionStorage.loads") == "2"
    assert idle.locator("#ask").input_value() == "120000"
    assert page.evaluate("JSON.parse(localStorage.getItem('apex-ledger-v1')).ask") == 120000
    context.set_offline(True)
    idle.reload()
    idle.locator("#app").wait_for(state="visible")
    assert idle.title().startswith("Release two")
    print("Passed first install, failed integrity rollback, automatic upgrade, active edit, two windows and offline restart.")
    browser.close()
    server.shutdown()
