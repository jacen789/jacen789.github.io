"""Run from the repository root with Python Playwright and Chromium installed."""
import os
import shutil
from zipfile import ZipFile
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
    page.goto(base + 'games/star-core-arena/classic.html')
    page.evaluate("""
      localStorage.setItem('orbit_metro_story_v1', JSON.stringify({v: 1, runs: 3, best: 2, chapters: 1}));
      localStorage.setItem('hexa_isle_v1', JSON.stringify({bestScore: 227, bestPerfects: 3}));
      localStorage.setItem('apex_drift_v1', JSON.stringify({bestScore: 22, goldMedals: 1}));
      localStorage.setItem('text_forge_v1', JSON.stringify({paperMode: true}));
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
    assert b'orbit_metro_story_v1' in backup and b'hexa_isle_v1' in backup and b'text_forge_v1' not in backup
    page.evaluate("localStorage.removeItem('orbit_metro_story_v1')")
    page.evaluate("localStorage.removeItem('hexa_isle_v1'); localStorage.removeItem('apex_drift_v1'); localStorage.removeItem('star_core_arena_career_v1')")
    page.locator('#game-backup input').set_input_files({
        'name': 'records.json', 'mimeType': 'application/json',
        'buffer': download.value.path().read_bytes()})
    page.wait_for_function("JSON.parse(localStorage.getItem('apex_drift_v1'))?.bestScore === 22")
    assert page.evaluate("JSON.parse(localStorage.getItem('star_core_arena_career_v1')).heroExp['4']") == 50
    assert page.evaluate("JSON.parse(localStorage.getItem('hexa_isle_v1')).bestPerfects") == 3
    assert '227' in page.locator('#stat-hexa-isle').inner_text()
    assert '相会 3 次' in page.locator('#stat-orbit-metro').inner_text()
    assert '3 场' in page.locator('#stat-star-core-arena').text_content()
    page.locator('#game-backup form button').click()
    page.locator('#backup-open').click()
    page.locator('#game-backup form button').click()
    page.locator('#wake-play').uncheck()
    page.goto(base + 'games/apex-drift/classic.html')
    page.locator('#btn-start').tap()
    page.wait_for_timeout(200)
    assert page.evaluate('locks') == 0
    page.goto(base)
    page.locator('#wake-play').check()
    page.goto(base + 'games/apex-drift/classic.html')
    page.locator('#btn-start').tap()
    page.wait_for_function('locks === 1', timeout=3000)
    page.locator('#btn-pause').tap()
    page.wait_for_function('locks === 0', timeout=3000)
    page.locator('#btn-resume').tap()
    page.wait_for_function('locks === 1', timeout=3000)
    assert not page.evaluate('!!document.fullscreenElement')


def check_tool(page, name):
    """Use built-in examples and ephemeral browser data only."""
    if name == 'camera-pwa':
        page.locator('.negatives canvas').first.wait_for()
        page.locator('[data-film="mono"]').tap()
        page.wait_for_function("document.querySelector('#btn-look').textContent.includes('黑白')")
        page.locator('#btn-stop').tap()
        page.locator('#btn-sample').tap()
        page.wait_for_function("document.querySelector('#camera').dataset.mode !== 'idle'")
        page.locator('#preview-canvas').wait_for()
        stage = page.locator('#stage').bounding_box()
        x, y = stage['x'] + stage['width'] / 2, stage['y'] + stage['height'] / 2
        cdp = page.context.new_cdp_session(page)
        for kind, offsets in [('touchStart', [-20, 20]), ('touchMove', [-40, 40]),
                              ('touchEnd', []), ('touchStart', [0]), ('touchMove', [15]), ('touchEnd', [])]:
            cdp.send('Input.dispatchTouchEvent', {'type': kind,
                     'touchPoints': [dict(x=x+dx, y=y, id=i) for i, dx in enumerate(offsets)]})
        cdp.detach()
        assert float(page.locator('#sl-zoom').input_value()) > 1
        assert not page.locator('#stage.is-dragging').count()
    elif name == 'pixel-lab':
        page.locator('.quality-launch [data-quality="95"]').tap()
        assert '95%' in page.locator('#output-info').inner_text()
        page.locator('#btn-welcome-sample').tap()
        page.locator('#loupe-workspace').wait_for()
        page.wait_for_function("!document.querySelector('#btn-export-current').disabled")
        viewport = page.locator('#compare-viewport')
        page.locator('.zoom-btn[data-zoom="1"]').tap()
        viewport.press('ArrowRight')
        pan = "el => el.style.getPropertyValue('--pan-x')"
        assert viewport.evaluate(pan) == '-8px'
        page.locator('.zoom-btn[data-zoom="2"]').tap()
        assert viewport.evaluate(pan) == '-16px'
        viewport.press('Home')
        assert viewport.evaluate(pan) == '0px'
        page.locator('.mobile-pages button').last.tap()
        page.wait_for_function("!document.querySelector('#btn-export-current').disabled")
        # Two selections in quick succession, a corrupt file and a repeated name.
        # The demo image is never part of the user's resulting archive.
        page.evaluate('''async () => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 32;
            const blob = await new Promise(resolve => canvas.toBlob(resolve));
            const picker = document.getElementById('file-input');
            for (const names of [['one', 'two', 'broken', 'three'], ['one']]) {
                const transfer = new DataTransfer();
                for (const name of names) {
                    const data = name === 'broken' ? 'invalid' : blob;
                    transfer.items.add(new File([data], name + '.png', { type: 'image/png' }));
                }
                picker.files = transfer.files;
                picker.dispatchEvent(new Event('change', {bubbles:true}));
            }
        }''')
        page.wait_for_function('''document.querySelectorAll('.queue-card').length === 4 &&
            !document.getElementById('btn-export-all').disabled''')
        queue = page.locator('.queue-select')
        assert queue.evaluate_all('nodes => nodes.map(n => n.title)') == [
            'one.png', 'two.png', 'three.png', 'one.png']
        queue.nth(1).press('ArrowRight')
        page.wait_for_selector('.queue-select[title="three.png"][aria-current="true"]')
        page.locator('.mobile-pages button').last.tap()
        with page.expect_download() as bundle:
            page.locator('#btn-export-all').tap()
        with ZipFile(bundle.value.path()) as archive:
            assert archive.testzip() is None
            names = archive.namelist()
            assert len(names) == len(set(names)) == 4
            assert [name.split('-')[0] for name in names] == ['one', 'two', 'three', 'one']
    elif name == 'pdf-forge':
        page.locator('[data-sheet="id-2up"]').tap()
        assert page.locator('.layout-card[data-layout="id-2up"]').get_attribute('aria-pressed') == 'true'
        assert page.locator('.paper-stack').get_attribute('data-mode') == 'id-2up'
        page.locator('#btn-welcome-demo').tap()
        page.locator('#preview-workspace').wait_for()
        page.locator('.mobile-pages button').nth(1).tap()
        pages = page.locator('#page-list > li')
        initial = pages.all_text_contents()
        page.get_by_role('button', name='删除第 2 张').tap()
        assert pages.count() == 2
        page.locator('#btn-queue-undo').tap()
        assert pages.all_text_contents() == initial
        assert page.locator('#btn-queue-undo').is_hidden()
        page.locator('.mobile-pages button').last.tap()
        page.wait_for_function("!document.querySelector('#btn-export-pdf').disabled")
        with page.expect_download() as download:
            page.locator('#btn-export-pdf').tap()
        assert download.value.path().read_bytes().startswith(b'%PDF-')
    elif name == 'text-forge':
        page.locator('#btn-diff-sample-contract').tap()
        before = page.locator('#diff-input-a').input_value()
        page.locator('#paper-mode').tap()
        assert page.locator('#paper-mode').get_attribute('aria-pressed') == 'false'
        assert page.locator('#diff-input-a').input_value() == before
        page.locator('#panel-diff .mobile-pages button').last.tap()
        page.locator('#diff-output .diff-pair:visible, #diff-output .diff-u-row:visible').first.wait_for()
        page.locator('#diff-next').tap()
        assert page.locator('#diff-position').inner_text().startswith('1 / ')
        page.locator('#diff-prev').tap()
        assert page.locator('#diff-output .current-change').count() > 0
        total = page.locator('#diff-position').inner_text().split('/')[-1].strip()
        page.locator('#btn-diff-view-unified').tap()
        page.locator('#diff-only-changes').check()
        page.locator('#diff-next').tap()
        assert page.locator('#diff-position').inner_text() == '1 / ' + total
        page.evaluate("""() => {
          sessionStorage.setItem('jacen789_handoff_v1:text-forge', JSON.stringify({
            name: 'handoff.csv',
            text: 'item,val\\nA,10\\nB,20',
            at: Date.now(),
          }));
        }""")
        page.reload()
        page.locator('#panel-json-csv').wait_for(state='visible')
        assert 'item,val' in page.locator('#csv-input').input_value()
    assert not page.evaluate('!!document.fullscreenElement'), name


def visible_box(page, selector):
    box = page.locator(selector).bounding_box()
    assert box and box['x'] >= 0 and box['y'] >= 0, (selector, box)
    assert box['x'] + box['width'] <= page.viewport_size['width'] + 1, (selector, box)
    assert box['y'] + box['height'] <= page.viewport_size['height'] + 1, (selector, box)
    return box


def check_landscape(page, name):
    if name == 'hexa-isle':
        assert visible_box(page, '#hi-canvas')['height'] >= 250
        visible_box(page, '#hi-rotate-btn')
        visible_box(page, '#hi-undo-btn')
    elif name == 'orbit-metro':
        assert visible_box(page, '#om-canvas')['height'] >= 240
        visible_box(page, '#om-res-trains-btn')


def check_story(page, name, mobile):
    """Exercise an actual player action and its visible consequence for each story."""
    def activate(selector):
        control = page.locator(selector).first
        control.tap() if mobile else control.click()

    visible_box(page, '#start')
    activate('#start')
    page.locator('#gameplay').wait_for()
    if name == 'star-core-arena':
        for role in (1, 2, 0):
            activate(f'[data-role="{role}"]')
            assert page.locator(f'[data-role="{role}"]').get_attribute('aria-pressed') == 'true'
        assert page.locator('#undo').is_disabled()
        page.locator('#world').focus()
        page.keyboard.down('Space')
        for _ in range(8):
            page.keyboard.press('ArrowDown' if mobile else 'ArrowRight')
        page.keyboard.up('Space')
        page.wait_for_function("!document.getElementById('undo').disabled")
        activate('#pour')
        page.locator('#drain').wait_for()
        activate('#undo')
        page.locator('#drain').wait_for(state='hidden')
        assert page.locator('#undo').is_enabled(), 'Draining the flood must retain the channel'
        activate('#undo')
        assert page.locator('#undo').is_disabled()
    elif name == 'hexa-isle':
        assert page.locator('#wood').is_disabled()
        journey = page.locator('#journey').inner_text()
        activate('#stone')
        page.wait_for_function("document.getElementById('stone').textContent === '点按投下'")
        activate('#stone')
        page.wait_for_function("start => document.getElementById('journey').textContent !== start", arg=journey)
    elif name == 'orbit-metro':
        previous = page.locator('#until').inner_text()
        birds = page.locator('.traveller b').all_text_contents()
        activate('.crossing:visible:enabled')
        page.wait_for_function("start => document.getElementById('until').textContent !== start", arg=previous)
        # The clock ticks during the crossing. Birds arrive together at the far bank.
        page.wait_for_function('''before => [...document.querySelectorAll('.traveller b')]
            .some((node, i) => before[i] !== node.textContent)''', arg=birds)
        activate('#undo')
        assert page.locator('#until').inner_text() == previous
        assert birds == page.locator('.traveller b').all_text_contents()
    elif name == 'apex-drift':
        water = page.locator('#water-left').inner_text()
        activate('#leap')
        page.wait_for_function("start => document.getElementById('water-left').textContent !== start", arg=water)
    activate('#pause')
    page.locator('#guide').wait_for()
    activate('#continue')
    page.locator('#guide').wait_for(state='hidden')
    assert page.locator('#gameplay').is_visible()


def check_game_opening(page, name):
    if name == 'hexa-isle':
        visible_box(page, '#hi-start-classic-btn')
        page.locator('#hi-start-classic-btn').tap()
        page.locator('#hi-menu-overlay').wait_for(state='hidden')
        canvas = page.locator('#hi-canvas')
        slot = page.evaluate('''async () => {
            const { axialToWorld, worldToScreen } = await import('./js/render.js');
            const { camera, renderer } = window.__hexaIsleApp;
            const { x, y } = axialToWorld(0, -1);
            return worldToScreen(x, y, camera, renderer.width, renderer.height);
        }''')
        canvas.tap(position=slot)
        assert page.evaluate('window.__hexaIsleApp.pendingSlot') == '0,-1'
        page.locator('#hi-menu-btn').tap()
        page.locator('#hi-start-classic-btn').tap()
        page.locator('#hi-menu-overlay').wait_for(state='hidden')
        canvas.tap(position=slot)
        assert page.evaluate('window.__hexaIsleApp.game.placedCount') == 0
        page.locator('#hi-rotate-btn').tap()
        canvas.tap(position=slot)
        assert page.evaluate('window.__hexaIsleApp.game.placedCount') == 1
    elif name == 'orbit-metro':
        page.locator('#om-starter-btn').tap()
        assert '3站·1车' in page.locator('#om-lines-dock').inner_text()
        assert '第 1 周' in page.locator('#om-day-label').text_content()
        assert '主站已通' in page.locator('#om-advisory').text_content()
        page.locator('#om-speed-2-btn').tap()
        page.locator('#om-draft-overlay').wait_for(timeout=40000)
        assert '主站通车' in page.locator('#om-draft-title').inner_text()
        page.locator('.om-upgrade-card').first.tap()
        page.wait_for_function("document.getElementById('om-day-label').textContent.includes('第 2 周')")
    elif name == 'apex-drift':
        page.locator('#btn-start').tap()
        page.locator('#lobby-overlay').wait_for(state='hidden')
        page.locator('.drive-pad[data-action="right"]').tap()


def check_restricted_browser(browser, routes):
    # Reproduce WebViews where even reading the storage property throws.
    page = browser.new_page(viewport=dict(width=360, height=640), is_mobile=True, has_touch=True)
    page.add_init_script("""
        Object.defineProperty(window, 'localStorage', {
          get() { throw new DOMException('Storage blocked', 'SecurityError'); }
        });
        CanvasRenderingContext2D.prototype.roundRect = undefined;
        Array.prototype.toSorted = undefined;
        Array.prototype.at = undefined;
        const closest = Element.prototype.closest;
        Element.prototype.closest = function(selector) {
          if (selector.includes(':has(')) throw new DOMException('Unsupported selector', 'SyntaxError');
          return closest.call(this, selector);
        };
    """)
    errors = []
    page.on('pageerror', lambda e: errors.append((page.url, str(e))))
    for url in routes:
        if '/games/' not in url:
            continue
        page.goto(url)
        page.locator('#start').tap(timeout=4000)
        page.locator('#gameplay').wait_for(timeout=4000)
        page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
        assert not errors, errors
        page.goto(url + 'classic.html')
        if url.endswith('/apex-drift/'):
            page.locator('#btn-start').tap(timeout=3000)
        page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
        assert not errors, errors
    page.close()
    print('Restricted storage and legacy Canvas checks passed', flush=True)


def check_portal(page, base):
    cards = page.locator('.card')
    assert cards.count() == int(page.locator('#count').inner_text()) == 8
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    for removed in ('.category-filter', '.work-tag', '.reserve-toggle', '.reservations'):
        assert page.locator(removed).count() == 0, f'Unexpected leftover {removed}'

    page.locator('nav a[href="#games"]').tap()
    page.locator('nav a[href="#games"][aria-current="page"]').wait_for()
    assert page.locator('.card:visible').count() == 4
    assert page.locator('#group-tools').is_hidden()

    page.locator('nav a[href="#tools"]').tap()
    page.locator('nav a[href="#tools"][aria-current="page"]').wait_for()
    assert page.locator('.card:visible').count() == 4
    assert page.locator('#group-games').is_hidden()
    page.locator('.views button').last.tap()
    page.wait_for_function("document.body.classList.contains('list-view')")
    page.locator('.views button').first.tap()
    page.wait_for_function("!document.body.classList.contains('list-view')")

    page.locator('nav a[href="#all"]').tap()
    page.locator('nav a[href="#all"][aria-current="page"]').wait_for()
    assert page.locator('.card:visible').count() == 8

    page.locator('#hexa-isle .save').tap()
    page.locator('nav a[href="#saved"]').tap()
    page.locator('nav a[href="#saved"][aria-current="page"]').wait_for()
    assert page.locator('.card:visible').count() == 1
    page.locator('#hexa-isle .save').tap()
    page.locator('.empty').wait_for()

    page.goto(base + '#games/unknown')
    page.locator('nav a[href="#games"][aria-current="page"]').wait_for()
    assert page.locator('.card:visible').count() == 4
    assert page.locator('#orbit-metro').is_visible()
    page.locator('#orbit-metro [data-detail]').tap()
    page.locator('#orbitmetro-info').wait_for()
    page.locator('#orbitmetro-info button').first.tap()

    page.goto(base + 'archive.html#tools/privacy')
    page.wait_for_url(base + 'index.html#tools/privacy')
    page.locator('nav a[href="#tools"][aria-current="page"]').wait_for()
    assert page.locator('.card:visible').count() == 4
    assert page.locator('#pixel-lab').is_visible()

    page.goto(base)
    assert page.locator('#daily-tour').is_visible()
    assert page.locator('#daily-tour-pips .daily-pip').count() == 3
    assert page.locator('#daily-tour-next').get_attribute('href')
    page.locator('#palette-open').tap()
    page.locator('#portal-palette').wait_for(state='visible')
    # Historic titles and in-game roles should also work after the redesign.
    for title, aliases in (
        ('大禹治水', ('玄龟', '筑堤')),
        ('精卫填海', ('女娃', '衔石')),
        ('鹊桥相会', ('七夕', '牛郎织女')),
        ('夸父逐日', ('邓林', '河渭')),
        ('昆仑对战', ('星核竞技场', '烛龙')),
        ('群岛拼图', ('星屿拓境', '拼岛')),
        ('星河调度', ('星轨地铁', '地铁')),
        ('环道竞速', ('极弯漂移', '赛车')),
    ):
        for query in (title, *aliases):
            page.locator('#palette-input').fill(query)
            assert page.locator('#palette-list strong').all_text_contents() == [title], query
    page.locator('#palette-input').fill('应龙')
    assert page.locator('#palette-list strong').all_text_contents() == ['大禹治水', '昆仑对战']
    page.locator('#portal-palette form button').tap()
    page.locator('#portal-palette').wait_for(state='hidden')
    print('Portal views, favorites, daily tour, palette and legacy bookmarks passed', flush=True)


def check_portal_workflows(browser, base):
    # Separate state so the real backup/export round trip still starts clean.
    context = browser.new_context(viewport=dict(width=1280, height=720),
                                  timezone_id='Asia/Shanghai', reduced_motion='reduce')
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append((page.url, str(e))))
    page.set_default_timeout(8000)
    page.clock.set_fixed_time('2026-12-20T17:30:00Z')
    page.goto(base)
    page.evaluate("""
      localStorage.setItem('jacen789.library', '{"favorites":42}');
      localStorage.setItem('hexa_isle_v1', '{"bestScore":9620,"bestPerfects":36}');
      localStorage.setItem('jacen789_daily_stamps_v1', JSON.stringify({ v: 1, days: {
        '2026-12-21': { 'hexa-isle': { label: '今日拓境' } },
        '2026-12-20': { 'apex-drift': { label: '完赛 1:18.492 · BRONZE' }, 'orbit-metro': { label: '昨日地铁' } }
      } }));
    """)
    page.reload()
    page.locator('#daily-tour').click()
    assert page.locator('#daily-tour-count').inner_text() == '2/3'
    assert 'orbit-metro/?mode=daily' in page.locator('#daily-tour-next').get_attribute('href')
    assert '完赛' in page.locator('#daily-dialog').inner_text()
    assert '昨日地铁' not in page.locator('#daily-dialog').inner_text()

    # On a narrow phone, progress must not split the title or a score's unit.
    page.set_viewport_size(dict(width=320, height=568))
    for selector, text in [('#stat-hexa-isle', '完美六契 36'),
                           ('#daily-dialog .daily-pip[href*="apex-drift"]', '环道竞速')]:
        assert page.locator(selector).evaluate("""(item, text) => {
            const nodes = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
            while (nodes.nextNode()) {
                const node = nodes.currentNode;
                const i = node.data.indexOf(text);
                if (i < 0) continue;
                const range = document.createRange();
                range.setStart(node, i);
                range.setEnd(node, i + text.length);
                const rect = range.getBoundingClientRect();
                const size = parseFloat(getComputedStyle(node.parentNode).fontSize);
                return rect.width > 0 && rect.height < 1.85 * size;
            }
            return false;
        }""", text), text
    page.set_viewport_size(dict(width=1280, height=720))
    page.evaluate("""
      Object.defineProperty(navigator, 'share', { value: undefined });
      Object.defineProperty(navigator, 'clipboard', { value: {
        writeText: async text => { window.copied = text; }
      } });
    """)
    page.locator('#daily-tour-share').click()
    page.wait_for_function('!!window.copied')
    copied = page.evaluate('window.copied')
    assert '2/3' in copied and '群岛拼图' in copied and (base + '#games') in copied
    page.keyboard.press('Escape')
    page.locator('#daily-dialog').wait_for(state='hidden')

    # An empty search and Chinese IME confirmation must not launch an app.
    page.keyboard.press('/')
    search = page.locator('#palette-input')
    search.fill('no-such-command')
    search.press('Enter')
    assert not search.get_attribute('aria-activedescendant')
    page.locator('#palette-clear').click()
    assert search.evaluate('el => el === document.activeElement && !el.value')
    search.press('ArrowUp')
    assert page.evaluate("""() => {
        const active = document.getElementById(document.activeElement.getAttribute('aria-activedescendant'));
        const box = active.getBoundingClientRect();
        const list = active.parentElement.getBoundingClientRect();
        return box.top >= list.top - 1 && box.bottom <= list.bottom + 1;
    }""")
    search.fill('备份')
    search.dispatch_event('keydown', dict(key='Enter', isComposing=True))
    assert search.is_visible()
    search.press('Enter')
    page.locator('#game-backup').wait_for()
    page.locator('#portal-palette').wait_for(state='hidden')
    page.keyboard.press('/')
    assert not page.locator('#portal-palette').is_visible()
    page.keyboard.press('Escape')
    page.locator('#game-backup').wait_for(state='hidden')

    # The saved view must be consistent in another tab and after reloading.
    other = context.new_page()
    other.goto(base + '#saved')
    other.locator('.empty').wait_for()
    page.locator('#hexa-isle .save').click()
    other.locator('#hexa-isle').wait_for()
    page.locator('.views button').last.click()
    other.wait_for_selector('body.list-view')
    page.reload()
    assert page.locator('body.list-view').count() == 1
    other.locator('#hexa-isle .save').focus()
    other.keyboard.press('Space')
    other.wait_for_selector('.empty a:focus')
    page.wait_for_selector('#hexa-isle .save[aria-pressed="false"]')
    other.close()

    # Activate a daily game from search even when its card is filtered out.
    page.goto(base + '#tools')
    page.keyboard.press('Control+k')
    search.fill('地铁')
    search.press('Shift+Enter')
    page.wait_for_url(base + 'games/orbit-metro/classic.html?mode=daily')
    page.locator('#om-mode-badge').wait_for()

    # Exercise both error recovery and the real tool reading the handoff once.
    page.goto(base)
    page.locator('#import-open').click()
    picker = page.locator('#import-file')
    picker.set_input_files(dict(name='empty.csv', mimeType='text/csv', buffer=b''))
    assert '空' in page.locator('#import-status').inner_text()
    sample = 'name,count\nexample,3'
    picker.set_input_files(dict(name='sample.csv', mimeType='text/csv', buffer=sample.encode()))
    page.wait_for_url(base + 'tools/text-forge/**')
    assert page.locator('#csv-input').input_value() == sample
    assert not page.evaluate("sessionStorage.getItem('jacen789_handoff_v1:text-forge')")
    assert not errors, errors
    context.close()
    print('Portal search, sharing, date boundaries, cross-tab preferences and file handoff passed', flush=True)


def check_missing_bookmarks(browser, base):
    # Pages returns 404.html under the requested URL, not the site root.
    context = browser.new_context(viewport=dict(width=320, height=568), has_touch=True)
    page = context.new_page()
    page.goto(base)
    targets = page.locator('a.card-link').evaluate_all('links => links.map(a => a.href)')
    missing = Path('404.html').read_bytes()
    page.route('**/lost/**', lambda route: route.fulfill(
        status=404, body=missing, content_type='text/html; charset=utf-8'))
    for path, destination in (('lost/old/file', 'index.html'),
                              ('games/star-core-arena/lost/old/', 'games/star-core-arena/'),
                              ('tools/text-forge/lost/文档', 'tools/text-forge/')):
        response = page.goto(base + path + '?draft=private#secret')
        assert response.status == 404
        label = page.locator('#bad-path').inner_text()
        assert label == '/' + path, label
        links = page.locator('main a')
        assert sorted(links.evaluate_all('links => links.map(a => a.href)')) == sorted(targets + [base + 'index.html'])
        assert links.first.evaluate('a => a.href') == base + destination
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    links.first.tap()
    page.wait_for_url(base + 'tools/text-forge/')
    context.close()
    print('Broken bookmarks, deep links and private URL parameters passed', flush=True)


def count_visible_screen_controls(page):
    return page.evaluate("""() => {
        const seen = new Set();
        const candidates = [
            ...document.querySelectorAll('[data-screen-control]'),
            ...document.querySelectorAll('button'),
        ];
        let count = 0;
        for (const el of candidates) {
            if (seen.has(el)) continue;
            seen.add(el);
            const isScreenCtrl = el.hasAttribute('data-screen-control') || /全屏|退出横屏/.test(
                `${el.textContent || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`
            );
            if (!isScreenCtrl) continue;
            if (el.hidden || el.closest('[hidden]')) continue;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none' || cs.opacity === '0') continue;
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) count += 1;
        }
        return count;
    }""")


def check(browser, base, mobile):
    context = browser.new_context(
        viewport=dict(width=360, height=640) if mobile else dict(width=1366, height=768),
        is_mobile=mobile, has_touch=mobile)
    if mobile:
        context.add_init_script("""
          if (screen.orientation?.lock) {
            const lock = screen.orientation.lock.bind(screen.orientation);
            screen.orientation.lock = mode => {
              window.requestedOrientation = mode;
              return lock(mode);
            };
          }
          if (screen.orientation?.unlock) {
            const unlock = screen.orientation.unlock.bind(screen.orientation);
            screen.orientation.unlock = () => {
              window.unlockedOrientation = true;
              return unlock();
            };
          }
        """)
    errors = []
    page = context.new_page()
    page.set_default_timeout(12000)
    page.on('pageerror', lambda e: errors.append((page.url, str(e))))
    page.on('response', lambda r: errors.append((r.url, r.status))
            if r.url.startswith(base) and r.status >= 400 else None)
    page.goto(base)
    work = os.getenv('CHECK_WORK')
    if mobile and not work:
        check_portal(page, base)
    elif not mobile and not work:
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        ys = page.locator('#games-grid .card').evaluate_all('els => els.map(e => Math.round(e.getBoundingClientRect().y))')
        assert len(ys) == 4 and max(ys) - min(ys) <= 2, f'Expected 4 cards in one row on desktop, got y={ys}'
    routes = page.locator('a.card-link').evaluate_all('links => links.map(a => a.href)')
    assert len(routes) == page.locator('.card:visible .save').count()
    assert routes and len(set(routes)) == len(routes) and all(url.startswith(base) for url in routes)
    if work:
        routes = [url for url in routes if url.endswith('/' + work + '/')]
        assert len(routes) == 1, f'Unknown work: {work}'
    entries = [entry for url in routes for entry in
               ([url, url + 'classic.html'] if '/games/' in url else [url])]
    for idx, url in enumerate(entries):
        if not idx and not work:
            page.locator('a.card-link').first.click()
            page.wait_for_url(url)
        else:
            page.goto(url)
        if mobile:
            page.set_viewport_size(dict(width=360, height=640))
        game = '/games/' in url
        classic = url.endswith('/classic.html')
        story = game and not classic
        name = url.removesuffix('classic.html').rstrip('/').split('/')[-1]

        # 1. Verify tiered initial state, strict single-entry control (== 1), and ZERO silent hijacking.
        prompt_bar = page.locator('[data-screen-prompt-bar]')
        toggle_btn = page.locator('[data-screen-toggle]')
        dismiss_btn = page.locator('[data-screen-dismiss]')
        page.wait_for_function("Boolean(document.documentElement.dataset.screenMode)", timeout=5000)
        mode = page.evaluate('document.documentElement.dataset.screenMode')
        if mobile and idx == 0:
            assert mode == 'prompt', (url, mode)
            assert prompt_bar.is_visible(), url
            assert toggle_btn.is_hidden(), url
            assert dismiss_btn.is_visible(), url
        else:
            # Desktop, mobile landscape, and subsequent works after session dismissal stay calm in idle.
            assert mode == 'idle', (url, mode)
            assert prompt_bar.is_hidden(), url
            assert toggle_btn.is_visible(), url
        assert count_visible_screen_controls(page) == 1, url
        assert not page.evaluate('!!document.fullscreenElement'), url
        if story:
            check_story(page, name, mobile)
        if mobile:
            assert page.evaluate('window.requestedOrientation') is None, name
            if classic:
                check_game_opening(page, name)
            elif not game:
                check_tool(page, name)
        if mobile and url.endswith('/star-core-arena/classic.html'):
            page.locator('#btn-start').tap()
            page.wait_for_timeout(150)
            assert not page.evaluate("document.documentElement.classList.contains('auto-landscape')"), 'star-core-arena must not silently CSS-rotate'
            assert count_visible_screen_controls(page) == 1, url
        else:
            page.keyboard.press('z')

        # 2. Normal gameplay taps/keys must NEVER hijack into fullscreen or orientation lock.
        assert not page.evaluate('!!document.fullscreenElement'), url
        if mobile:
            assert page.evaluate('window.requestedOrientation') is None, name

        # 3. Dismiss portrait prompt if shown (persists in sessionStorage), then verify explicit toggle enter & exit.
        if mode == 'prompt':
            dismiss_btn.tap()
            assert page.evaluate('document.documentElement.dataset.screenMode') == 'idle', url
            assert prompt_bar.is_hidden() and toggle_btn.is_visible(), url
            assert count_visible_screen_controls(page) == 1, url
        if mobile:
            toggle_btn.tap()
        else:
            toggle_btn.click()
        page.wait_for_function('!!document.fullscreenElement', timeout=3000)
        assert page.evaluate('document.documentElement.dataset.screenMode') == 'active', url
        assert '退出全屏' in toggle_btn.inner_text(), url
        assert toggle_btn.get_attribute('aria-pressed') == 'true', url
        assert count_visible_screen_controls(page) == 1, url
        if mobile:
            assert page.evaluate('window.requestedOrientation') == 'landscape', name
            toggle_btn.tap()
        else:
            toggle_btn.click()
        page.wait_for_function('!document.fullscreenElement', timeout=3000)
        assert page.evaluate('document.documentElement.dataset.screenMode') == 'idle', url
        assert count_visible_screen_controls(page) == 1, url
        if mobile:
            assert page.evaluate('window.unlockedOrientation') is True, name

        if mobile:
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), url
            page.set_viewport_size(dict(width=640, height=360))
            page.wait_for_timeout(120)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), url
            if story:
                visible_box(page, '#pause')
                visible_box(page, '#controls')
            else:
                check_landscape(page, name)
        if page.locator('meta[name="network-mode"][content="online"]').count() == 0:
            page.wait_for_function('!!navigator.serviceWorker.controller', timeout=10000)
            context.set_offline(True)
            try:
                response = page.reload()
                assert response.ok and response.from_service_worker, url
                page.wait_for_function("Boolean(document.documentElement.dataset.screenMode)", timeout=5000)
                if story:
                    page.locator('#start').click()
                    page.locator('#gameplay').wait_for()
                    page.locator('#pause').click()
                    page.locator('#return-home').click()
                    page.locator('a.classic').click()
                    page.wait_for_url(url + 'classic.html')
                    page.wait_for_function("Boolean(document.documentElement.dataset.screenMode)", timeout=5000)
                    assert count_visible_screen_controls(page) == 1
                    page.locator('a[href="./"]').first.click()
                    page.wait_for_url(url)
                    page.locator('#start').wait_for()
            finally:
                context.set_offline(False)
        print('mobile' if mobile else 'desktop', url, flush=True)
    if mobile:
        # Start a fresh page in landscape with cleared session: no portrait prompt should appear.
        page.evaluate("try { sessionStorage.clear(); } catch {}")
        # Start a fresh page in landscape. A tap would silently scroll a
        # concealed start button into view, masking a broken first screen.
        launchers = {
            'games/orbit-metro': '#om-starter-btn',
            'games/hexa-isle': '#hi-start-classic-btn',
            'games/apex-drift': '#btn-start',
            'games/star-core-arena': '#btn-start',
            'tools/pixel-lab': '#btn-welcome-sample',
            'tools/pdf-forge': '#btn-welcome-demo',
        }
        launches = [(route, 'classic.html' if route.startswith('games/') else '', button)
                    for route, button in launchers.items()]
        launches += [(route, '', '#start') for route in launchers if route.startswith('games/')]
        for route, entry, button in launches:
            if work and not route.endswith('/' + work):
                continue
            page.set_viewport_size(dict(width=844, height=390))
            page.goto(base + route + '/' + entry)
            assert page.evaluate('document.documentElement.dataset.screenMode') == 'idle', route
            assert page.locator('[data-screen-prompt-bar]').is_hidden(), route
            assert count_visible_screen_controls(page) == 1, route
            for width, height in [(844, 390), (640, 360)]:
                page.set_viewport_size(dict(width=width, height=height))
                page.locator(button).wait_for()
                box = visible_box(page, button)
                assert page.locator(button).evaluate('''(el, rect) => el.contains(
                    document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
                )''', box), (route, width, box)
        page.set_viewport_size(dict(width=390, height=780))
        if not work:
            check_preferences(page, base)
        check_restricted_browser(browser, routes)
    context.close()
    assert not errors, errors


if __name__ == '__main__':
    assert Path('index.html').is_file()
    with ThreadingHTTPServer(('127.0.0.1', 0), QuietHandler) as server, sync_playwright() as p:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'))
        if not os.getenv('CHECK_WORK'):
            check_missing_bookmarks(browser, f'http://127.0.0.1:{server.server_port}/')
            check_portal_workflows(browser, f'http://127.0.0.1:{server.server_port}/')
        for mobile in (True, False):
            check(browser, f'http://127.0.0.1:{server.server_port}/', mobile)
        browser.close()
        server.shutdown()
