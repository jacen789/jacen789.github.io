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
      localStorage.setItem('star_match_v1', JSON.stringify({bestScore: 227, bestStage: 3}));
      localStorage.setItem('planet_merge_v1', JSON.stringify({bestScore: 22, bestTier: 4}));
      localStorage.setItem('unit_calc_v1', JSON.stringify({tape: ['2+3=5']}));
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
    assert b'star_match_v1' in backup and b'unit_calc_v1' not in backup
    page.evaluate("localStorage.removeItem('star_match_v1'); localStorage.removeItem('planet_merge_v1'); localStorage.removeItem('star_core_arena_career_v1')")
    page.locator('#game-backup input').set_input_files({
        'name': 'records.json', 'mimeType': 'application/json',
        'buffer': download.value.path().read_bytes()})
    page.wait_for_function("JSON.parse(localStorage.getItem('planet_merge_v1'))?.bestScore === 22")
    assert page.evaluate("JSON.parse(localStorage.getItem('star_core_arena_career_v1')).heroExp['4']") == 50
    assert page.evaluate("JSON.parse(localStorage.getItem('star_match_v1')).bestStage") == 3
    assert '227' in page.locator('#stat-star-match').inner_text()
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
    elif name == 'unit-calc':
        page.locator('#calc-expr-input').fill('1+2')
        page.locator('.key-equals').tap()
        page.locator('#calc-expr-input').fill('ANS+2')
        page.locator('.key-equals').tap()
        assert page.locator('#calc-live-preview').inner_text() == '= 5'
        page.locator('#send-to-units').tap()
        assert page.locator('#unit-value-input').input_value() == '5'
        page.locator('#tab-calc').tap()
        page.locator('#tab-units').tap()
        page.locator('#unit-value-input').fill('1,2')
        assert page.locator('#unit-swap').is_disabled()
        assert page.locator('#pair-result').is_disabled()
        assert '逗号' in page.locator('#unit-hint-bar').inner_text()
        page.locator('#unit-value-input').fill('１．２５')
        assert '1250 m' in page.locator('#pair-result').inner_text().replace(',', '')
        page.locator('#unit-swap').tap()
        assert '1.25 km' in page.locator('#pair-result').inner_text()
        page.locator('#tab-calc').tap()
    elif name == 'qr-studio':
        page.locator('#proof').wait_for()
        page.locator('#url-input').fill('')
        page.wait_for_function("document.querySelector('#btn-export-svg').disabled")
        assert page.locator('#proof').is_hidden()
        page.locator('#url-input').fill('https://example.org/')
        page.wait_for_function("document.querySelector('#payload-preview').textContent.includes('example.org')")
        page.locator('.quick-proof .show-code').tap()
        assert page.locator('#showcase-code').is_visible()
        page.locator('#showcase button').tap()
        assert not page.evaluate("document.querySelector('#showcase').open")
        page.locator('#showcase').wait_for(state='hidden')
        page.locator('#proof-open').tap()
        with page.expect_download() as download:
            page.locator('#btn-export-svg').tap()
        assert '<svg' in download.value.path().read_text()
        page.locator('.mobile-pages button').first.tap()
        page.locator('[data-template="wifi"]').first.tap()
        page.locator('#wifi-ssid').fill('Example')
        assert page.locator('#btn-export-svg').is_disabled()
        page.locator('#wifi-pass').fill('example-test')
        assert 'example-test' not in page.locator('#payload-preview').inner_text()
        page.locator('#btn-toggle-wifi-pass').tap()
        assert 'example-test' in page.locator('#payload-preview').inner_text()
        assert 'example-test' not in page.evaluate("localStorage.getItem('qr_studio_v1')")
    elif name == 'text-forge':
        page.locator('#btn-diff-sample-contract').tap()
        before = page.locator('#diff-input-a').input_value()
        page.locator('#paper-mode').tap()
        assert page.locator('#paper-mode').get_attribute('aria-pressed') == 'false'
        assert page.locator('#diff-input-a').input_value() == before
        page.locator('#panel-diff .mobile-pages button').last.tap()
        page.locator('#diff-output > *').first.wait_for()
        page.locator('#diff-next').tap()
        assert page.locator('#diff-position').inner_text().startswith('1 / ')
        page.locator('#diff-prev').tap()
        assert page.locator('#diff-output .current-change').count() > 0
        total = page.locator('#diff-position').inner_text().split('/')[-1].strip()
        page.locator('#btn-diff-view-unified').tap()
        page.locator('#diff-only-changes').check()
        page.locator('#diff-next').tap()
        assert page.locator('#diff-position').inner_text() == '1 / ' + total
    elif name == 'mark-deck':
        page.locator('#md-editor').fill('# Test Title\n\n<script>window.__xss=1</script>\n\n---\n\n## Slide Two')
        page.wait_for_function("document.querySelector('#md-preview').textContent.includes('Test Title')")
        assert not page.evaluate('Boolean(window.__xss)')
        assert page.locator('#md-preview script').count() == 0
        assert page.locator('#btn-fullscreen').count() == 0
        page.locator('#tab-deck').tap()
        page.locator('#deck-pane').wait_for(state='visible')
        assert page.locator('#slide-counter').inner_text().startswith('1 / 2')
        assert count_visible_screen_controls(page) == 1
        page.locator('#btn-next-slide').tap()
        assert page.locator('#slide-counter').inner_text() == '2 / 2'
        page.locator('#tab-split').tap()
        page.locator('#deck-pane').wait_for(state='hidden')
        with page.expect_download() as download:
            page.locator('#btn-export-md').tap()
        assert '# Test Title' in download.value.path().read_text()
    elif name == 'chart-craft':
        page.locator('#chart-stage svg').wait_for()
        assert page.locator('#stats-body tr').count() >= 1
        page.locator('.type-pill[data-type="donut"]').tap()
        page.locator('#chart-stage svg path').first.wait_for()
        page.locator('.type-pill[data-type="line"]').tap()
        with page.expect_download() as download:
            page.locator('#btn-export-svg').tap()
        assert '<svg' in download.value.path().read_text()
    elif name == 'sound-craft':
        page.locator('#scope-canvas').wait_for(state='visible')
        page.locator('#btn-bpm-plus').tap()
        assert page.locator('#bpm-display').inner_text() == '121'
        page.locator('#tab-seq').tap()
        page.locator('#panel-seq').wait_for(state='visible')
        assert page.locator('#seq-grid .seq-pad').count() == 40
        with page.expect_download() as download:
            page.locator('#btn-seq-wav').tap()
        assert download.value.path().read_bytes()[:4] == b'RIFF'
        page.locator('#tab-synth').tap()
        page.locator('#panel-synth').wait_for(state='visible')
        assert page.locator('#piano-rail .piano-key').count() == 17
        page.locator('#tab-tuner').tap()
        page.locator('#panel-tuner').wait_for(state='visible')
        page.locator('#tab-metro').tap()
        page.locator('#panel-metro').wait_for(state='visible')
    elif name == 'focus-pulse':
        assert page.locator('#fp-clock').inner_text() == '25:00'
        page.locator('#fp-presets .ui-tab[data-preset="deep"]').tap()
        assert page.locator('#fp-clock').inner_text() == '50:00'
        page.locator('#fp-toggle-btn').tap()
        page.wait_for_timeout(120)
        page.locator('#fp-toggle-btn').tap()
        page.locator('#fp-task-input').fill('专注验证任务')
        page.locator('#fp-task-form button[type="submit"]').tap()
        assert '专注验证任务' in page.locator('#fp-task-list').inner_text()
    elif name == 'sketch-pad':
        page.locator('#sp-vector-canvas').wait_for(state='visible')
        page.locator('#sp-demo-btn').tap()
        page.locator('#sp-mode-tabs .ui-tab[data-mode="pixel"]').tap()
        page.locator('#sp-pixel-canvas').wait_for(state='visible')
        page.locator('#sp-pixel-tools').wait_for(state='visible')
        page.locator('#sp-mode-tabs .ui-tab[data-mode="vector"]').tap()
        page.locator('#sp-vector-canvas').wait_for(state='visible')
        with page.expect_download() as download:
            page.locator('#sp-export-svg').tap()
        assert '<svg' in download.value.path().read_text()
    assert not page.evaluate('!!document.fullscreenElement'), name


def visible_box(page, selector):
    box = page.locator(selector).bounding_box()
    assert box and box['x'] >= 0 and box['y'] >= 0, (selector, box)
    assert box['x'] + box['width'] <= page.viewport_size['width'] + 1, (selector, box)
    assert box['y'] + box['height'] <= page.viewport_size['height'] + 1, (selector, box)
    return box


def check_joystick(page, zone, knob):
    # Use actual touch sequences so pointer capture and browser cancellation run.
    bounds = visible_box(page, zone)
    x = bounds['x'] + bounds['width'] / 2
    y = bounds['y'] + bounds['height'] / 2
    first = dict(x=x + 22, y=y, id=1)
    second = dict(x=x - 22, y=y, id=2)
    handle = page.locator(knob)
    origin = handle.bounding_box()['x']
    session = page.context.new_cdp_session(page)
    try:
        for points in ([first], [first, second]):
            session.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=points))
            assert handle.bounding_box()['x'] > origin + 10, zone
        session.send('Input.dispatchTouchEvent', dict(type='touchCancel', touchPoints=[]))
        assert abs(handle.bounding_box()['x'] - origin) < 1, zone
    finally:
        session.detach()


def check_inventory_drag(page):
    def center(selector):
        box = page.locator(selector).first.bounding_box()
        return dict(x=box['x'] + box['width'] / 2, y=box['y'] + box['height'] / 2, id=1)

    session = page.context.new_cdp_session(page)

    def touch(kind, *points):
        session.send('Input.dispatchTouchEvent', dict(type=kind, touchPoints=list(points)))

    try:
        ghost = page.locator('#pf-drag-float')
        assert ghost.is_hidden()
        start = center('.pf-mod-cell')
        move = dict(start, x=start['x'] + 45)
        second = dict(center('.pf-bench-slot'), id=2)
        touch('touchStart', start)
        touch('touchMove', move)
        ghost.wait_for()
        touch('touchStart', move, second)
        touch('touchEnd', second)
        assert ghost.is_visible()
        assert not page.locator('.pf-bench-slot.has-item').count()
        touch('touchMove', center('.pf-bench-slot'))
        touch('touchEnd')
        page.locator('.pf-bench-slot.has-item').first.wait_for()
        assert ghost.is_hidden()
    finally:
        session.detach()


def check_landscape(page, name):
    if name == 'planet-merge':
        visible_box(page, '#pm-start')
        page.locator('#pm-start').tap()
        assert visible_box(page, '#pm-canvas')['height'] >= 300
        visible_box(page, '#pm-vaporize-btn')
    elif name == 'hexa-isle':
        assert visible_box(page, '#hi-canvas')['height'] >= 250
        visible_box(page, '#hi-rotate-btn')
        visible_box(page, '#hi-undo-btn')
    elif name == 'aegis-defense':
        assert visible_box(page, '#ad-canvas')['width'] >= 380
        visible_box(page, '#ad-wave-btn')
    elif name == 'orbit-metro':
        assert visible_box(page, '#om-canvas')['height'] >= 240
        visible_box(page, '#om-res-trains-btn')
    elif name == 'tactical-breach':
        assert visible_box(page, '#tb-canvas')['height'] >= 170
    elif name == 'unit-calc':
        visible_box(page, '.main-keypad')
    elif name == 'astra-blade':
        check_joystick(page, '#ab-joystick-zone', '#ab-joystick-knob')
        page.keyboard.press('p')
        assert page.locator('#ab-pause-overlay').is_visible()
        page.keyboard.press('p')
        assert page.locator('#ab-pause-overlay').is_hidden()
        page.evaluate("window.dispatchEvent(new Event('pagehide'))")
        assert '生命' in page.locator('#ab-pause-overlay h2').inner_text()
        page.locator('#ab-resume-btn').tap()
        assert page.locator('#ab-pause-overlay').is_hidden()
    elif name == 'abyss-dome':
        check_joystick(page, '#ad-joystick', '#ad-joystick-knob')
        for button in ('#ad-touch-toss', '#ad-touch-primary'):
            box = visible_box(page, button)
            assert box['y'] + box['height'] <= page.locator('.mobile-pages').bounding_box()['y']
    elif name == 'goldhand':
        visible_box(page, '#gh-play-btn')
        page.locator('#gh-hint-btn').tap()
        assert page.locator('#gh-target').inner_text().startswith(('差 ', '预计过关'))
        page.locator('#gh-play-btn').tap()
        page.wait_for_function("document.querySelector('#gh-hands-left').textContent === '3'")
    elif name == 'star-match':
        assert visible_box(page, '#sm-canvas')['width'] >= 240
        page.locator('#sm-hint-btn').tap()
        assert '方案 1/' in page.locator('#sm-tip').text_content()
    elif name == 'pack-forge':
        visible_box(page, '#pf-grid-stage')
        visible_box(page, '#pf-battle-btn')
        check_inventory_drag(page)
        page.locator('.pf-bench-slot.has-item').first.tap()
        page.locator('.pf-cell.is-target').first.tap()
        assert not page.locator('.pf-bench-slot.has-item').count()
        check_auto_battle(page)


def check_auto_battle(page):
    page.locator('#pf-battle-btn').click()
    assert page.locator('#pf-shop-console').is_hidden()
    assert page.locator('#pf-battle-result').is_hidden()
    assert page.locator('#pf-next-round-btn').is_hidden()
    page.locator('.pf-speed-btn[data-speed="2"]').click()
    page.locator('#pf-skip-battle-btn').click()
    assert page.locator('#pf-skip-battle-btn').is_hidden()
    assert '第 1 轮' in page.locator('#pf-result-title').inner_text()
    page.locator('#pf-next-round-btn').click()
    assert '第 2 轮' in page.locator('#pf-round-label').inner_text()
    assert page.locator('#pf-battle-console').is_hidden()
    assert page.locator('.pf-shop-price').count() == 5


def check_game_opening(page, name):
    if name == 'pack-forge':
        visible_box(page, '#pf-battle-btn')
        assert page.locator('#pf-battle-console').is_hidden()
        page.locator('#pf-forge-now-btn').tap()
        assert page.locator('#pf-forge-now-btn').is_hidden()
        # The last slot is always an expansion on round one.
        pouch = page.locator('.pf-shop-card').last
        pouch.locator('.pf-shop-lock-btn').tap()
        pouch.locator('.pf-shop-name').tap()
        assert page.locator('.pf-cell.is-target').count()
        page.locator('#pf-intel-btn').tap()
        assert page.locator('#pf-intel-dialog').is_visible()
        page.locator('#pf-intel-dialog form button').tap()
        page.locator('#pf-cancel-btn').tap()
        pouch.locator('.pf-shop-name').tap()
        page.locator('#pf-reroll-btn').tap()
        assert page.locator('#pf-cancel-btn').is_hidden()
        assert pouch.locator('.pf-shop-lock-btn.is-locked').count()
        gold = int(page.locator('#pf-gold-val').inner_text())
        pouch.locator('.pf-shop-price').tap()
        assert int(page.locator('#pf-gold-val').inner_text()) < gold
        assert int(page.locator('#pf-cargo-val').inner_text().split('/')[0]) > 20
        assert page.locator('.pf-shop-card.is-sold').count() == 1
    elif name == 'goldhand':
        page.locator('#gh-start-btn').tap()
    elif name == 'dice-forge':
        visible_box(page, '#df-start-btn')
        page.locator('#df-start-btn').tap()
        page.locator('#df-title-overlay').wait_for(state='hidden')
    elif name == 'hexa-isle':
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
    elif name == 'aegis-defense':
        page.locator('#ad-starter-btn').tap()
        assert page.locator('#ad-credits').inner_text() == '$30'
        assert '9台' in page.locator('#ad-wave-btn-sub').text_content()
        assert '侦察蜂×5' in page.locator('#ad-wave-btn').get_attribute('title')
        page.locator('#ad-wave-btn').tap()
        assert '1/20' in page.locator('#ad-wave-label').inner_text()
    elif name == 'tactical-breach':
        hint = page.locator('#tb-hint-btn')
        hint.tap()
        if '采纳移动' in hint.inner_text():
            hint.tap()
        assert '确认开火' in hint.inner_text()
        assert '3/3' in page.locator('#tb-ready-count').text_content()
        hint.tap()
        assert '2/3' in page.locator('#tb-ready-count').text_content()
        page.locator('#tb-end-turn-btn').tap()
        assert '确认跳过' in page.locator('#tb-end-turn-btn').inner_text()
        assert '2/3' in page.locator('#tb-ready-count').text_content()
    elif name == 'pulse-beat':
        page.locator('#btn-start').tap()
        page.locator('#lobby-overlay').wait_for(state='hidden')
        page.locator('.lane-pad[data-lane="0"]').tap()
    elif name == 'apex-drift':
        page.locator('#btn-start').tap()
        page.locator('#lobby-overlay').wait_for(state='hidden')
        page.locator('.drive-pad[data-action="right"]').tap()
    elif name == 'zen-orbit':
        page.locator('#orbit-canvas').wait_for(state='visible')
        page.locator('#btn-stages').tap()
        page.locator('#stage-overlay').wait_for(state='visible')
        page.locator('#btn-close-stages').tap()
        page.locator('#stage-overlay').wait_for(state='hidden')
    elif name == 'shadow-step':
        page.locator('#ss-canvas').wait_for(state='visible')
        page.locator('#ss-vaults-btn').tap()
        page.locator('#ss-vault-overlay').wait_for(state='visible')
        page.locator('#ss-close-vaults').tap()
        page.locator('#ss-vault-overlay').wait_for(state='hidden')
        page.locator('#ss-hint-btn').tap()
        page.locator('#ss-wait-btn').tap()
        assert page.locator('#ss-turns').inner_text().startswith('1 / ')
        page.locator('#ss-undo-btn').tap()
        assert page.locator('#ss-turns').inner_text().startswith('0 / ')
    elif name == 'prism-runner':
        page.locator('#pr-start-btn').wait_for(state='visible')
        page.locator('#pr-start-btn').tap()
        page.locator('#pr-title-overlay').wait_for(state='hidden')
        page.locator('#pr-flip-btn').tap()
        page.locator('#pr-dash-btn').tap()
        page.wait_for_timeout(140)
        page.locator('#pr-pause-btn').tap()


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
        if url.endswith('/orbit-survivor/'):
            page.locator('#sv-start-btn').tap(timeout=3000)
        elif url.endswith('/pack-forge/'):
            page.locator('.pf-shop-price').last.tap(timeout=3000)
            assert page.locator('.pf-shop-card.is-sold').count() == 1
        page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
        assert not errors, errors
    page.close()
    print('Restricted storage and legacy Canvas checks passed', flush=True)


def check_categories(page, base):
    def check_selection(route):
        active = page.locator(f'.category-filter[href="#{route}"][aria-current="true"]')
        active.wait_for()
        expected = int(active.locator('span').inner_text())
        assert int(page.locator('#count').inner_text()) == expected
        assert page.locator('.card:visible').count() == expected
        assert page.locator(f'.card:visible .work-tag[href="#{route}"]').count() == expected
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

    cards = page.locator('.card')
    assert cards.count() == int(page.locator('#count').inner_text())
    assert not page.locator('.card:not(:has(.work-tag))').count()
    missing = page.evaluate("""async () => {
      const { CATALOG } = await import('./portal/js/portal-categories.js');
      return Object.fromEntries(Object.entries(CATALOG).map(([kind, {categories, works}]) => {
        const used = new Set(Object.values(works).flat());
        return [kind, Object.keys(categories).filter(key => !used.has(key)).map(key => categories[key][0])];
      }));
    }""")
    for kind, labels in missing.items():
        toggle = page.locator(f'#group-{kind} .reserve-toggle')
        panel = page.locator(f'#{kind}-reservations')
        if not labels:
            assert not toggle.count() and not panel.count()
            continue
        assert panel.is_hidden()
        toggle.tap()
        assert panel.is_visible() and toggle.get_attribute('aria-expanded') == 'true'
        assert panel.locator('.reserve-slot strong').all_text_contents() == labels
        assert len(labels) == int(toggle.locator('span').inner_text())
        assert not panel.locator('a, button, article').count()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        toggle.tap()
        assert panel.is_hidden()

    page.locator('.category-filter[href="#games/strategy"]').tap()
    check_selection('games/strategy')
    page.locator('#pack-forge .work-tag[href="#games/autobattler"]').tap()
    check_selection('games/autobattler')
    page.reload()
    check_selection('games/autobattler')
    page.locator('#pack-forge .save').tap()
    page.locator('nav a[href="#saved"]').tap()
    page.locator('nav a[href="#saved"][aria-current]').wait_for()
    assert page.locator('.card:visible').count() == 1
    page.locator('#pack-forge .save').tap()
    page.locator('.empty').wait_for()

    page.locator('nav a[href="#tools"]').tap()
    page.locator('.views button').last.tap()
    page.locator('.category-filter[href="#tools/image"]').tap()
    check_selection('tools/image')
    page.locator('.views button').first.tap()
    page.goto(base + '#games/unknown')
    page.locator('#group-games .category-filter[data-category=""][aria-current]').wait_for()
    assert page.locator('.card:visible').count() == page.locator('#group-games .card').count()
    page.locator('.category-filter[href="#games/management"]').tap()
    check_selection('games/management')
    assert page.locator('#orbit-metro').is_visible()
    page.locator('#orbit-metro [data-detail]').tap()
    page.locator('#orbitmetro-info').wait_for()
    page.locator('#orbitmetro-info button').first.tap()
    page.goto(base + 'archive.html#tools/privacy')
    page.wait_for_url(base + 'index.html#tools/privacy')
    check_selection('tools/privacy')
    assert page.locator('#pixel-lab').is_visible()
    page.goto(base)
    assert page.locator('#daily-tour').is_visible()
    assert page.locator('#daily-tour-pips .daily-pip').count() == 16
    assert page.locator('#daily-tour-next').get_attribute('href')
    page.locator('#palette-open').tap()
    page.locator('#portal-palette').wait_for(state='visible')
    page.locator('#palette-input').fill('暗影')
    assert '暗影潜行' in page.locator('#palette-list').inner_text()
    page.locator('#portal-palette form button').tap()
    page.locator('#portal-palette').wait_for(state='hidden')
    print('Unified categories, reservations, favorites, daily tour, palette and old bookmarks passed', flush=True)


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
        check_categories(page, base)
    routes = page.locator('a.card-link').evaluate_all('links => links.map(a => a.href)')
    assert len(routes) == page.locator('.card:visible .save').count()
    assert routes and len(set(routes)) == len(routes) and all(url.startswith(base) for url in routes)
    if work:
        routes = [url for url in routes if url.endswith('/' + work + '/')]
        assert len(routes) == 1, f'Unknown work: {work}'
    for idx, url in enumerate(routes):
        if not idx and not work:
            page.locator('a.card-link').first.click()
            page.wait_for_url(url)
        else:
            page.goto(url)
        if mobile:
            page.set_viewport_size(dict(width=360, height=640))
        game = '/games/' in url
        name = url.rstrip('/').split('/')[-1]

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
        if mobile:
            assert page.evaluate('window.requestedOrientation') is None, name
            if game:
                check_game_opening(page, name)
            else:
                check_tool(page, name)
        if not mobile and url.endswith('/pack-forge/'):
            page.locator('.pf-shop-price').last.click()
            assert page.locator('.pf-shop-card.is-sold').count() == 1
            check_auto_battle(page)
        if mobile and url.endswith('/orbit-survivor/'):
            page.locator('#sv-start-btn').tap()
        elif mobile and url.endswith('/star-core-arena/'):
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

        # 4. Special single-entry verification for mark-deck slide mode fullscreen delegation.
        if name == 'mark-deck':
            assert page.locator('#btn-fullscreen').count() == 0
            (page.locator('#tab-deck').tap() if mobile else page.locator('#tab-deck').click())
            page.locator('#deck-pane').wait_for(state='visible')
            assert '全屏放映' in toggle_btn.inner_text(), url
            assert count_visible_screen_controls(page) == 1, url
            (toggle_btn.tap() if mobile else toggle_btn.click())
            page.wait_for_function("document.fullscreenElement === document.getElementById('deck-pane')", timeout=3000)
            assert '退出放映' in toggle_btn.inner_text(), url
            assert count_visible_screen_controls(page) == 1, url
            (toggle_btn.tap() if mobile else toggle_btn.click())
            page.wait_for_function('!document.fullscreenElement', timeout=3000)
            assert count_visible_screen_controls(page) == 1, url
            (page.locator('#tab-split').tap() if mobile else page.locator('#tab-split').click())

        if mobile:
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), url
            page.set_viewport_size(dict(width=640, height=360))
            page.wait_for_timeout(120)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), url
            check_landscape(page, name)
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
        # Start a fresh page in landscape with cleared session: no portrait prompt should appear.
        page.evaluate("try { sessionStorage.clear(); } catch {}")
        # Start a fresh page in landscape. A tap would silently scroll a
        # concealed start button into view, masking a broken first screen.
        launchers = {
            'games/aegis-defense': '#ad-starter-btn',
            'games/orbit-metro': '#om-starter-btn',
            'games/hexa-isle': '#hi-start-classic-btn',
            'games/orbit-survivor': '#sv-start-btn',
            'games/planet-merge': '#pm-start',
            'games/prism-runner': '#pr-start-btn',
            'games/star-core-arena': '#btn-start',
            'tools/pixel-lab': '#btn-welcome-sample',
            'tools/pdf-forge': '#btn-welcome-demo',
        }
        for route, button in launchers.items():
            if work and not route.endswith('/' + work):
                continue
            page.set_viewport_size(dict(width=844, height=390))
            page.goto(base + route + '/')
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
        for mobile in (True, False):
            check(browser, f'http://127.0.0.1:{server.server_port}/', mobile)
        browser.close()
        server.shutdown()
