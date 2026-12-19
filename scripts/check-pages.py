"""Run from the repository root with Python Playwright and Chromium installed."""
import os
import shutil
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check_preferences(page, base):
    # Capture API calls without relying on a physical display or battery policy.
    page.add_init_script("""
      window.locks = 0;
      Object.defineProperty(navigator, 'wakeLock', {value: {
        async request(kind) {
          if (kind !== 'screen') throw Error(kind);
          window.locks++;
          const token = new EventTarget();
          token.release = async () => {
            window.locks--;
            token.dispatchEvent(new Event('release'));
          };
          return token;
        }
      }});
    """)
    page.goto(base + 'games/star-core-arena/')
    page.evaluate("""
      localStorage.setItem('signal_loop_v1', JSON.stringify({bestScore: 227, stars: {1: 3}}));
      localStorage.setItem('tile_zen_v1', JSON.stringify({bestScore: 22}));
      localStorage.setItem('star_core_arena_career_v1', JSON.stringify({
        v: 1, matches: 3, wins: 2, heroExp: {'4': 50}, unlocked: ['first_win']
      }));
    """)
    page.locator('#btn-career').tap()
    page.locator('.career-backup').tap()
    page.locator('#game-backup').wait_for()
    with page.expect_download() as download:
        page.locator('#backup-save').click()
    backup = download.value.path().read_bytes()
    assert b'signal_loop_v1' in backup and b'focus_clock_v1' not in backup
    page.evaluate("localStorage.removeItem('signal_loop_v1'); localStorage.removeItem('tile_zen_v1'); localStorage.removeItem('star_core_arena_career_v1')")
    page.locator('#game-backup input').set_input_files({
        'name': 'records.json', 'mimeType': 'application/json',
        'buffer': download.value.path().read_bytes()})
    page.wait_for_function("JSON.parse(localStorage.getItem('tile_zen_v1'))?.bestScore === 22")
    assert page.evaluate("JSON.parse(localStorage.getItem('star_core_arena_career_v1')).heroExp['4']") == 50
    assert page.evaluate("JSON.parse(localStorage.getItem('signal_loop_v1')).stars[1]") == 3
    assert '227' in page.locator('#stat-signal-loop').inner_text()
    assert '3 场' in page.locator('#stat-star-core-arena').text_content()
    page.locator('#game-backup form button').click()
    page.locator('#backup-open').click()
    page.locator('#game-backup form button').click()
    page.locator('#wake-play').uncheck()
    page.goto(base + 'games/orbit-survivor/')
    page.locator('#sv-start-btn').tap()
    page.wait_for_timeout(200)
    assert page.evaluate('locks') == 0
    page.goto(base)
    page.locator('#wake-play').check()
    page.goto(base + 'games/orbit-survivor/')
    page.locator('#sv-start-btn').tap()
    page.wait_for_function('locks === 1', timeout=3000)
    page.locator('#sv-pause-btn').tap()
    page.wait_for_function('locks === 0', timeout=3000)
    page.locator('#sv-resume-btn').tap()
    page.wait_for_function('locks === 1', timeout=3000)
    page.goto(base + 'tools/unit-calc/')
    page.locator('.calc-key[data-action="clear"]').tap()
    for value in ['2', ' + ', '3']:
        page.locator(f'.calc-key[data-insert="{value}"]').tap()
    page.locator('.key-equals').tap()
    assert page.locator('#calc-live-preview').text_content() == '= 5'
    page.locator('#panel-calc .mobile-pages button').last.tap()
    assert page.locator('.tape-res').first.inner_text() == '= 5'
    assert not page.evaluate('!!document.fullscreenElement')


def check_tool(page, name):
    """Use built-in examples and ephemeral browser data only."""
    if name == 'split-bill':
        page.locator('#sample').tap()
        assert page.locator('#total').inner_text() == '¥130.00'
        assert '43.33' in page.locator('#plan').inner_text()
        page.locator('#log button').first.tap()
        page.locator('#amount').fill('31.05')
        page.locator('#save').tap()
        assert page.locator('#total').inner_text() == '¥131.05'
        with page.expect_download() as download:
            page.locator('#export').tap()
        data = download.value.path().read_bytes()
        assert b'3105' in data
        page.once('dialog', lambda dialog: dialog.accept())
        page.locator('#clear').tap()
        assert page.locator('#total').inner_text() == '¥0.00'
        page.locator('#file').set_input_files({
            'name': 'book.json', 'mimeType': 'application/json', 'buffer': data})
        page.wait_for_function("document.querySelector('#total').textContent === '¥131.05'")
        page.once('dialog', lambda dialog: dialog.accept('10'))
        page.locator('#plan button').first.tap()
        assert '还款' in page.locator('#log').inner_text()
        assert page.locator('#total').inner_text() == '¥131.05'
    elif name == 'focus-clock':
        page.locator('#title').fill('阅读')
        page.locator('#add button').tap()
        page.locator('#toggle').tap()
        assert page.locator('#toggle').inner_text() == '暂停'
        page.locator('#toggle').tap()
        page.reload()
        assert page.locator('#toggle').inner_text() == '继续专注'
        assert page.locator('#task').input_value() == '阅读'
        page.evaluate('''() => {
            const key = 'focus_clock_v1';
            const state = JSON.parse(localStorage.getItem(key));
            localStorage.setItem(key, JSON.stringify({...state, left: 0, end: Date.now() - 1}));
        }''')
        for _ in range(2):
            page.reload()
            assert '25 分钟' in page.locator('#today').inner_text()
            assert '1/1' in page.locator('#tasks').inner_text()
    elif name == 'camera-pwa':
        page.locator('#btn-sample').tap()
        page.wait_for_function("document.querySelector('#camera').dataset.mode !== 'idle'")
        page.locator('#preview-canvas').wait_for()
    elif name == 'pixel-lab':
        page.locator('#btn-welcome-sample').tap()
        page.locator('#loupe-workspace').wait_for()
        page.locator('.mobile-pages button').last.tap()
        page.wait_for_function("!document.querySelector('#btn-export-current').disabled")
    elif name == 'pdf-forge':
        page.locator('#btn-welcome-demo').tap()
        page.locator('#preview-workspace').wait_for()
        page.locator('.mobile-pages button').last.tap()
        page.wait_for_function("!document.querySelector('#btn-export-pdf').disabled")
        with page.expect_download() as download:
            page.locator('#btn-export-pdf').tap()
        assert download.value.path().read_bytes().startswith(b'%PDF-')
    elif name == 'qr-studio':
        page.locator('#url-input').fill('https://example.org/')
        page.wait_for_function("document.querySelector('#payload-preview').textContent.includes('example.org')")
        page.locator('.mobile-pages button').last.tap()
        with page.expect_download() as download:
            page.locator('#btn-export-svg').tap()
        assert '<svg' in download.value.path().read_text()
    elif name == 'pass-vault':
        before = page.locator('#generated-output').text_content()
        page.locator('#btn-regenerate').tap()
        after = page.locator('#generated-output').text_content()
        assert after and after != before
        page.locator('#tab-redact').tap()
        page.locator('#redact-terms').fill('小林\nA+B')
        page.locator('#redact-input').fill('小林 13812345678 A+B')
        assert page.locator('#redact-output').input_value() == '*** 138****5678 ***'
        page.locator('#btn-redact-clear').tap()
        assert not page.locator('#redact-terms').input_value()
        assert not page.locator('#redact-output').input_value()
    elif name == 'chroma-lab':
        page.locator('.mobile-pages button').nth(1).tap()
        page.locator('#palette-grid > *').first.wait_for()
        page.locator('.mobile-pages button').last.tap()
        page.locator('#tab-a11y').tap()
        page.locator('#contrast-bg').fill('#fff')
        page.locator('#contrast-text').fill('#aaa')
        page.locator('#contrast-fix').tap()
        assert 'AA 达标' in page.locator('#contrast-status').inner_text()
        page.locator('#contrast-text').fill('invalid')
        assert page.locator('#contrast-copy').is_disabled()
    elif name == 'text-forge':
        page.locator('#btn-diff-sample-contract').tap()
        page.locator('#panel-diff .mobile-pages button').last.tap()
        page.locator('#diff-output > *').first.wait_for()
    assert not page.evaluate('!!document.fullscreenElement'), name


def check_game_opening(page, name):
    if name == 'five-stones':
        page.locator('#mode').select_option('0')
        page.locator('#hint').tap()
        page.locator('#board .hint').tap()
        assert '黑方获胜' in page.locator('#status').inner_text()
        page.locator('#review').tap()
        assert '复盘' in page.locator('#status').inner_text()
    elif name == 'signal-loop':
        page.locator('#hint').tap()
        assert '1 步' in page.locator('#score').inner_text()
        page.locator('#undo').tap()
        assert '0 步' in page.locator('#score').inner_text()
        page.evaluate('''() => {
            for (let i = 0; i < 60 && document.querySelector('#next').hidden; i++)
                document.querySelector('#hint').click();
        }''')
        assert '全网点亮' in page.locator('#status').inner_text()
        page.locator('#next').tap()
        assert page.locator('#level').input_value() == '2'
    elif name == 'sky-stack':
        page.locator('.launch').tap()
        page.locator('#slow').tap()
        page.locator('#pause').tap()
        assert page.locator('.launch').inner_text() == '继续建造'
    elif name == 'prism-pop':
        page.locator('#mode').select_option('1')
        page.locator('#hint').tap()
        page.locator('#board .selected').first.tap()
        assert '余 64 块' not in page.locator('#score').inner_text()
        page.locator('#undo').tap()
        assert '余 64 块' in page.locator('#score').inner_text()
        page.locator('#mode').select_option('0')
        page.evaluate('''() => {
            for (let i = 0; i < 8 && document.querySelector('#next').hidden; i++) {
                document.querySelector('#hint').click();
                document.querySelector('#board .selected').click();
            }
        }''')
        assert '收集达成' in page.locator('#status').inner_text()
    elif name == 'orbit-metro':
        page.locator('#om-starter-btn').tap()
        assert '3站·1车' in page.locator('#om-lines-dock').inner_text()
    elif name == 'aegis-defense':
        page.locator('#ad-starter-btn').tap()
        assert page.locator('#ad-credits').inner_text() == '$30'
        page.locator('#ad-wave-btn').tap()
        assert '1/20' in page.locator('#ad-wave-label').inner_text()
    elif name == 'lucky-vault':
        page.locator('#lv-start-btn').tap()
        page.locator('#lv-spin-btn').tap()
        cards = page.locator('#lv-draft-grid button')
        cards.first.wait_for()
        assert cards.count() == 3 and all('每转' in text for text in cards.all_inner_texts())
        cards.first.tap()
        page.locator('#lv-draft-overlay').wait_for(state='hidden')
    elif name == 'tactical-breach':
        hint = page.locator('#tb-hint-btn')
        hint.tap()
        if '采纳移动' in hint.inner_text():
            hint.tap()
        assert '确认开火' in hint.inner_text()
        assert '3/3' in page.locator('#tb-ready-count').text_content()
        hint.tap()
        assert '2/3' in page.locator('#tb-ready-count').text_content()


def check(browser, base, mobile):
    context = browser.new_context(
        viewport=dict(width=360, height=640) if mobile else dict(width=1366, height=768),
        is_mobile=mobile, has_touch=mobile)
    errors = []
    page = context.new_page()
    page.set_default_timeout(12000)
    page.on('pageerror', lambda e: errors.append((page.url, str(e))))
    page.on('response', lambda r: errors.append((r.url, r.status))
            if r.url.startswith(base) and r.status >= 400 else None)
    page.goto(base)
    routes = page.locator('a.card-link').evaluate_all('links => links.map(a => a.href)')
    page.locator('a[href="./archive.html"]').click()
    page.wait_for_url(base + 'archive.html')
    archived = page.locator('a.card-link').evaluate_all('links => links.map(a => a.href)')
    assert archived and routes
    routes.extend(archived)
    page.goto(base)
    assert routes and len(set(routes)) == len(routes) and all(url.startswith(base) for url in routes)
    for idx, url in enumerate(routes):
        if not idx:
            page.locator('a.card-link').first.click()
            page.wait_for_url(url)
        else:
            page.goto(url)
        if mobile:
            page.set_viewport_size(dict(width=360, height=640))
        game = '/games/' in url
        if mobile:
            name = url.rstrip('/').split('/')[-1]
            if game:
                check_game_opening(page, name)
            else:
                check_tool(page, name)
        if mobile and url.endswith('/orbit-survivor/'):
            page.locator('#sv-start-btn').tap()
        else:
            page.keyboard.press('z')
        if game:
            page.wait_for_function('!!document.fullscreenElement', timeout=3000)
            page.evaluate('document.exitFullscreen()')
            page.keyboard.press('z')
        assert not page.evaluate('!!document.fullscreenElement'), url
        if mobile:
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), url
            page.set_viewport_size(dict(width=640, height=360))
            page.wait_for_timeout(120)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), url
        if page.locator('meta[name="network-mode"][content="online"]').count() == 0:
            page.wait_for_function('!!navigator.serviceWorker.controller', timeout=10000)
            context.set_offline(True)
            try:
                response = page.reload()
                assert response.ok and response.from_service_worker, url
            finally:
                context.set_offline(False)
        print('mobile' if mobile else 'desktop', url, flush=True)
    if mobile:
        page.set_viewport_size(dict(width=390, height=780))
        check_preferences(page, base)
    context.close()
    assert not errors, errors


if __name__ == '__main__':
    assert Path('index.html').is_file()
    with ThreadingHTTPServer(('127.0.0.1', 0), QuietHandler) as server, sync_playwright() as p:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'))
        for mobile in (True, False):
            check(browser, f'http://127.0.0.1:{server.server_port}/', mobile)
        browser.close()
        server.shutdown()
