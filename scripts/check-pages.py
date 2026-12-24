"""Run from the repository root with Python Playwright and Chromium installed."""
import os
import re
import shutil
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Event, Thread

from playwright.sync_api import sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


GAME = 'games/star-core-arena/'
APP = 'window.__STAR_CORE_ARENA__'
GATE = '[data-landscape-only]'
TOGGLE = '[data-screen-toggle]'


def resize(page, width, height):
    page.set_viewport_size(dict(width=width, height=height))
    page.wait_for_function('innerWidth === ' + str(width))
    page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), page.url


def track_failures(page):
    errors = []
    page.on('pageerror', lambda exc: errors.append((page.url, str(exc))))
    page.on('response', lambda r: errors.append((r.url, r.status)) if r.status >= 400 else None)
    return errors


def press(page, selector, touch):
    control = page.locator(selector)
    if touch:
        control.tap()
    else:
        control.click()


def visible_box(page, selector):
    box = page.locator(selector).bounding_box()
    assert box and box['x'] >= 0 and box['y'] >= 0, (selector, box)
    assert box['x'] + box['width'] <= page.viewport_size['width'] + 1, (selector, box)
    assert box['y'] + box['height'] <= page.viewport_size['height'] + 1, (selector, box)
    return box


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


def check_hit(page, selector):
    # A click alone can scroll an unreachable control into view.
    box = visible_box(page, selector)
    assert page.locator(selector).evaluate('''el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }'''), (selector, box, page.viewport_size)


def check_gate(page, cold=True):
    page.locator(GATE + '[open]').wait_for()
    assert page.evaluate("screenMode.blocked && document.querySelector('[data-screen-stage]').inert")
    assert page.evaluate("document.documentElement.dataset.screenMode === 'blocked'")
    assert count_visible_screen_controls(page) <= 1
    if page.locator(TOGGLE).is_visible():
        check_hit(page, GATE + ' ' + TOGGLE)
    check_hit(page, GATE + ' a')
    for key in ['Escape', 'p', 'r', 'j']:
        page.keyboard.press(key)
    assert page.locator(GATE).is_visible()
    if cold:
        assert not page.evaluate('!!' + APP)


def check_positioning(page, touch, contest=False):
    # Use the actual camera and projected targets to drag from the river
    # to the bank, or from outside the lair onto the centre stone.
    x, y, tx, ty, original = page.evaluate("""() => {
        const d = window.__STAR_CORE_ARENA__.practice;
        const target = d.world.mechs[1];
        const r = d.renderer;
        const b = d.canvas.getBoundingClientRect();
        const icon = r.targets.find(t => t.actor === target);
        const pit = d.camp && r.targets.find(t => t.actor === d.camp);
        const sx = b.width / r.logicalW, sy = b.height / r.logicalH;
        const x = b.x + icon.x * sx, y = b.y + icon.y * sy;
        return [x, y, pit ? b.x + pit.x * sx : x - 274 * sx * r.camera.camZoom,
                pit ? b.y + pit.y * sy : y, target.x];
    }""")
    cdp = page.context.new_cdp_session(page) if touch else None

    def drag(cancel):
        if touch:
            for action, px, py in [('touchStart', x, y), ('touchMove', tx, ty)]:
                cdp.send('Input.dispatchTouchEvent', {'type': action, 'touchPoints': [{'x': px, 'y': py}]})
        else:
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(tx, ty, steps=4)
        page.wait_for_function(APP + '.practice.drag?.moved')
        assert ('圈内' if contest else '岸上') in page.locator('#practice-help').inner_text()
        assert page.evaluate(APP + '.practice.world.simTime') == 0
        if touch:
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchCancel' if cancel else 'touchEnd', 'touchPoints': []})
        else:
            if cancel:
                page.keyboard.press('Escape')
            page.mouse.up()
        page.wait_for_function('!' + APP + '.practice.drag')
        return page.evaluate(APP + '.practice.world.mechs[1].x')

    assert drag(True) == original
    at = drag(False)
    if cdp:
        cdp.detach()
    if contest:
        assert abs(at - page.evaluate(APP + '.practice.camp.x')) < 4
        return
    assert at < original - 260
    press(page, '#btn-skill-1', touch)
    page.wait_for_function(APP + '.practice.world.simTime > .3')
    assert page.evaluate(APP + '.practice.world.mechs[1].x') < at - 100
    assert not page.evaluate(APP + '.practice.world.getLocalMech().waterPushes')
    press(page, '#practice-reset', touch)


def control_positions(page, touch):
    controls = ['#game-canvas', '#minimap-space', '#hud-hero-bar', '#btn-attack',
                '#btn-skill-1', '#btn-skill-2', '#btn-recover', '#btn-phase']
    if touch:
        controls.append('#joy-idle-guide')
    return {name: visible_box(page, name) for name in controls}


def check_body_block(page, touch):
    # Line up the defender exactly east, then move and cast through real controls.
    x, y, gap = page.evaluate("""async () => {
        const w = window.__STAR_CORE_ARENA__.practice.world;
        const [pilot, defender] = w.mechs;
        const { placePracticeTarget } = await import('./js/engine/practice.js');
        const { BEAST_SPACING } = await import('./js/core/constants.js');
        placePracticeTarget(w, defender, pilot.x + 160, pilot.y);
        return [defender.x, defender.y, BEAST_SPACING];
    }""")
    page.keyboard.down('d')
    try:
        page.wait_for_function(APP + '.practice.world.simTime > .95')
        points = page.evaluate(APP + '.practice.world.mechs.slice(0, 2).map(m => [m.x, m.y])')
        assert points[1] == [x, y] and abs(points[0][1] - y) < .01
        assert abs(x - points[0][0] - gap) < .01, points
        assert '斜走' in page.locator('#practice-help').inner_text()
    finally:
        page.keyboard.up('d')
    page.wait_for_function("!document.querySelector('#practice-help').innerText.includes('斜走')")
    press(page, '#btn-skill-2', touch)
    press(page, '#btn-skill-1', touch)
    page.wait_for_function(APP + '.practice.world.getLocalMech().featHits > 0')
    assert page.evaluate(APP + '.practice.world.getLocalMech().x') > x
    assert '一鼓击中' in page.locator('#practice-help').inner_text()
    press(page, '#practice-reset', touch)


def check_practice(page, touch):
    press(page, 'button.hero-card[data-hero-idx="6"]', touch)
    saved = page.evaluate('JSON.stringify(localStorage)')
    press(page, '#try-skill', touch)
    page.locator('#practice').wait_for()
    page.wait_for_function(APP + '?.practice?.world?.getLocalMech().heroIdx === 6')
    assert count_visible_screen_controls(page) == 1
    positions = control_positions(page, touch)
    if touch:
        size = page.viewport_size
        check_drag_cancel(page)
        resize(page, size['width'], size['height'])
    check_positioning(page, touch)
    check_body_block(page, touch)
    press(page, '#btn-skill-2', touch)
    page.wait_for_function(APP + '.practice.world.getLocalMech().skillCooldowns[1] > 0')
    page.wait_for_function(APP + '.practice.world.getLocalMech().waterPushes === 1')
    page.keyboard.down('q')
    page.wait_for_function(APP + '.practice.renderer._skillAim?.slot === 0')
    resize(page, 390, 844)
    check_gate(page, False)
    page.keyboard.up('q')
    assert not page.evaluate(APP + '.practice.renderer._skillAim')
    resize(page, 844, 390)
    assert page.locator('#practice').is_visible()
    press(page, '#practice-reset', touch)
    press(page, '#practice-scene', touch)
    page.wait_for_function(APP + '.practice.tower?.hp < ' + APP + '.practice.tower?.maxHp')
    assert '破甲' in page.locator('#practice-help').inner_text()
    assert page.evaluate(APP + '.world.mechs.length === 2')
    press(page, '#practice-scene', touch)
    page.wait_for_function(APP + '.practice.camp?.alive')
    assert page.locator('#hud-tier-badge').inner_text() == '1级'
    origin = page.evaluate('[{0}.world.getLocalMech().x, {0}.world.getLocalMech().y]'.format(APP))
    page.keyboard.down('j')
    page.wait_for_function(APP + '.world.getLocalMech().blueBuffTimer > 0', timeout=32000)
    page.keyboard.up('j')
    assert page.locator('#hud-tier-badge').inner_text() == '2级'
    assert page.locator('#hud-length').inner_text() == '1/6'
    assert page.evaluate(APP + '.practice.camp.dropTime === 0')
    assert origin == page.evaluate('[{0}.world.getLocalMech().x, {0}.world.getLocalMech().y]'.format(APP))
    assert '回气加快' in page.locator('#practice-help').inner_text()
    press(page, '#practice-reset', touch)
    assert page.locator('#hud-tier-badge').inner_text() == '1级'
    press(page, '#practice-scene', touch)
    assert page.locator('#practice-title').inner_text() == '夺牙试招'
    page.keyboard.down('j')
    page.wait_for_function(APP + '.practice.camp.dropTime > 0')
    page.keyboard.up('j')
    page.wait_for_function(APP + '.practice.camp.dropTime < 10.5')
    assert page.evaluate('!' + APP + '.world.getLocalMech().overlordBuffTimer')
    page.keyboard.down('w')
    page.keyboard.down('d')
    page.wait_for_function(APP + '.world.getLocalMech().overlordBuffTimer > 0')
    page.keyboard.up('w')
    page.keyboard.up('d')
    assert page.evaluate(APP + '.practice.camp.dropTime === 0')
    assert '持牙' in page.locator('#practice-help').inner_text()
    press(page, '#practice-reset', touch)
    assert page.evaluate('!' + APP + '.world.getLocalMech().overlordBuffTimer')
    # Drag the enemy into the pit. The same last hit from outside should
    # lose the fang when we choose not to step into the circle.
    check_positioning(page, touch, contest=True)
    page.keyboard.down('j')
    page.wait_for_function(APP + '.practice.camp.dropTime > 0')
    page.keyboard.up('j')
    page.wait_for_function(APP + '.world.mechs[1].overlordBuffTimer > 0')
    assert '对手夺牙' in page.locator('#practice-help').inner_text()
    assert page.evaluate('!' + APP + '.world.getLocalMech().overlordBuffTimer')
    press(page, '#practice-scene', touch)
    assert page.locator('#practice-title').inner_text() == '弱水试招'
    press(page, '#practice-close', touch)
    page.locator('#practice').wait_for(state='hidden')
    assert saved == page.evaluate('JSON.stringify(localStorage)'), 'Practice changed persistent progress'
    return positions


def check_fullscreen(page, touch):
    assert not page.evaluate('!!document.fullscreenElement || !!window.screenRequests')
    assert count_visible_screen_controls(page) == 1
    press(page, TOGGLE, touch)
    page.wait_for_function("!!document.fullscreenElement && document.documentElement.dataset.screenMode === 'active'")
    toggle = page.locator(TOGGLE)
    assert '退出全屏' in toggle.inner_text()
    assert toggle.get_attribute('aria-pressed') == 'true'
    assert count_visible_screen_controls(page) == 1
    assert page.evaluate('screenRequests === 1')
    if touch:
        assert page.evaluate("requestedOrientation === 'landscape'")
    press(page, TOGGLE, touch)
    page.wait_for_function("!document.fullscreenElement && document.documentElement.dataset.screenMode === 'idle'")
    assert count_visible_screen_controls(page) == 1
    assert toggle.get_attribute('aria-pressed') == 'false'
    if touch:
        assert page.evaluate('window.unlockedOrientation === true')


def check_landscape_hud(page, *, auto):
    """Keep combat clear during manual play and when the AI controls appear."""
    for width, height in [(480, 320), (568, 320), (640, 360), (844, 390)]:
        resize(page, width, height)
        for selector in ['#hud-strip', '#btn-pause', '#btn-recover', '#btn-skill-1',
                         *(['#btn-ai-stance', '#btn-ai-takeover'] if auto else ['#assist-hint'])]:
            check_hit(page, selector)
            box = visible_box(page, selector)
            assert min(box['width'], box['height']) >= 44, (selector, box)
        assert page.evaluate("""() => {
            const box = s => document.querySelector(s).getBoundingClientRect();
            const score = box('#hud-strip'), controls = box('.top-actions');
            const dock = box('.battle-dock'), map = box('#minimap-space');
            const r = window.__STAR_CORE_ARENA__.renderer, m = r.minimapRect;
            return score.bottom <= 48 && controls.bottom <= 48 && dock.top >= innerHeight - 48
                && score.left >= map.right && score.right <= controls.left
                && dock.right <= box('#btn-recover').left && dock.left >= box('#joy-idle-guide').right
                && Math.abs(m.x * innerWidth / r.logicalW - map.left) < 1
                && Math.abs(m.w * innerWidth / r.logicalW - map.width) < 1
                && ['#hud-clock', '#hud-team-score', '#hud-hp-text', '.hud-base-val'].every(s => {
                    const el = document.querySelector(s);
                    return el.clientWidth && el.scrollWidth <= el.clientWidth + 1;
                });
        }"""), (page.viewport_size, auto)


def check_ai_controls(page):
    page.locator('#btn-ai').tap()
    page.wait_for_function(APP + '.world.aiEnabled')
    check_landscape_hud(page, auto=True)
    stance = page.evaluate(APP + '.world.aiStance')
    page.locator('#btn-ai-stance').tap()
    assert stance != page.evaluate(APP + '.world.aiStance')
    page.locator('#btn-ai-takeover').tap()
    page.wait_for_function('!' + APP + '.world.aiEnabled')
    page.locator('#hud-strip').tap()
    visible_box(page, '#hud-score')
    page.locator('#btn-lb-toggle').tap()
    page.locator('#arena-leaderboard').wait_for(state='hidden')


def check_drag_cancel(page):
    resize(page, 568, 320)
    session = page.context.new_cdp_session(page)

    def center(selector):
        box = visible_box(page, selector)
        return {'x': box['x'] + box['width'] / 2, 'y': box['y'] + box['height'] / 2}

    def drag(event, *points):
        session.send('Input.dispatchTouchEvent', {'type': event, 'touchPoints': list(points)})

    start = center('#btn-skill-2')
    hp = visible_box(page, '#hud-hero-bar')
    drag('touchStart', start)
    page.wait_for_function(APP + '.renderer._skillAim?.slot === 1')
    drag('touchMove', {'x': start['x'] - 31, 'y': start['y'] - 31})
    page.wait_for_function(APP + '.renderer._skillAim?.manual')
    assert not page.evaluate(APP + '.renderer._skillAim.cancelled')
    assert visible_box(page, '#hud-hero-bar') == hp
    drag('touchMove', center('#skill-cancel-zone'))
    page.wait_for_function(APP + '.renderer._skillAim?.cancelled')
    drag('touchEnd')
    session.detach()
    page.wait_for_function('!' + APP + '.renderer._skillAim')
    assert page.evaluate(APP + '.world.getLocalMech().skillCooldowns[1] <= 0')


def check_hud_insets(page):
    # Moving browser chrome can change only the insets, with no window resize.
    session = page.context.new_cdp_session(page)
    session.send('DOM.enable')
    session.send('CSS.enable')
    for top, bottom in [(0, 21), (13, 21), (0, 0)]:
        session.send('Emulation.setSafeAreaInsetsOverride', {'insets': {'top': top, 'bottom': bottom}})
        page.wait_for_function("""([top, bottom]) => {
            const r = window.__STAR_CORE_ARENA__.renderer, layout = window.__STAR_CORE_ARENA__._hudLayout;
            const y = innerHeight / r.logicalH;
            const map = document.querySelector('#minimap-space').getBoundingClientRect();
            const dock = document.querySelector('.battle-dock').getBoundingClientRect();
            const cancel = document.querySelector('#skill-cancel-zone').getBoundingClientRect();
            return map.top >= top && dock.bottom <= innerHeight - bottom
                && Math.abs(r.minimapRect.y * y - map.top) < 1
                && Math.abs(layout.cancel.y * y - cancel.top) < 1
                && layout.bounds.some(b => Math.abs(b.y * y - dock.top) < 1 && Math.abs(b.h * y - dock.height) < 1);
        }""", arg=[top, bottom])
    session.detach()


def check_match(page, touch, training=None):
    press(page, '#btn-start', touch)
    page.wait_for_function(APP + ".world.state === 'playing'")
    assert page.locator('.practice-only:visible').count() == 0
    if training:
        for name, rect in control_positions(page, touch).items():
            assert all(abs(v - training[name][k]) < 1 for k, v in rect.items()), (name, rect, training[name])
        assert page.locator('#hud-length').inner_text() == '0/4'
    assert not page.evaluate('!!window.requestedOrientation || !!document.fullscreenElement')
    assert not page.evaluate("document.documentElement.classList.contains('auto-landscape')")
    page.keyboard.down('w')
    page.wait_for_function(APP + '.world.simTime > .2')
    page.keyboard.down('e')
    page.wait_for_function(APP + '.renderer._skillAim?.slot === 1')
    resize(page, 360, 640)
    check_gate(page, False)
    page.keyboard.up('w')
    page.keyboard.up('e')
    assert page.evaluate(APP + ".world.state === 'paused'")
    t = page.evaluate(APP + '.world.simTime')
    assert not page.evaluate(APP + '.renderer._skillAim')
    resize(page, 560, 560)
    check_gate(page, False)
    resize(page, 844, 390)
    page.locator('#btn-resume').wait_for()
    assert t == page.evaluate(APP + '.world.simTime')
    press(page, '#btn-resume', touch)
    # Assisted play waits for fresh input after resuming. A released key cannot restart it.
    page.wait_for_function(APP + ".world.state === 'playing' && " + APP + '.world.awaitingPilot')
    assert t == page.evaluate(APP + '.world.simTime')
    # Measure while the match awaits input. A live fight can kill the pilot
    # between viewports and correctly hide the follow button until respawn.
    check_fullscreen(page, touch)
    if touch:
        check_hud_insets(page)
        check_landscape_hud(page, auto=False)
        check_drag_cancel(page)
        assert t == page.evaluate(APP + '.world.simTime')
    page.keyboard.down('w')
    page.wait_for_function(APP + '.world.simTime > ' + str(t + .12))
    page.keyboard.up('w')
    assert page.evaluate(APP + '.world.getLocalMech().skillCooldowns[1] <= 0')
    if touch:
        check_ai_controls(page)


def check_invite_layout(page, url):
    # Render a host invitation without opening a public room. The browser
    # denies both clipboard methods so both manual copy paths are exercised.
    code = 'KUNLUN1912345678'
    link = url + '#room=' + code
    resize(page, 480, 320)
    page.evaluate("""([code, link]) => {
        const room = window.__STAR_CORE_ARENA__.multiplayer;
        room.code = code;
        room.lobby.showInvite(code, link);
        room.status('好友未能直连。房间号不变，可让好友换网络后重试。', true);
        Object.defineProperty(navigator, 'clipboard', { value: undefined });
        document.execCommand = () => false;
    }""", [code, link])
    field = page.locator('#duel-link')
    assert not field.is_visible()
    visible_box(page, '#duel-qr svg')
    for action, value in [('#duel-copy', link), ('#duel-copy-code', code), ('#duel-copy', link)]:
        page.locator(action).click()
        assert field.is_visible() and field.input_value() == value
        assert field.evaluate('e => e.selectionStart === 0 && e.selectionEnd === e.value.length')


def check_offline(context, page, url):
    page.wait_for_function('!!navigator.serviceWorker.controller', timeout=35000)
    context.set_offline(True)
    try:
        response = page.reload()
        assert response.ok and response.from_service_worker
        page.wait_for_function(APP + '?.lobby')
        assert count_visible_screen_controls(page) == 1
        page.goto(url + 'classic.html?demo=1#lobby')
        page.wait_for_url(url + '?demo=1#lobby')
        page.wait_for_function(APP + '?.world.simTime > .1')
        assert page.evaluate(APP + '.world.aiEnabled')
        resize(page, 360, 640)
        page.reload()
        check_gate(page)
        page.goto(url + 'classic.html?via=link#room=AB12')
        page.wait_for_url(url + '?via=link#room=AB12')
        check_gate(page)
        resize(page, 844, 390)
        page.locator('#duel-room').wait_for()
        assert page.locator('#duel-room').input_value() == 'AB12'
        assert not page.evaluate(APP + '.multiplayer.connected')
        check_invite_layout(page, url)
    finally:
        context.set_offline(False)


def check(browser, base, touch):
    context = browser.new_context(viewport=dict(width=360, height=640) if touch else dict(width=1366, height=768),
                                  is_mobile=touch, has_touch=touch)
    context.add_init_script("""
        const request = Element.prototype.requestFullscreen;
        window.screenRequests = 0;
        Element.prototype.requestFullscreen = function(...args) {
          window.screenRequests++;
          return request.apply(this, args);
        };
        // The headless display has no rotation sensor. Record explicit requests.
        screen.orientation.lock = async mode => { window.requestedOrientation = mode; };
        screen.orientation.unlock = () => { window.unlockedOrientation = true; };
    """)
    page = context.new_page()
    page.set_default_timeout(12000)
    errors = track_failures(page)
    page.goto(base)
    url = base + GAME
    assert page.locator('a.card-link').evaluate_all('links => links.map(a => a.href)') == [url]
    press(page, 'a.card-link', touch)
    page.wait_for_url(url)
    if touch:
        check_gate(page)
        assert page.evaluate('screenRequests === 0 && !window.requestedOrientation')
        resize(page, 844, 390)
    page.wait_for_function(APP + '?.lobby')
    for size in [(480, 320), (568, 320), (844, 390), (640, 360)] if touch else [(1366, 768)]:
        resize(page, *size)
        for selector in ['#btn-start', '#try-skill', '#btn-multiplayer', TOGGLE]:
            check_hit(page, selector)
        assert page.locator('.hero-card').evaluate_all("""cards => cards.length === 10 && cards.every(card => {
            const r = card.getBoundingClientRect();
            return r.width >= 44 && r.height >= 44 && r.bottom <= document.querySelector('.moba-footer').getBoundingClientRect().top
                && card.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        })"""), size
        assert count_visible_screen_controls(page) == 1
    training = check_practice(page, touch)
    resize(page, *((640, 360) if touch else (1366, 768)))
    check_match(page, touch, training)
    check_offline(context, page, url)
    assert not errors, errors
    context.close()
    print('PASS', 'touch' if touch else 'desktop', 'practice, play, rotation, fullscreen, offline and invitations', flush=True)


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
    page.goto(base + GAME)
    page.evaluate("""
      localStorage.setItem('unrelated_data', 'private');
      localStorage.setItem('star_core_arena_best_kills', '7');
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
    assert set(json.loads(backup)['records']) == {'star_core_arena_career_v1', 'star_core_arena_best_kills'}
    assert b'private' not in backup
    page.evaluate("""localStorage.removeItem('star_core_arena_career_v1');
                    localStorage.setItem('star_core_arena_best_kills', '11')""")
    page.locator('#game-backup input[type=file]').set_input_files({
        'name': 'records.json', 'mimeType': 'application/json', 'buffer': backup})
    page.wait_for_function("JSON.parse(localStorage.getItem('star_core_arena_career_v1'))?.heroExp['4'] === 50")
    assert page.evaluate("localStorage.getItem('star_core_arena_best_kills')") == '11'
    assert page.evaluate("localStorage.getItem('unrelated_data')") == 'private'
    assert '3 场' in page.locator('#stat-star-core-arena').text_content()
    page.locator('#wake-play').uncheck()
    page.goto(base + GAME)
    page.locator('#btn-start').tap()
    page.wait_for_timeout(200)
    assert page.evaluate('locks') == 0
    page.goto(base + '#game-backup')
    page.locator('#wake-play').check()
    page.goto(base + GAME)
    page.locator('#btn-start').tap()
    page.wait_for_function('locks === 1')
    page.locator('#btn-pause').tap()
    page.wait_for_function('locks === 0')
    page.locator('#btn-resume').tap()
    page.wait_for_function('locks === 1')
    resize(page, 360, 640)
    page.wait_for_function('locks === 0')
    assert not page.evaluate('!!document.fullscreenElement')
    print('PASS backup, restore, record isolation and wake preference', flush=True)


def check_restricted_browser(browser, base):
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
        Object.defineProperty(document, 'fullscreenEnabled', { value: false });
        screen.orientation.lock = undefined;
    """)
    errors = track_failures(page)
    page.goto(base)
    page.locator('#backup-open').tap()
    page.locator('#backup-save').tap()
    assert '浏览器存储权限' in page.locator('#game-backup p[role=status]').inner_text()
    page.goto(base + GAME)
    check_gate(page)
    assert count_visible_screen_controls(page) == 0
    resize(page, 640, 360)
    page.locator('#btn-start').tap()
    page.keyboard.down('w')
    page.wait_for_function(APP + '.world.simTime > .2')
    page.keyboard.up('w')
    assert not errors, errors
    page.close()
    print('PASS restricted storage, no screen API and legacy Canvas', flush=True)


def check_updating_game(browser):
    # Serve the real offline package under a previous cache name, then hold
    # one response in the next install. Neither link may await that request.
    published, blocked, finish = Event(), Event(), Event()
    worker = Path(GAME + 'sw.js').read_text()
    previous = re.sub(r'(\$\{CACHE_PREFIX\}v)\d+', r'\g<1>0', worker).encode()

    class Upgrading(QuietHandler):
        def do_GET(self):
            if self.path == '/' + GAME + 'sw.js' and not published.is_set():
                self.send_response(200)
                self.send_header('Content-Type', 'text/javascript')
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                self.wfile.write(previous)
                return
            if self.path == '/' + GAME + 'art/valley.webp' and published.is_set():
                blocked.set()
                if not finish.wait(60):
                    return self.send_error(504)
            super().do_GET()

    with ThreadingHTTPServer(('127.0.0.1', 0), Upgrading) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}/'
        url = base + GAME
        ctx = browser.new_context(viewport=dict(width=844, height=390), has_touch=True)
        page = ctx.new_page()
        errors = track_failures(page)
        try:
            page.goto(url)
            page.wait_for_function('!!navigator.serviceWorker.controller', timeout=35000)
            old_cache = GAME.split('/')[1] + '-v0'
            assert old_cache in page.evaluate('caches.keys()')
            published.set()
            page.goto(base)
            assert blocked.wait(12), 'The portal did not start a background update'
            page.locator('.card-link').tap()
            page.wait_for_url(url, wait_until='commit', timeout=5000)
            page.wait_for_function(APP + '?.lobby')
            page.evaluate('window.firstController = navigator.serviceWorker.controller')
            other = ctx.new_page()
            other_errors = track_failures(other)
            other.goto(base)
            other.locator('.demo').click()
            other.wait_for_url(url + '?demo=1', wait_until='commit', timeout=5000)
            other.wait_for_function(APP + '?.world.aiEnabled')
            other.goto(base)
            other.evaluate('async url => { window.release = await navigator.serviceWorker.getRegistration(url); }', url)
            finish.set()
            # Installing a new package must not switch modules under a live page.
            other.wait_for_function("window.release.waiting?.state === 'installed'")
            assert page.evaluate('window.firstController === navigator.serviceWorker.controller')
            page.close()
            other.wait_for_function("!window.release.waiting && window.release.active?.state === 'activated'")
            assert old_cache not in other.evaluate('caches.keys()')
            ctx.set_offline(True)
            other.locator('.card-link').click()
            other.wait_for_function(APP + '?.lobby')
            assert not errors and not other_errors, (errors, other_errors)
        finally:
            finish.set()
            ctx.close()
            server.shutdown()
    print('PASS launch and demo during update, deferred activation and offline relaunch', flush=True)


def check_portal(browser, base):
    context = browser.new_context(has_touch=True)
    page = context.new_page()
    errors = track_failures(page)
    page.goto(base)
    assert page.locator('h1').count() == 1
    assert page.locator('a.demo').evaluate('a => a.href') == base + GAME + '?demo=1'
    for width, height in [(320, 568), (360, 640), (390, 844), (768, 1024), (1366, 768), (640, 360)]:
        resize(page, width, height)
        for selector in ['a.card-link', '.demo', '#map-open', '#backup-open']:
            check_hit(page, selector)
        assert page.evaluate('[...document.images].every(i => i.complete && i.naturalWidth > 0)')
        page.locator('#map-open').tap()
        page.locator('#map-overlay polygon').wait_for()
        for mode, label in [('lane', '外塔'), ('boss', '穷奇'), ('river', '弱水')]:
            control = '[data-view=' + mode + ']'
            check_hit(page, control)
            page.locator(control).tap()
            labels = page.locator('#map-overlay').text_content()
            assert label in labels
            if mode == 'lane':
                assert labels.count('灵玉') == 2
                assert page.locator('#map-overlay polyline').count() == 3
                assert all(labels.count(name) == 6 for name in ('内塔', '外塔'))
                assert all(labels.count(name) == 5 for name in ('上路', '中路', '下路'))
            if mode == 'boss':
                assert all(labels.count(name) == 2 for name in ('灌灌', '狌狌'))
                assert '烛龙' in labels and '12 秒' in page.locator('#map-note').inner_text()
            assert page.locator(control).get_attribute('aria-pressed') == 'true'
        page.keyboard.press('Escape')
        page.locator('#arena-info').wait_for(state='hidden')
    page.locator('.demo').tap()
    page.wait_for_function(APP + '?.world.aiEnabled')
    assert not errors, errors
    context.close()
    print('PASS landing page, projected map, shortcuts and demo', flush=True)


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
                              ('games/star-core-arena/lost/old/', GAME)):
        response = page.goto(base + path + '?draft=private#secret')
        assert response.status == 404
        label = page.locator('#bad-path').inner_text()
        assert label == '/' + path, label
        links = page.locator('main a')
        assert sorted(links.evaluate_all('links => links.map(a => a.href)')) == sorted(targets + [base + 'index.html'])
        assert links.first.evaluate('a => a.href') == base + destination
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    links.first.tap()
    page.wait_for_url(base + GAME)
    context.close()
    print('Broken bookmarks, deep links and private URL parameters passed', flush=True)


if __name__ == '__main__':
    assert Path('index.html').is_file()
    work = os.getenv('CHECK_WORK')
    if work and work != GAME.split('/')[1]:
        raise ValueError('Unknown work ' + work)
    with ThreadingHTTPServer(('127.0.0.1', 0), QuietHandler) as server, sync_playwright() as playwright:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}/'
        browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'))
        if not work:
            check_missing_bookmarks(browser, base)
            check_portal(browser, base)
            check_updating_game(browser)
            prefs = browser.new_page(viewport=dict(width=844, height=390), is_mobile=True, has_touch=True)
            errors = track_failures(prefs)
            check_preferences(prefs, base)
            assert not errors, errors
            prefs.close()
        check_restricted_browser(browser, base)
        for mobile in (True, False):
            check(browser, base, mobile)
        browser.close()
        server.shutdown()
