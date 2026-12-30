"""Browser tests with a pretend Claude API. No key is needed and nothing is spent."""
import base64, functools, http.server, io, json, re, threading
from pathlib import Path
import pytest
from PIL import Image, ImageDraw
from playwright.sync_api import expect, sync_playwright

SITE = Path(__file__).parent.parent / "site"
KEY = "sk-ant-test-0123456789"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


@pytest.fixture(scope="session")
def url():
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=SITE))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{s.server_port}/"
    s.shutdown()


@pytest.fixture(scope="session")
def photo(tmp_path_factory):
    """Two red pieces and one blue one that sits across the section borders."""
    im = Image.new("RGB", (1600, 1200), "#eeeeee"); d = ImageDraw.Draw(im)
    d.rectangle((300, 300, 500, 400), fill="#c91a09"); d.rectangle((1100, 800, 1300, 900), fill="#c91a09")
    d.rectangle((750, 560, 860, 660), fill="#0055bf")
    p = tmp_path_factory.mktemp("p") / "bricks.png"; im.save(p); return p


def find(im):
    """Centers of the colored rectangles in one section, as the real model would report them."""
    im = im.convert("RGB"); W, H = im.size; px = im.load(); out = {"Red": [], "Blue": []}; seen = set()
    def at(x, y):
        r, g, b = px[x, y]; return "Red" if r > 150 and g < 80 else "Blue" if b > 150 and r < 60 else None
    for y in range(0, H, 10):
        for x in range(0, W, 10):
            k = at(x, y)
            if not k or (x, y) in seen: continue
            q, pts = [(x, y)], []; seen.add((x, y))
            while q:
                a, e = q.pop(); pts.append((a, e))
                for m, n in ((a+10, e), (a-10, e), (a, e+10), (a, e-10)):
                    if 0 <= m < W and 0 <= n < H and (m, n) not in seen and at(m, n) == k: seen.add((m, n)); q.append((m, n))
            xs, ys = zip(*pts); out[k].append([(min(xs)+max(xs))/2, (min(ys)+max(ys))/2])
    return out


class Api:
    def __init__(self): self.calls, self.error, self.stop = [], None, "end_turn"
    def answer(self, body):
        c = body["messages"][-1]["content"]
        if isinstance(c, list):
            im = Image.open(io.BytesIO(base64.b64decode(c[0]["source"]["data"]))); f = find(im)
            assert max(im.size) <= 2576 and f"({im.width} x {im.height} pixels)" in c[1]["text"]
            return [x for x in ({"name": "Brick 2 x 4", "part": "3001", "color": "Red", "sure": True, "spots": f["Red"]},
                                {"name": "Plate 2 x 2", "part": "3022", "color": "blue", "sure": False, "spots": f["Blue"]}) if x["spots"]]
        def tower(z): return [{"note": "Base", "bricks": [["plate-4-x-6-green", 0, 0, 0, 0]]},
                              {"note": "Red", "bricks": [["brick-2-x-4-red", 0, 0, 1, 0], ["brick-2-x-4-red", 2, 0, 1, 0]]},
                              {"note": "Across", "bricks": [["brick-2-x-4-yellow", 0, 1, z, 1]]}]
        if c.startswith("You design"):  # the second idea overlaps itself, so the page must have it fixed
            return [{"title": "Tower <img src=x>", "pitch": "Tall", "level": "Easy", "steps": tower(4)}, {"title": "Wobbly", "pitch": "Odd", "level": "Easy", "steps": tower(3)}]
        good = {"steps": tower(4)}
        return good
    def handle(self, route):
        rq = route.request
        if rq.method == "OPTIONS":
            return route.fulfill(status=200, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"})
        body = json.loads(rq.post_data); self.calls.append((rq.headers, body)); h = {"access-control-allow-origin": "*"}
        if self.error: return route.fulfill(status=self.error[0], headers=h, json={"error": self.error[1]})
        text = "```json\n" + json.dumps(self.answer(body)) + "\n```"; n = len(text) // 2
        ev = [{"type": "message_start", "message": {"usage": {"input_tokens": 100000}}}, {"type": "ping"},
              {"type": "content_block_delta", "delta": {"type": "thinking_delta", "thinking": "hm"}},
              *({"type": "content_block_delta", "delta": {"type": "text_delta", "text": t}} for t in (text[:n], text[n:])),
              {"type": "message_delta", "delta": {"stop_reason": self.stop}, "usage": {"output_tokens": 1000}}, {"type": "message_stop"}]
        route.fulfill(status=200, headers={**h, "content-type": "text/event-stream"}, body="".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in ev))


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch(); b.devices_ = p.devices; yield b; b.close()


@pytest.fixture(scope="session")
def playwright_devices(browser):
    return {k: {a: v for a, v in d.items() if a != "default_browser_type"} for k, d in browser.devices_.items()}


@pytest.fixture
def api(): return Api()


@pytest.fixture
def page(browser, url, api):
    c = browser.new_context(viewport={"width": 1000, "height": 850}); errors = []
    c.route("https://api.anthropic.com/**", api.handle)
    c.route(re.compile(r"https://fonts\."), lambda r: r.abort())
    p = c.new_page(); p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda m: errors.append(m.text) if "Content Security Policy" in m.text else None)
    p.goto(url); yield p
    assert not errors; c.close()


def add_key(p, keep=True):
    p.click("nav a[href='#settings']"); p.set_checked("#kkeep", keep); p.fill("#key", KEY); p.click("#kform .go")
    expect(p.locator("#kstate")).to_contain_text("6789")


def scan(p, photo, depth="2"):
    p.click("nav a[href='#scan']"); p.set_input_files("#file", photo); p.wait_for_selector("#work:not([hidden])")
    p.select_option("#depth", depth); p.click("#scan"); p.wait_for_selector("#scan:not([disabled])")


saved = lambda p: json.loads(p.evaluate("localStorage.getItem('brick-sorter:v1')") or '{"parts":{}}')["parts"]
qty = lambda p: {k: v["qty"] for k, v in saved(p).items()}


@pytest.mark.parametrize("depth,calls", [("1", 1), ("2", 4), ("3", 9)])
def test_scan_counts_each_piece_once(page, api, photo, depth, calls):
    add_key(page); scan(page, photo, depth)
    assert "3 pieces found" in page.inner_text("#prog") and len(api.calls) == calls
    h, body = api.calls[0]
    assert h["x-api-key"] == KEY and h["anthropic-version"] == "2026-10-21" and body["model"] == "claude-opus-5-6"
    page.click("#f0"); assert page.locator("#dots i").count() == 2


def test_bricks_survive_reload_add_up_and_undo(page, photo):
    add_key(page); scan(page, photo); page.click("#add")
    page.reload(); assert page.inner_text("#tot") == "3"
    scan(page, photo); page.click("#add"); assert qty(page) == {"brick-2-x-4-red": 4, "plate-2-x-2-blue": 2}
    page.click("#toast button"); assert qty(page) == {"brick-2-x-4-red": 2, "plate-2-x-2-blue": 1}


def test_backup_and_restore(page, photo, tmp_path):
    add_key(page); scan(page, photo); page.click("#add"); page.click("nav a[href='#settings']")
    with page.expect_download() as d: page.click("#backup")
    f = tmp_path / "b.json"; d.value.save_as(f); assert KEY not in f.read_text()
    page.evaluate("localStorage.removeItem('brick-sorter:v1')"); page.reload(); assert page.inner_text("#tot") == ""
    page.set_input_files("#rfile", f); expect(page.locator("#tot")).to_have_text("3")
    f.write_text('{"nope":1}'); page.set_input_files("#rfile", f)
    expect(page.locator("#toast")).to_contain_text("isn’t"); assert len(qty(page)) == 2


def test_csv(page, photo):
    add_key(page); scan(page, photo); page.click("#add")
    with page.expect_download() as d: page.click("#csv")
    assert Path(d.value.path()).read_text() == "Part,Color,Quantity\n3001,4,2\n3022,1,1\n"


def ideas(p):
    add_key(p); p.click("nav a[href='#build']"); p.click("#demoSet"); p.click("#think"); p.wait_for_selector(".idea")


def test_every_idea_has_a_picture(page):
    ideas(page); assert page.locator(".idea .look svg").count() == 2 and page.locator("#ideas img").count() == 0
    t = page.locator(".idea").all_inner_texts(); assert "4 pieces. Checked and ready" in t[0] and "Rough picture" in t[1]


def test_ready_idea_opens_without_asking_again(page, api):
    ideas(page); page.locator(".look").first.click(); page.wait_for_selector("#plan:not([hidden])"); assert len(api.calls) == 1
    for _ in range(3): page.click("#next")
    assert "4 pieces" in page.inner_text("#ps"); page.click("#savep"); page.reload()
    assert page.locator("#saved .thumb svg").count() == 1
    page.click("#saved button[data-a=open]"); assert "Step 1 of 3" in page.inner_text("#ps")


def test_rough_idea_is_fixed_first(page, api):
    ideas(page); page.locator(".idea .go").nth(1).click(); page.wait_for_selector("#plan:not([hidden])")
    assert len(api.calls) == 2 and "overlaps" in api.calls[-1][1]["messages"][2]["content"]
    assert "Checked:" in page.inner_text("#warn") and "Rough" not in page.inner_text("#ideas")


def test_key_can_be_kept_for_this_visit_only(page):
    add_key(page, keep=False)
    assert KEY not in page.evaluate("JSON.stringify(localStorage)")
    add_key(page); page.click("#kdel")
    assert KEY not in page.evaluate("JSON.stringify(localStorage)+JSON.stringify(sessionStorage)")


@pytest.mark.parametrize("error,stop,text", [
    ((401, {"type": "authentication_error", "message": "invalid"}), "", "didn’t accept"),
    ((400, {"type": "invalid_request_error", "message": "Your credit balance is too low"}), "", "out of credit"),
    ((429, {"type": "rate_limit_error", "message": ""}), "", "Too many"),
    (None, "max_tokens", "cut off"), (None, "refusal", "declined")])
def test_errors_are_explained(page, api, photo, error, stop, text):
    api.error, api.stop = error, stop or "end_turn"
    add_key(page); scan(page, photo, "1"); assert text in page.inner_text("#prog")


def test_no_key_and_model_and_cost(page, api, photo):
    scan(page, photo, "1"); assert "Settings" in page.inner_text("#prog") and not api.calls
    add_key(page); page.select_option("#model", "claude-sonnet-5-6"); scan(page, photo, "1")
    assert api.calls[0][1]["model"] == "claude-sonnet-5-6"
    page.click("nav a[href='#settings']"); expect(page.locator("#cost")).to_contain_text("$0.21")


def test_key_that_needs_a_workspace(page, api, photo):
    api.error = (400, {"type": "invalid_request_error", "message": "This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header"})
    add_key(page); scan(page, photo, "1"); assert "Workspace ID" in page.inner_text("#prog")
    assert "anthropic-workspace-id" not in api.calls[0][0]
    api.error = None; page.click("nav a[href='#settings']"); page.fill("#ws", "wrkspc_01Abc"); page.press("#ws", "Tab")
    page.reload(); scan(page, photo, "1")
    assert "3 pieces found" in page.inner_text("#prog") and api.calls[-1][0]["anthropic-workspace-id"] == "wrkspc_01Abc"


PHONES = ["iPhone SE", "iPhone 14", "Pixel 7"]


@pytest.fixture(params=PHONES)
def phone(request, browser, playwright_devices, url, api):
    c = browser.new_context(**playwright_devices[request.param]); errors = []
    c.route("https://api.anthropic.com/**", api.handle); c.route(re.compile(r"https://fonts\."), lambda r: r.abort())
    p = c.new_page(); p.on("pageerror", lambda e: errors.append(str(e))); p.goto(url); yield p
    assert not errors; c.close()


# Things sticking out of the screen, or too small for a thumb
BAD = """()=>[...document.querySelectorAll('button,a,select,input,.btn')].filter(e=>e.offsetParent&&!e.closest('#card label')?.contains(e.matches('input')?e:null)&&e.type!=='checkbox')
 .map(e=>[e.id||e.textContent.trim(),e.getBoundingClientRect(),e]).filter(([n,r,e])=>r.left<0||r.right>innerWidth+.5||(r.height<43.5&&!e.closest('p')))
 .map(([n,r])=>n+' '+[r.left,r.right,r.height].map(Math.round))"""


def test_phone_whole_trip(phone, api, photo):
    """Take a photo, keep the bricks, get an idea and build it, by touch on each phone."""
    p = phone; fits = lambda: (p.evaluate("document.documentElement.scrollWidth <= innerWidth"), p.evaluate(BAD))
    p.click("nav a[href='#settings']"); p.fill("#key", KEY); p.click("#kform .go"); assert fits() == (True, [])
    p.click("nav a[href='#scan']"); p.wait_for_selector("#snap"); assert p.get_attribute("#cam", "capture") == "environment"; assert fits() == (True, [])
    p.set_input_files("#cam", photo); p.click("#scan"); p.wait_for_selector("#scan:not([disabled])")
    p.locator("#f0").tap(); p.locator("#f1").scroll_into_view_if_needed(); assert fits() == (True, [])
    top = p.evaluate("document.querySelector('#dots i').getBoundingClientRect().top"); assert 0 <= top < p.viewport_size["height"]
    p.locator("#add").tap(); p.wait_for_selector("#some:not([hidden])"); assert fits() == (True, [])
    p.click("nav a[href='#build']"); p.click("#demoSet"); p.locator("#think").tap(); p.locator(".idea .go").first.click(); p.wait_for_selector("#plan:not([hidden])")
    assert fits() == (True, []); p.locator("#next").tap(); assert "Step 2" in p.inner_text("#ps")


def test_no_camera_button_on_computers(page):
    page.wait_for_selector("#choose"); assert not page.is_visible("#snap")


def test_no_key_in_repo():
    for f in SITE.rglob("*"):
        if f.is_file(): assert not re.search(r"sk-ant-[A-Za-z0-9_-]{10,}", f.read_text())
