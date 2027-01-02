"""Run from the repository root with Python Playwright and Chromium installed."""
import argparse
import os
from concurrent.futures import ProcessPoolExecutor, as_completed
from time import monotonic
from hashlib import sha256
import re
import shutil
import traceback
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Event, Thread

from playwright.sync_api import sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    # Match static Pages delivery. Reuse each loopback connection when
    # loading the shell and media instead of creating a thread per file.
    protocol_version = 'HTTP/1.1'
    disable_nagle_algorithm = True

    def log_message(self, *args):
        pass


GAME = 'games/battle-of-kunlun/'
APP = 'window.__BATTLE_OF_KUNLUN__'
GATE = '[data-landscape-only]'
TOGGLE = '[data-screen-toggle]'


def resize(page, width, height):
    page.set_viewport_size(dict(width=width, height=height))
    page.wait_for_function('([w,h]) => innerWidth === w && innerHeight === h', arg=[width, height])
    assert page.evaluate('''async () => {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        return document.documentElement.scrollWidth <= innerWidth;
    }'''), page.url


def track_failures(page):
    errors = []
    page.on('pageerror', lambda exc: errors.append((page.url, str(exc))))
    page.on('response', lambda r: errors.append((r.url, r.status)) if r.status >= 400 else None)
    return errors


def press(page, selector, touch):
    # On desktop, pointerenter can mount a battle runtime or open a detail
    # preview. Resolve the target again after hover/layout for these transitions.
    if not touch and selector in ('#btn-start', '#try-skill', '#btn-multiplayer', '#practice-reset',
                                 '#practice-scene', '#btn-resume', '#btn-back-menu'):
        page.locator(selector).click()
        return
    # Use a real pointer. If the target isn't ready (or needs scrolling),
    # retain Playwright's full actionability checks and diagnostic timeout.
    point = page.evaluate("""selector => {
        const controls = document.querySelectorAll(selector);
        const el = controls[0];
        if (controls.length !== 1 || el.matches(':disabled')) return null;
        const r = el.getBoundingClientRect();
        const x = r.x + r.width / 2, y = r.y + r.height / 2;
        return el.contains(document.elementFromPoint(x, y)) ? [x, y] : null;
    }""", selector)
    if point:
        (page.touchscreen.tap if touch else page.mouse.click)(*point)
    elif touch:
        page.locator(selector).tap()
    else:
        page.locator(selector).click()


def open_drill_tab(page, tab):
    # Entry gestures are covered in check_lobby/guide and on the first drill.
    # Reopen the same dialogs in one trip on subsequent drills, checking
    # the real hit target at each step. The drill button still gets a pointer.
    assert page.evaluate("""tab => {
        for (const id of ['training-menu', 'guide-btn', 'manual-' + tab]) {
            const el = document.getElementById(id);
            const r = el.getBoundingClientRect();
            if (el.disabled || !el.contains(document.elementFromPoint(
                r.x + r.width / 2, r.y + r.height / 2))) return false;
            el.click();
        }
        return true;
    }""", tab), tab


def advance_practice(page, condition):
    # Exercise the same input, simulation, HUD and coach ticks as RAF. Batch
    # only unobserved intermediate canvas paints while waiting for game time.
    complete = page.evaluate("""async () => {
        const app = window.__BATTLE_OF_KUNLUN__;
        const reached = () => Boolean(""" + condition + """);
        for (let batch = 0; batch < 60; batch++) {
            if (app?.practice) {
                if (reached()) return true;
                const render = app.renderWorld;
                let dirty = false;
                app.renderWorld = () => { dirty = true; };
                try {
                    for (let i = 0; i < 45 && app.practice && !reached(); i++) {
                        app._tick(1/30);
                        await Promise.resolve();  // deliver coach key observers in order
                    }
                } finally {
                    delete app.renderWorld;
                    if (dirty) render.call(app);
                }
                if (reached()) return true;
            }
            await new Promise(requestAnimationFrame);
        }
        return false;
    }""")
    assert complete, condition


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
    check_hits(page, [selector])


def check_hits(page, selectors, minimum=0):
    error = page.evaluate("""([selectors, minimum]) => {
        for (const selector of selectors) {
            const nodes = document.querySelectorAll(selector);
            if (nodes.length !== 1) return [selector, nodes.length];
            const el = nodes[0], r = el.getBoundingClientRect();
            if (r.width < minimum || r.height < minimum ||
                r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 ||
                !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)))
                return [selector, r.toJSON(), document.elementFromPoint(
                    r.x + r.width / 2, r.y + r.height / 2)?.outerHTML.slice(0, 120)];
        }
    }""", [selectors, minimum])
    assert not error, (error, page.viewport_size)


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
    # A resize clears the old projections until the next practice paint.
    page.wait_for_function("""() => {
        const d = window.__BATTLE_OF_KUNLUN__.practice;
        return d.renderer.targets.some(t => t.actor === d.world.mechs[1]);
    }""")
    x, y, tx, ty, original = page.evaluate("""() => {
        const d = window.__BATTLE_OF_KUNLUN__.practice;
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
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
        else:
            page.mouse.move(x, y)
            page.mouse.down()
        assert page.evaluate(APP + '.practice.drag?.unit === ' + APP + '.world.mechs[1]'), (
            'grab missed the projected opponent', cancel, x, y, page.viewport_size)
        # A live boss may have started its strike before the grab. Both
        # the clock and that strike must freeze until the target is released.
        timer = '[{0}.practice.world.simTime, {0}.practice.camp?.strike?.remaining]'.format(APP)
        paused = page.evaluate(timer)
        if not contest:
            assert paused[0] == 0
        if touch:
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': tx, 'y': ty}]})
        else:
            page.mouse.move(tx, ty, steps=4)
        # Mouse moves are delivered before Playwright returns. A missed grab
        # cannot heal on the next RAF; keep the touch dispatch asynchronous.
        if touch:
            page.wait_for_function(APP + '.practice.drag?.moved')
        else:
            assert page.evaluate(APP + '.practice.drag?.moved'), (cancel, x, y, tx, ty)
        assert ('圈内' if contest else '岸上') in page.locator('#practice-help').inner_text()
        page.wait_for_function('() => new Promise(resolve => requestAnimationFrame(() => resolve(true)))')
        assert page.evaluate(timer) == paused
        if touch:
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchCancel' if cancel else 'touchEnd', 'touchPoints': []})
        else:
            if cancel:
                page.keyboard.press('Escape')
            page.mouse.up()
        page.wait_for_function('!' + APP + '.practice.drag')
        return page.evaluate(APP + '.practice.world.mechs[1].x')

    assert drag(True) == original
    assert page.evaluate('''([x,y]) => {
        const d = window.__BATTLE_OF_KUNLUN__.practice, r = d.renderer;
        const t = r.targets.find(t => t.actor === d.world.mechs[1]);
        const b = d.canvas.getBoundingClientRect();
        return t && Math.hypot(b.x + t.x*b.width/r.logicalW - x, b.y + t.y*b.height/r.logicalH - y) < 3;
    }''', [x, y]), 'Cancel must restore the projected hit target before another grab'
    at = drag(False)
    if cdp:
        cdp.detach()
    if contest:
        assert abs(at - page.evaluate(APP + '.practice.camp.x')) < 4
        return
    assert at < original - 260
    press(page, '#btn-skill-1', touch)
    advance_practice(page, APP + '.practice.world.simTime > .3')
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
        const w = window.__BATTLE_OF_KUNLUN__.practice.world;
        const [pilot, defender] = w.mechs;
        const api = await import(document.querySelector('script[type=module]').src);
        const { placePracticeTarget } = await api.loadActivities();
        const { BEAST_SPACING } = await api.loadBattle();
        placePracticeTarget(w, defender, pilot.x + 160, pilot.y);
        return [defender.x, defender.y, BEAST_SPACING];
    }""")
    page.keyboard.down('d')
    try:
        advance_practice(page, APP + '.practice.world.simTime > .95')
        points = page.evaluate(APP + '.practice.world.mechs.slice(0, 2).map(m => [m.x, m.y])')
        assert points[1] == [x, y] and abs(points[0][1] - y) < .01
        assert abs(x - points[0][0] - gap) < .01, points
        assert '斜走' in page.locator('#practice-help').inner_text()
    finally:
        page.keyboard.up('d')
    page.wait_for_function("!document.querySelector('#practice-help').innerText.includes('斜走')")
    # Locate both hit targets before takeoff. Resolving a second locator
    # mid-leap can cost the entire 480 ms combo window on a busy runner.
    pads = [visible_box(page, selector) for selector in ('#btn-skill-2', '#btn-skill-1')]
    strike = page.touchscreen.tap if touch else page.mouse.click
    for box in pads:
        strike(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    advance_practice(page, APP + '.practice.world.getLocalMech().featHits > 0')
    assert page.evaluate(APP + '.practice.world.getLocalMech().x') > x
    assert '一鼓击中' in page.locator('#practice-help').inner_text()
    press(page, '#practice-reset', touch)


def check_observation(page, touch):
    press(page, 'button.hero-card[data-hero-idx="8"]', touch)
    press(page, '#training-menu', touch)
    press(page, '#guide-btn', touch)
    press(page, '#manual-wild', touch)
    cards = page.locator('#wild-trials [data-camp]')
    assert cards.count() == 7
    for watching in (False, True, False, True):
        mode = '#manual-observe' if watching else '#manual-hunt'
        check_hit(page, mode)
        press(page, mode, touch)
        assert page.locator(mode).get_attribute('aria-pressed') == 'true'
        assert page.locator('#wild-sightings').is_visible() == watching
        assert page.locator('#wild-combat').is_visible() != watching
        assert page.locator('#wild-trials .habit').first.is_visible() == watching
        assert cards.evaluate_all('els => els.map(el => el.dataset.trial)') == ['observe' if watching else 'jungle'] * 7
    assert page.locator('#wild-trials .habit').all_inner_texts() == [
        '白天喂幼', '夜里采果', '雨中拍水', '雨歇觅食', '晴天拱土', '昼巡夜守', '昼眠夜巡']
    press(page, '#manual-terrain', touch)
    press(page, '#manual-wild', touch)
    assert page.locator('#manual-observe').get_attribute('aria-pressed') == 'true'
    press(page, '#wild-trials [data-camp="blue_buff"]', touch)
    page.wait_for_function(APP + '.world?.practice?.observation && ' + APP + '.world.simTime > 0')
    speaker = page.locator('#btn-lobby-sound')
    before_sound = page.evaluate(APP + '.sound.enabled')
    check_hit(page, '#btn-lobby-sound')
    press(page, '#btn-lobby-sound', touch)
    assert page.evaluate(APP + '.sound.enabled') != before_sound
    assert speaker.get_attribute('aria-pressed') == str(not before_sound).lower()
    page.keyboard.press('m')
    assert page.evaluate(APP + '.sound.enabled') == before_sound
    for now, after in [('晴·灌灌', '雨·灌灌'), ('夜·狌狌', '晴·狌狌'),
                       ('雨·长右', '夜雨·长右'), ('晴·狸力', '雨·狸力'),
                       ('夜·烛龙', '晴·烛龙'), ('晴·穷奇', '雨·穷奇'),
                       ('夜雨·何罗鱼', '雨歇·何罗鱼')]:
        assert page.locator('#practice-title').inner_text() == now
        assert page.locator('#btn-skill-2 .skill-keycap').is_visible()
        if now == '夜·狌狌':
            page.locator('#btn-skill-2.sky-cue').wait_for()
            assert page.locator('#skill2-status').inner_text() == '夜飞'
            press(page, '#practice-reset', touch)
            assert page.locator('#practice-title').inner_text() == now
        check_hit(page, '#practice-tide')
        check_hit(page, '#practice-scene')
        page.evaluate('window.beforeSky = ' + APP + '.world')
        press(page, '#practice-tide', touch)
        assert page.locator('#practice-title').inner_text() == after
        if after == '晴·狌狌':
            page.locator('#btn-skill-2.sky-cue').wait_for(state='detached')
            assert page.locator('#skill2-status').text_content() == '就绪'
        if after == '雨歇·何罗鱼':
            advance_practice(page, "document.getElementById('practice-help').textContent.includes('沟口觅食')")
            press(page, '#practice-tide', touch)
            assert page.evaluate(APP + '.world.weather.level === 0')
        assert page.evaluate(APP + '.world === window.beforeSky')
        assert page.evaluate('''() => {
            const w = window.beforeSky, pilot = w.getLocalMech();
            delete window.beforeSky;
            return pilot.hp === pilot.maxHp && w.hasSight(pilot.team, w.practice.camp);
        }''')
        press(page, '#practice-scene', touch)
    press(page, '#practice-close', touch)
    page.locator('#practice').wait_for(state='hidden')
    assert page.locator('.moba-header #btn-lobby-sound').count() == 1
    assert speaker.get_attribute('aria-pressed') == str(before_sound).lower()
    press(page, '#training-menu', touch)
    press(page, '#guide-btn', touch)
    press(page, '#manual-wild', touch)
    assert page.locator('#manual-hunt').get_attribute('aria-pressed') == 'true'
    press(page, '#manual-observe', touch)
    check_hit(page, '#wild-trials [data-camp="heluo"]')
    press(page, '#wild-trials [data-camp="heluo"]', touch)
    page.wait_for_function(APP + '.practice?.camp?.kind === "heluo"')
    assert page.locator('#practice-title').inner_text() == '夜雨·何罗鱼'
    assert page.evaluate(APP + '.practice.world.getLocalMech().heroIdx') == 8
    press(page, '#practice-close', touch)
    page.locator('#practice').wait_for(state='hidden')


def check_overview(page, touch):
    press(page, '#quick-guide', touch)
    assert page.locator('#manual-overview').get_attribute('aria-selected') == 'true'
    assert '乘黄' not in page.locator('#reading-overview').inner_text()
    assert page.locator('#manual-map [data-breach]').count() == 3
    press(page, '#reading-overview [data-book=all]', touch)
    page.locator('#beast-index li').first.wait_for()
    press(page, '#book-topics [data-topic=weather]', touch)
    assert '余雷' in page.locator('#beast-index').inner_text()
    press(page, '#beast-index [data-actor="6"]', touch)
    page.wait_for_function(APP + '.practice?.lesson?.round?.lesson?.subject === "trait"')
    assert page.evaluate(APP + '.world.getLocalMech().heroIdx') == 6
    press(page, '#practice-close', touch)
    assert page.locator('#reading-annals').is_visible()
    assert page.locator('[data-topic=weather]').get_attribute('aria-pressed') == 'true'
    assert page.evaluate(APP + '.soloHeroIdx') == 19
    press(page, '[data-topic=drain]', touch)
    assert page.locator('#book-count').inner_text() == '3 只'
    page.locator('#book-role').select_option('mage')
    assert page.locator('#beast-index .book-empty').is_visible()
    press(page, '#beast-index [data-reset]', touch)
    press(page, '#beast-index [data-compare="17"]', touch)
    assert '驳' in page.locator('#book-clear').inner_text()
    if touch:
        size = page.viewport_size
        resize(page, 480, 320)
        compact = page.locator('#book-topic')
        assert compact.is_visible() and compact.input_value() == 'drain'
        assert not page.locator('#book-topics').is_visible()
        check_hits(page, ['#book-role', '#book-topic', '#book-clear'], 44)
        compact.select_option('weather')
        assert '余雷' in page.locator('#beast-index').inner_text()
        assert '驳' in page.locator('#book-clear').inner_text()
        compact.select_option('drain')
        resize(page, **size)
        assert not compact.is_visible()
        assert page.locator('[data-topic=drain]').get_attribute('aria-pressed') == 'true'
    page.locator('#book-role').select_option('assassin')
    assert page.locator('#beast-index li').count() == 2
    press(page, '#beast-index [data-compare="7"]', touch)
    duo = page.locator('#book-pair')
    assert '驳 与 九尾狐' in duo.inner_text() and 'undefined' not in duo.inner_text()
    if touch:
        size = page.viewport_size
        resize(page, 480, 320)
    check_hits(page, [f'#book-pair [data-{kind}="{hero}"]' for kind in ('choose', 'actor') for hero in (7, 17)], 44)
    assert duo.evaluate('p => p.scrollWidth <= p.clientWidth + 1')
    if touch:
        resize(page, **size)
    assert duo.locator('.book-identity').evaluate_all('([a,b]) => a.offsetTop === b.offsetTop && a.offsetLeft < b.offsetLeft')
    press(page, '#book-pair [data-beast="7"]:has(.book-identity)', touch)
    assert page.locator('#manual-hero').inner_text() == '九尾狐'
    assert page.locator('#manual-kit button').count() == 4
    assert page.locator('.book-routes button').count() >= 3
    press(page, '#manual-kit [data-route=Q]', touch)
    page.wait_for_function(APP + '.practice?.lesson?.round?.lesson?.subject === "Q"')
    press(page, '#practice-close', touch)
    press(page, '#book-hero [data-back]', touch)
    assert duo.is_visible()
    page.keyboard.press('Escape')
    page.locator('#book-index').wait_for()
    assert page.locator('#book-role').input_value() == 'assassin'
    press(page, '#book-clear', touch)
    page.locator('#book-role').select_option('')
    press(page, '[data-topic=all]', touch)
    assert page.locator('#beast-index [data-tour]').count() == 20
    button = '#beast-index [data-actor="17"]'
    page.locator(button).scroll_into_view_if_needed()
    y = page.locator('#reading-annals').evaluate('panel => panel.scrollTop')
    press(page, button, touch)
    page.wait_for_function(APP + '.practice?.world.getLocalMech()?.heroIdx === 17')
    press(page, '#practice-close', touch)
    assert page.locator('#reading-annals').is_visible()
    assert abs(page.locator('#reading-annals').evaluate('panel => panel.scrollTop') - y) < 2
    assert page.evaluate(APP + '.soloHeroIdx') == 19
    press(page, '#manual-close', touch)


def open_beast_page(page, touch):
    press(page, '#quick-compare', touch)
    press(page, '#beast-index li:first-child [data-beast]', touch)
    page.locator('#book-hero').wait_for()
    page.locator('#controls-guide').evaluate("d => Promise.all(d.getAnimations().map(a => a.finished))")


def check_guide(page, touch):
    seal = page.locator('.core-mod-btn[aria-checked=true]').inner_text()
    press(page, '#training-menu', touch)
    press(page, '#guide-btn', touch)
    page.locator('#controls-guide[open]').wait_for()
    assert page.locator('#reading-play').is_visible()
    assert '乘黄' not in page.locator('#reading-play').inner_text()
    for tab, marker, count in [('lane', '[data-tower]', 18), ('terrain', '[data-gate]', 2),
                               ('wild', '[data-nest]', 14), ('annals', '#beast-index li', 20)]:
        press(page, '#manual-' + tab, touch)
        assert page.locator('#reading-' + tab).is_visible()
        if tab == 'annals':
            page.locator('#beast-index li').first.wait_for()
        prefix = '#manual-map svg ' if tab != 'annals' else ''
        assert page.locator(prefix + marker).count() == count
        check_hit(page, '#manual-close')
        if tab == 'lane':
            assert page.locator('#manual-map [data-trail]').count() == 4
            page.wait_for_function("document.querySelector('#manual-map img')?.naturalWidth > 0")
            names = page.locator('#reading-lane .lane-beasts b').all_text_contents()
            assert [name.split()[0] for name in names] == ['蛫', '蠃鱼', '举父']
            assert '每路每波五只' in page.locator('#reading-lane').text_content()
            assert page.locator('#reading-lane').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
        if tab == 'wild':
            marks = [page.locator('#manual-map [data-nest=' + kind + '] path').get_attribute('d')
                     for kind in ('tyrant', 'overlord')]
            assert all(marks) and marks[0] != marks[1]
            assert page.locator('#manual-map [data-nest=heluo]').count() == 4
            assert page.locator('#manual-map').evaluate('''root => {
                const labels = [...root.querySelectorAll('text')].map(el => el.getBoundingClientRect());
                return [...root.querySelectorAll('[data-nest=heluo]')].every(fish => {
                    const r = fish.getBoundingClientRect();
                    return labels.every(t => r.right <= t.left || t.right <= r.left ||
                        r.bottom <= t.top || t.bottom <= r.top);
                });
            }''')
        if tab == 'terrain':
            assert page.locator('#manual-map [data-bush]').count() == 52
            assert page.locator('#manual-map [data-wall]').count() == 56
            assert '不会传送' in page.locator('#reading-terrain').inner_text()
    first_entry = page.locator('#beast-index li:first-child')
    assert first_entry.locator('[data-choose]').get_attribute('data-choose') == '19'
    assert first_entry.locator('[data-tour]').get_attribute('data-actor') == '19'
    press(page, '#beast-index [data-beast="19"]', touch)
    assert page.locator('#manual-hero').inner_text() == '乘黄'
    assert 'E 延年' in page.locator('#manual-kit').inner_text()
    press(page, '#book-hero [data-back]', touch)
    press(page, '#beast-index [data-choose="12"]', touch)
    page.locator('#controls-guide').wait_for(state='hidden')
    assert page.locator('.hero-card.selected strong').inner_text() == '相柳'
    assert page.locator('.core-mod-btn[aria-checked=true]').inner_text() == seal
    open_beast_page(page, touch)
    check_hit(page, '#manual-try')
    assert '九首并噬' in page.locator('#manual-kit').inner_text()
    press(page, '#manual-try', touch)
    page.wait_for_function(APP + '.practice?.world?.getLocalMech().heroIdx === 12')
    press(page, '#practice-close', touch)
    page.locator('#practice').wait_for(state='hidden')
    press(page, '#manual-close', touch)


def check_trials(page, touch):
    seal = page.locator('.core-mod-btn[aria-checked=true]').inner_text()
    press(page, 'button.hero-card[data-hero-idx="12"]', touch)
    camps = ['blue_buff', 'red_buff', 'flood_ape', 'heluo', 'earth_boar', 'tyrant', 'overlord']
    trials = [('play', 'combo'), ('lane', 'siege'), ('lane', 'defense'), ('lane', 'skip'), ('lane', 'sight'), *[('wild', kind) for kind in camps],
              ('wild', 'fang'), ('terrain', 'portal'), ('terrain', 'weather')]
    for tab, key in trials:
        if key == 'combo':
            open_beast_page(page, touch)
        else:
            open_drill_tab(page, tab)
        scene = 'jungle' if key in camps else key
        trial = f'[data-camp="{key}"]' if key in camps else f'[data-trial="{key}"]:not([data-lesson])'
        if key == 'combo':
            trial = '#manual-combo'
        if scene in ('fang', 'weather', 'sight'):
            page.locator(trial).scroll_into_view_if_needed()
        elif tab in ('lane', 'wild'):
            # The three lane drills and seven camp encounters should be
            # reachable before the browser scrolls a focused button.
            # Measure the open dialog, not an intermediate spring scale.
            page.locator('#controls-guide').evaluate("d => Promise.all(d.getAnimations().map(a => a.finished))")
            assert page.locator(trial).evaluate('''el => {
                const panel = el.closest('[role=tabpanel]');
                const area = panel.getBoundingClientRect();
                const r = el.getBoundingClientRect();
                return panel.scrollTop === 0 && r.height >= 44 && r.bottom <= area.bottom + 1 &&
                    el.scrollWidth <= el.clientWidth + 1;
            }'''), (trial, page.viewport_size)
        check_hit(page, trial)
        press(page, trial, touch)
        page.wait_for_function(APP + f'.practice?.world?.practice.scene === "{scene}"')
        pilot = APP + '.world.getLocalMech()'
        assert page.evaluate(pilot + '.heroIdx') == (6 if scene == 'weather' else 12)
        if scene == 'sight':
            assert page.locator('#practice-help').inner_text() == '相距520 · 可见'
            press(page, '#practice-tide', touch)
            assert page.locator('#practice-help').inner_text() == '相距520 · 未见'
            press(page, '#practice-scene', touch)
            advance_practice(page, "document.querySelector('#practice-help').textContent.endsWith('显形')")
            advance_practice(page, "document.querySelector('#practice-help').textContent.endsWith('未见')")
            press(page, '#practice-tide', touch)
            assert page.locator('#practice-help').inner_text() == '相距520 · 可见'
        if scene == 'weather':
            practice = APP + '.world.practice'
            assert page.evaluate(practice + '.camp.kind') == 'heluo'
            assert page.locator('#practice-tide').inner_text() == '候雨'
            check_hit(page, '#practice-tide')
            press(page, '#practice-tide', touch)
            assert page.locator('#practice-tide').inner_text() == '候晴'
            press(page, '#btn-skill-1', touch)
            advance_practice(page, practice + '.echoHits === 1')
            assert page.evaluate(pilot + '.skillCooldowns[0] > 0')
            press(page, '#practice-scene', touch)
            assert page.evaluate(pilot + '.ownSkill') == 'stone'
            assert page.locator('#practice-scene').inner_text() == '换夔'
            press(page, '#practice-reset', touch)
            assert page.evaluate(practice + '.weather.defending && ' + practice + '.weather.wetStart')
        if scene == 'combo':
            target = APP + '.world.practice.exchange.rival'
            assert page.evaluate(target + '.hp === 145')
            press(page, '#btn-skill-1', touch)
            page.locator('#btn-skill-1.cooling').wait_for()
            advance_practice(page, APP + '.world.practice.exchange.hits > 0')
            press(page, '#practice-scene', touch)
            press(page, '#sparring-toggle', touch)
            assert page.evaluate(target + '.hp === 205')
            assert page.evaluate(pilot + '.skillCooldowns[0] === 0')
            press(page, '#practice-reset', touch)
            assert page.evaluate(target + '.hp === 205')
            assert page.locator('#practice-scene').inner_text() == '换对手'
            press(page, '#practice-scene', touch)
            assert page.locator('#sparring-toggle').inner_text() == '换后排'
            assert page.locator('#sparring-rival option').count() == 20
            page.locator('#sparring-rival').select_option('3')
            page.locator('#sparring-seal').select_option('1')
            page.locator('#sparring-difficulty').select_option('expert')
            press(page, '#sparring-dialog [data-level="21"]', touch)
            rival_hp = page.locator('#sparring-hp').inner_text().split('对手 ')[1]
            check_hits(page, ['#sparring-seal', '#sparring-difficulty'], minimum=44)
            check_hits(page, ['#sparring-rival', '#sparring-toggle', '#sparring-apply',
                              '#sparring-dialog [data-dismiss]', '#sparring-dialog [data-level="21"]'], minimum=44)
            assert page.evaluate('''() => {
                const d = document.getElementById('sparring-dialog');
                const hp = document.getElementById('sparring-hp'), apply = document.getElementById('sparring-apply');
                const footer = d.querySelector('footer');
                const inside = el => el.scrollWidth <= el.clientWidth + 1;
                return d.open && [d, footer, apply, hp].every(inside) &&
                    hp.clientHeight <= parseFloat(getComputedStyle(hp).lineHeight) * 2 + 1 &&
                    hp.getBoundingClientRect().right <= apply.getBoundingClientRect().left &&
                    apply.getBoundingClientRect().right <= footer.getBoundingClientRect().right + 1;
            }'''), 'Sparring health and action must fit the dialog'
            press(page, '#sparring-apply', touch)
            assert page.evaluate(target + '.heroIdx === 3 && ' + target + '.growthTier === 20')
            assert page.evaluate(pilot + '.growthTier === 20')
            assert page.evaluate(target + '.coreMod') == 1
            assert str(page.evaluate(target + '.maxHp')) + ' 血' == rival_hp
            assert page.evaluate(APP + '.practice.world.practice.exchange.difficulty') == 'expert'
            press(page, '#practice-reset', touch)
            assert page.evaluate(target + '.heroIdx === 3 && ' + target + '.growthTier === 20')
            press(page, '#practice-scene', touch)
            assert page.locator('#sparring-seal').input_value() == '1'
            assert page.locator('#sparring-difficulty').input_value() == 'expert'
            press(page, '#sparring-dialog [data-level="11"]', touch)
            press(page, '#sparring-dialog [data-dismiss]', touch)
            page.wait_for_function('!' + APP + '.practice?.sparring')
            assert page.evaluate(pilot + '.growthTier === 20')
        if scene == 'skip':
            practice = APP + '.world.practice'
            assert page.evaluate(practice + '.firstStone.dist') == 0
            assert page.locator('#practice-scene').inner_text() == '换土坡'
            press(page, '#practice-scene', touch)
            assert page.locator('#practice-title').inner_text() == '土坡首投'
            press(page, '#practice-reset', touch)
            assert page.locator('#practice-scene').inner_text() == '换弱水'
            assert page.evaluate(practice + '.firstStone.dist') == 0
            press(page, '#practice-scene', touch)
            assert page.locator('#practice-title').inner_text() == '弱水首投'
        if scene == 'jungle':
            camp = APP + '.practice.camp'
            assert page.evaluate(camp + '.kind') == key
            family = 'window.__BATTLE_OF_KUNLUN__.world.neutrals.filter(n => n.parentId === ' + camp + '.id)'
            expected = 2 if key in ('blue_buff', 'red_buff') else 0
            assert page.evaluate(family + '.length') == expected
            advance_practice(page, pilot + '.hp < ' + pilot + '.maxHp')
            if expected:
                advance_practice(page, family + '.some(n => n.strike?.remaining > 0)')
                assert page.evaluate(family + '.every(n => n.alive && n.hp === n.maxHp)')
            assert page.evaluate(camp + '.hp === ' + camp + '.maxHp')
            if key in ('flood_ape', 'earth_boar'):
                assert page.evaluate("""() => {
                    const p = window.__BATTLE_OF_KUNLUN__.practice, m = p.world.getLocalMech();
                    p.camp.hp = 1;
                    return p.cast(-1, Math.atan2(p.camp.y - m.y, p.camp.x - m.x));
                }""")
                advance_practice(page, "!app.practice.camp.alive")
                expected_patch = '水洼' if key == 'flood_ape' else '土坡'
                assert expected_patch + '多留 3 秒' in page.locator('#practice-help').inner_text()
            press(page, '#practice-reset', touch)
            assert page.evaluate(camp + '.kind') == key
            if key == 'heluo':
                tide = page.locator('#practice-tide')
                assert tide.inner_text() == '候雨'
                check_hit(page, '#practice-tide')
                press(page, '#practice-tide', touch)
                assert tide.inner_text() == '候晴'
                assert page.evaluate(APP + '.world.weather.level') == 1
                press(page, '#practice-reset', touch)
                assert tide.inner_text() == '候晴'
                press(page, '#practice-tide', touch)
                assert page.evaluate(APP + '.world.weather.level') == 0
                assert tide.inner_text() == '候雨'
            else:
                assert not page.locator('#practice-tide').is_visible()
        if scene == 'portal':
            check_hit(page, '#btn-portal')
            assert page.evaluate(APP + '.world.portals.every(p => p.cd === 0)')
            press(page, '#btn-portal', touch)
            assert page.evaluate(APP + '.world.portals.every(p => p.cd > 0)')
        press(page, '#practice-close', touch)
        page.locator('#practice').wait_for(state='hidden')
        if key == 'combo':
            press(page, '#manual-close', touch)
        assert page.locator('.core-mod-btn[aria-checked=true]').inner_text() == seal
    press(page, 'button.hero-card[data-hero-idx="17"]', touch)
    open_beast_page(page, touch)
    assert page.locator('#manual-tip').inner_text() == 'Q → J → J → F → J'
    press(page, '#manual-combo', touch)
    for button, cover, count in [('加蛫', 'open', 0), ('上坡', 'river', 1), ('撤蛫', 'bank', 1)]:
        check_hit(page, '#practice-tide')
        assert page.locator('#practice-tide').inner_text() == button
        assert page.evaluate(APP + '.world.practice.exchange.cover') == cover
        assert page.evaluate(APP + '.world.minions.length') == count
        # The full card should work even when a short phone wraps a hint.
        assert page.locator('#practice').evaluate('''card => {
            const button = document.querySelector('#practice-tide');
            const box = card.getBoundingClientRect();
            const title = document.querySelector('#practice-title').getBoundingClientRect();
            const label = button.getBoundingClientRect();
            return Math.abs(label.y - title.y) < 3 && label.x > title.right &&
                button === document.elementFromPoint(box.x + box.width / 2, box.bottom - 6);
        }''')
        if cover == 'river':
            press(page, '#btn-skill-1', touch)
            advance_practice(page, APP + '.world.practice.exchange.hits > 0')
            press(page, '#practice-reset', touch)
            assert page.evaluate(APP + '.world.practice.exchange.cover') == cover
        press(page, '#practice-tide', touch)
    assert page.evaluate(APP + '.world.minions.length') == 0
    press(page, '#practice-close', touch)
    page.locator('#practice').wait_for(state='hidden')
    press(page, '#manual-close', touch)


def follow_keys(page, touch, keys):
    lesson = APP + '?.practice?.lesson'
    for i, key in enumerate(keys):
        advance_practice(page, lesson + f'?.index === {i} && ' + lesson + '?.phase === "cue"')
        assert page.locator('#combo-keys [aria-current]').inner_text() == key
        assert page.locator('.lesson-cue .skill-keycap').inner_text() == key
        check_hit(page, '.lesson-cue')
        if touch:
            press(page, '.lesson-cue', True)
        else:
            page.keyboard.press(key.lower())
    advance_practice(page, lesson + '?.phase === "finished"')


def check_lesson(page, touch):
    lesson = APP + '?.practice?.lesson'
    press(page, '#learn-combo', touch)
    assert page.locator('#lesson-routes button').count() == 3
    assert page.locator('#lesson-routes kbd').first.text_content() == 'Q → J → J → F → J'
    assert not page.evaluate(APP + '.practice')
    assert not page.locator('#lesson-library [aria-current]').count()
    press(page, '#lesson-dismiss', touch)
    page.wait_for_function("document.activeElement.id === 'learn-combo'")
    assert not page.evaluate(APP + '.practice')
    press(page, '#learn-combo', touch)
    press(page, '#lesson-routes [data-subject="combo"]', touch)
    page.wait_for_function(APP + '.practice?.lesson?.mode === "watch"')
    advance_practice(page, lesson + '?.index >= 1')
    assert page.locator('#combo-keys kbd').all_text_contents() == list('QJJFJ')
    press(page, '#combo-show', touch)
    assert page.evaluate(APP + '.practice.suspended')
    press(page, '#combo-follow', touch)
    press(page, '#btn-attack', touch)
    assert page.evaluate(lesson + '?.wrong && ' + APP + '.world.simTime === 0')
    follow_keys(page, touch, 'QJJFJ')
    assert page.evaluate(lesson + '?.round.hits === 5')
    press(page, '#practice-scene', touch)
    assert page.evaluate('!' + lesson + ' && ' + APP + '.world.practice.exchange.hits === 0')
    assert page.locator('.lesson-cue').count() == 0
    press(page, '#practice-close', touch)
    assert not page.locator('#combo-coach').is_visible()
    open_beast_page(page, touch)
    check_hit(page, '#manual-show')
    press(page, '#manual-show', touch)
    assert page.evaluate(lesson + '?.mode === "watch"')
    advance_practice(page, lesson + '?.phase === "finished"')
    assert page.locator('#combo-show').inner_text() == '看原速'
    last_at = page.evaluate(lesson + '?.lastCastAt')
    # The last J kills immediately. Observing the actual pads catches
    # a release cleared by the result display in that same frame.
    playback = page.evaluate_handle("""() => {
        const keys = document.getElementById('combo-keys');
        const shown = [];
        const observer = new MutationObserver(() => {
            const high = keys.querySelector('[aria-current]');
            const low = document.querySelector('.lesson-cue .skill-keycap');
            if (high) shown.push([high.textContent, low?.textContent]);
        });
        observer.observe(keys, {subtree: true, attributes: true, attributeFilter: ['aria-current']});
        return () => { observer.disconnect(); return shown; };
    }""")
    press(page, '#combo-show', touch)
    assert page.evaluate(lesson + '?.mode === "realtime"')
    advance_practice(page, lesson + '?.phase === "finished"')
    assert playback.evaluate('read => read()') == [[key, key] for key in 'QJJFJ']
    playback.dispose()
    assert page.evaluate(lesson + '?.lastCastAt') == last_at
    assert page.evaluate(lesson + '?.round.hits === 5')
    assert page.locator('#practice-reset').inner_text() == '再看'
    assert page.locator('#combo-show').inner_text() == '看慢放'
    press(page, '#combo-show', touch)
    assert page.evaluate(lesson + '?.mode === "watch"')
    press(page, '#practice-close', touch)
    press(page, '#manual-close', touch)


def check_lesson_library(page, touch):
    lesson = APP + '?.practice?.lesson'
    press(page, '#hero-orb-e', touch)
    assert '御兵' in page.locator('#learn-skill').get_attribute('aria-label')
    if touch:
        assert page.locator('#learn-skill').inner_text().strip() == '当前招'
        assert page.locator('#lesson-keys').is_hidden()
    else:
        assert page.locator('#lesson-letter').text_content() == 'E'
    press(page, '#learn-skill', touch)
    page.wait_for_function(lesson + '?.round?.lesson?.subject === "E"')
    assert page.locator('#combo-keys kbd').all_text_contents() == ['E']
    assert '御兵' in page.locator('#combo-keys').inner_text()
    advance_practice(page, lesson + '?.phase === "finished"')
    assert '截住来箭' in page.locator('#practice-help').inner_text()
    press(page, '#lesson-change', touch)
    assert page.locator('#lesson-routes button').count() == 3
    assert page.locator('#lesson-singles kbd').all_text_contents() == list('JQEF')
    assert page.locator('#lesson-library [aria-current]').get_attribute('data-subject') == 'E'
    check_hit(page, '#lesson-feature button')
    press(page, '#lesson-routes [data-subject="counter"]', touch)
    page.wait_for_function(lesson + '?.round?.lesson?.subject === "counter"')
    assert page.locator('#combo-keys kbd').all_text_contents() == list('EQJ')
    assert page.locator('#combo-keys > span > span').all_text_contents() == ['御兵', '虎搏', '虎齿']
    press(page, '#combo-follow', touch)
    follow_keys(page, touch, 'EQJ')
    assert page.evaluate(lesson + '?.pilot.featHits > 0')
    press(page, '#practice-close', touch)
    press(page, '#learn-trait', touch)
    advance_practice(page, lesson + '?.phase === "finished"')
    assert '虎搏可以再用' in page.locator('#practice-help').inner_text()
    press(page, '#practice-tide', touch)
    advance_practice(page, lesson + '?.phase === "finished"')
    assert '虎搏仍在冷却' in page.locator('#practice-help').inner_text()
    assert '虎搏可以再用' in page.locator('#combo-hint').inner_text()
    press(page, '#practice-close', touch)


def check_free_combo(page, touch):
    # Start Jingwei's Q E J, then deliberately play a different opening.
    lesson = APP + '?.practice?.lesson'
    attempt = APP + '.world.practice.attempt'
    press(page, 'button.hero-card[data-hero-idx="10"]', touch)
    press(page, '#learn-combo', touch)
    press(page, '#lesson-routes [data-subject="combo"]', touch)
    # The native dialog queues 'close'. Until its listener runs there
    # is no practice session to read, even after a successful click.
    page.wait_for_function(APP + '.practice?.lesson?.mode === "watch"')
    assert page.evaluate(APP + '.practice.settings.heroIdx') == 10
    assert page.locator('#combo-keys kbd').all_text_contents() == list('QEJ')
    press(page, '#practice-scene', touch)
    page.wait_for_function(attempt + '?.index === 0')
    before = page.locator('#combo-show').bounding_box()
    if touch:
        press(page, '#btn-phase', True)
    else:
        page.keyboard.press('f')
    advance_practice(page, attempt + '?.variants?.recent.length === 1 && ' + APP + '.world.simTime > .24')
    if touch:
        press(page, '#btn-skill-1', True)
    else:
        page.keyboard.press('q')
    page.wait_for_function("document.getElementById('lesson-title').textContent.includes('填海逼退')")
    assert page.locator('#combo-keys kbd').all_text_contents() == list('FQ')
    assert not page.locator('.lesson-cue').count()
    assert abs(page.locator('#combo-show').bounding_box()['y'] - before['y']) < 1
    assert page.evaluate('!' + lesson)
    press(page, '#combo-show', touch)
    page.wait_for_function(lesson + '?.round?.lesson?.subject === "counter"')
    assert page.evaluate(lesson + '?.mode === "watch"')
    advance_practice(page, lesson + '?.phase === "finished"')
    assert '留 E 归山' in page.locator('#practice-help').inner_text()
    assert page.evaluate(lesson + '?.pilot.skillCooldowns[1] <= 0')
    press(page, '#practice-close', touch)


def check_weather_lesson(page, touch):
    lesson = APP + '?.practice?.lesson'
    formation = APP + '.world.mechs.map(m => [m.heroIdx, m.x, m.y, m.hp, m.shieldTimer])'
    for hero, action, keys, outcome in [(6, '雨中练', 'EQF', '余雷传到后排'), (8, '入夜', 'EQJFJJ', 'Q 射中 3 箭')]:
        press(page, f'button.hero-card[data-hero-idx="{hero}"]', touch)
        press(page, '#learn-combo', touch)
        press(page, '#lesson-routes [data-subject="combo"]', touch)
        page.wait_for_function(APP + '.practice?.lesson?.mode === "watch"')
        press(page, '#combo-follow', touch)
        assert page.locator('#practice-tide').inner_text() == action
        check_hit(page, '#practice-tide')
        press(page, '#practice-tide', touch)
        assert page.locator('#combo-keys kbd').all_text_contents() == list(keys)
        assert page.evaluate(lesson + '?.mode === "follow"')
        opening = page.evaluate(formation)
        follow_keys(page, touch, keys)
        assert outcome in page.locator('#combo-hint').inner_text()
        press(page, '#practice-scene', touch)
        assert page.evaluate('!' + lesson + ' && !!' + APP + '.world.weather')
        assert page.evaluate(formation) == opening
        assert page.locator('#combo-keys kbd').all_text_contents() == list(keys)
        assert page.locator('#practice-scene').inner_text() == '练单挑'
        # In free practice release Q after landing. Kui misses the drum
        # and the fish pushes the target out of the two side arrows.
        if touch:
            press(page, '#btn-skill-2', True)
        else:
            page.keyboard.press('e')
        advance_practice(page, APP + '.world.simTime > 0.65')
        if touch:
            press(page, '#btn-skill-1', True)
        else:
            page.keyboard.press('q')
        tip = 'Q 晚了' if hero == 6 else 'Q 射中 1 箭'
        page.wait_for_function("tip => document.getElementById('combo-hint').textContent.includes(tip)", arg=tip)
        if hero == 8:
            page.wait_for_function("document.getElementById('practice-help').textContent.includes('落地会推远')")
        assert page.locator('#combo-keys .complete').all_text_contents() == list('EQ')
        press(page, '#practice-reset', touch)
        assert page.evaluate(formation) == opening
        assert not page.locator('#combo-keys .complete').count()
        press(page, '#practice-scene', touch)
        assert page.evaluate('!' + APP + '.world.weather && ' + APP + '.world.mechs.length === 2')
        assert not page.locator('#practice-tide').is_visible()
        press(page, '#practice-close', touch)


def check_rematch_layout(page, touch):
    # Exercise the actual result and roster views without opening a network room.
    page.evaluate("""app => {
        const lobby = app.multiplayer.lobby;
        const players = [19, 13].map((color, id) => ({
            color, id, team: 1 - id, name: id ? '北海' : '归山', kills: 12, deaths: 5, assists: 11,
            damageDealt: 10245, healingDone: 11245, maxLen: 128,
            mitigatedDamage: 235, allyHealing: 618, siegeDamage: 2457, bossClaims: 3,
        }));
        const bots = [16, 8, 5, 6, 14, 11, 18, 17].map((color, i) => ({
            color, team: Number(i < 4), kills: i === 4 ? 1 : 2, deaths: i === 4 ? 5 : 4, assists: 3, length: 60,
        }));
        const match = { phase: 'over', isTeamWin: true, winnerTeam: 1, winner: 0, round: 7,
            summary: { players, bots, teamKills: [20, 22], duration: 303000, remainingJadeHp: 428, mvpId: 0, svpId: 1,
                fieldScore: [{ minionKills: 0, defenseKills: 1, wildDeaths: 0 },
                             { minionKills: 2, defenseKills: 0, wildDeaths: 1 }] } };
        const options = { players, match, code: 'TEST', round: 7, host: true, overAcked: true,
            teamMode: 'versus', onSwap: (a, b) => { window.seatSwap = [a, b]; },
            onRemove: id => { window.removedSeat = id; },
            localId: 0, connected: true, wins: [3, 4], skipSound: true };
        for (const id of ['duel-rules-bar', 'duel-ready', 'duel-teams-board', 'duel-emotes'])
            document.getElementById(id).hidden = false;
        document.getElementById('duel-connect').hidden = true;
        lobby.renderSettlement(options);
        lobby.renderReady(options);
        window.testSeat = offline => lobby.renderReady({...options,
            players: [players[0], {...players[1], offline}]});
    }""", page.evaluate_handle(APP))
    table = page.locator('#duel-stats-body')
    assert table.locator('.duel-stat-row.blue').count() == table.locator('.duel-stat-row.red').count() == 5
    assert '击/亡/助' in table.locator('.duel-room-table-hdr').inner_text()
    assert '乘黄' in table.locator('.duel-stat-player.lead').inner_text()
    assert table.locator('.duel-stat-row.blue:has(.lead) .duel-stat-heal').inner_text() == '11245'
    assert table.locator('.duel-stat-entry').evaluate_all("""rows => rows.every((r, i) => {
        const other = rows[i ^ 1], b = r.getBoundingClientRect(), o = other.getBoundingClientRect();
        return r.dataset.role === other.dataset.role && Math.abs(b.top - o.top) < 1 &&
               (i % 2 === 1 || b.right < o.left);
    })""")
    page.locator('#duel-sort').select_option('siegeDamage')
    assert table.locator('.duel-stat-player').first.evaluate("e => e.classList.contains('lead')")
    assert table.locator('.duel-stat-impact').first.inner_text().startswith('2457')
    page.locator('#duel-sort').select_option('role')
    assert page.locator('.duel-score-vs').inner_text() == '22 : 20'
    assert page.locator('.duel-jade').inner_text() == '我方木禾剩 428 点'
    if touch:
        for width, height in [(844, 390), (855, 641), (699, 512), (568, 320), (480, 320)]:
            resize(page, width, height)
            assert page.locator('#duel-status').evaluate('el => el.clientWidth > 100 && el.clientHeight > 12')
            assert table.evaluate('''el => {
                const bottom = el.getBoundingClientRect().bottom;
                const top = el.querySelector('.duel-room-table-hdr').getBoundingClientRect().bottom;
                const slots = [...el.querySelectorAll('.duel-stat-player')];
                return el.clientWidth > innerWidth / 2 && slots.length === 10 && slots.every(slot => {
                    const row = slot.parentElement.getBoundingClientRect();
                    return row.top >= top - 1 && row.bottom <= bottom + 1 &&
                        [...slot.parentElement.querySelectorAll(
                            '.duel-slot-name,.duel-stat-beast,.duel-stat-award,.duel-stat-label,.duel-stat-impact'
                        )].every(e => e.clientWidth && e.scrollWidth <= e.clientWidth + 1 &&
                            e.clientHeight <= parseFloat(getComputedStyle(e).lineHeight) + 1);
                });
            }'''), page.viewport_size
    detail = table.locator('.duel-stat-entry').filter(has=page.locator('.duel-stat-player.lead'))
    press(page, '#duel-stats-body .duel-stat-entry:has(.duel-stat-player.lead) summary', touch)
    assert '归山' in detail.locator('.duel-stat-level').inner_text()
    assert detail.locator('.duel-contributions span:not(.duel-stat-level)').all_text_contents() == [
        '助疗 618', '攻城 2457', '抵挡 235', '首领 3']
    assert detail.locator('.duel-contributions').is_visible()
    assert detail.evaluate('e => e.scrollWidth <= e.clientWidth + 1')
    sources = table.locator('.field-score-row')
    assert sources.count() == 3
    assert sources.locator('.allies').all_text_contents() == ['我方 2', '我方 0', '我方 1']
    assert sources.locator('.enemies').all_text_contents() == ['敌方 0', '敌方 1', '敌方 0']
    assert sources.evaluate_all('rows => rows.every(r => r.scrollWidth <= r.clientWidth + 1)')
    assert page.locator('.duel-card').evaluate('el => el.scrollHeight <= el.clientHeight + 1')
    table.evaluate('el => {el.scrollTop = el.scrollHeight;}')
    for selector in ('#duel-edit-profile', '#duel-ready', '#duel-emotes button:last-child'):
        assert page.locator(selector).evaluate("""e => {
            const r = e.getBoundingClientRect();
            return r.width >= 44 && r.height >= 44 && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }""")
    press(page, '#duel-edit-profile', touch)
    assert page.locator('#duel-edit-profile').inner_text() == '看战报'
    press(page, '[data-seat="0"]', touch)
    assert page.locator('[data-seat="0"]').get_attribute('aria-pressed') == 'true'
    press(page, '[data-seat="1"]', touch)
    assert page.evaluate('window.seatSwap') == [0, 1]
    page.evaluate('window.testSeat(true)')
    assert page.locator('#duel-ready').is_disabled()
    assert '移出' in page.locator('[data-seat="1"]').inner_text()
    press(page, '[data-seat="1"]', touch)
    assert page.evaluate('window.removedSeat') == 1
    page.evaluate('window.testSeat(false)')
    assert page.locator('#duel-result').is_hidden()
    assert page.locator('.duel-swatch').evaluate_all("""cards => cards.length === 20 && cards.every(card => {
        const r = card.getBoundingClientRect();
        return r.width >= 44 && r.height >= 44 && card.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })""")
    press(page, '#duel-edit-profile', touch)
    assert table.is_visible() and table.locator('.duel-stat-player').count() == 10
    if touch:
        check_room_insets(page)


def check_room_insets(page):
    # The system bars can move after fullscreen and orientation changes.
    session = page.context.new_cdp_session(page)
    session.send('DOM.enable')
    session.send('CSS.enable')
    for width, height, top, bottom, side in [(844, 390, 13, 21, 47), (812, 320, 0, 21, 44)]:
        session.send('Emulation.setSafeAreaInsetsOverride', {'insets': {
            'top': top, 'bottom': bottom, 'left': side, 'right': side,
        }})
        resize(page, width, height)
        for editing in (False, True):
            buttons = page.locator('.duel-card button:visible, [data-screen-toggle]:visible')
            problems = buttons.evaluate_all('''(els, [top, bottom, edge]) => els.filter(el => {
                const b = el.getBoundingClientRect();
                return b.width < 43.99 || b.height < 43.99 || b.top < top || b.bottom > innerHeight - bottom ||
                    b.left < edge || b.right > innerWidth - edge ||
                    !el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
            }).map(el => el.id || el.innerText)''', [top, bottom, side])
            assert not problems, (width, height, editing, problems)
            assert page.locator('.duel-swatch:visible').count() == (20 if editing else 0)
            assert page.locator('.duel-card').evaluate('el => el.scrollHeight <= el.clientHeight + 1')
            press(page, '#duel-edit-profile', True)
    session.send('Emulation.setSafeAreaInsetsOverride', {'insets': {}})
    session.detach()


def roster_order(page, selector):
    return page.locator(selector).evaluate_all("""cards => cards.map(c => [
        c.dataset.heroIdx, c.querySelector('strong').innerText
    ])""")



def check_choices(page, touch):
    roster = roster_order(page, '.hero-card')
    assert len({name for _, name in roster}) == 20
    assert roster[-1] == ['19', '乘黄']
    assert page.locator('.hero-card').evaluate_all("""cards => {
        const paths = new Set(), labels = new Set(), cues = new Set();
        for (const card of cards) {
            card.click();
            if (document.querySelector('#hero-spot-name').innerText !== card.querySelector('strong').innerText ||
                !document.querySelector('#beast-tale').textContent.startsWith('《')) return false;
            const difficulty = document.querySelector('#hero-difficulty');
            if (!difficulty.offsetWidth || !difficulty.title || !/^上手(易|适中|难)$/.test(difficulty.textContent)) return false;
            const feeds = ['蛊雕', '九尾狐', '驳'].includes(card.querySelector('strong').innerText);
            if (document.querySelector('#hero-kit-aa-desc').textContent.includes('吸血') !== feeds) return false;
            const cue = document.querySelector('#try-cue').textContent;
            if (!cue || !document.querySelector('#try-skill').getAttribute('aria-label').includes(cue)) return false;
            cues.add(cue);
            for (const key of ['q', 'e', 'f']) {
                const path = document.querySelector('#emblem-' + key + ' path');
                if (!path || path.getTotalLength() < 5) return false;
                paths.add(path.getAttribute('d'));
                labels.add(document.querySelector('#orb-label-' + key).textContent);
            }
        }
        return paths.size === 60 && labels.size === 60 && cues.size === 20;
    }""")
    # Reading the last growth tier must not scroll the controls off the screen.
    press(page, '#hero-orb-f', touch)
    press(page, '.growth summary', touch)
    assert page.locator('.growth[open] .fold').is_visible()
    assert page.locator('#skill-copy').evaluate('''el => {
        el.scrollTop = el.scrollHeight;
        const tier = document.querySelector('#hero-spot-ms-5').getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return r.height >= 44 && tier.top >= r.top && tier.bottom <= r.bottom + 1;
    }''')
    check_hits(page, ['.growth summary', '#hero-orb-e', '#try-skill'])
    press(page, '#hero-orb-e', touch)
    assert page.locator('#skill-copy').evaluate('el => el.scrollTop === 0')
    assert page.locator('#hero-kit-e-name').text_content() == '延年'
    press(page, '.growth summary', touch)
    check_hit(page, '.core-mod-btn[aria-checked="true"]')
    press(page, '#try-skill', touch)
    page.wait_for_function(APP + '.practice?.world?.getLocalMech().heroIdx === 19')
    assert page.locator('#try-cue').text_content() in page.locator('#practice-help').inner_text()
    press(page, '#btn-skill-2', touch)
    page.wait_for_function(APP + '.world.getLocalMech().featHits === 1')
    assert '挡下致命一击' in page.locator('#practice-help').inner_text()
    press(page, '#practice-close', touch)
    page.locator('#practice').wait_for(state='hidden')
    assert page.locator('.hero-card.selected').get_attribute('data-hero-idx') == '19'


def check_room(page, touch):
    roster = roster_order(page, '.hero-card')
    press(page, '#btn-multiplayer', touch)
    page.wait_for_function(APP + '?.multiplayer?.active')
    page.locator('#duel-room').wait_for()
    assert roster_order(page, '.duel-swatch') == roster
    if touch:
        resize(page, 480, 320)
    assert page.locator('.duel-swatch').evaluate_all("""cards => cards.every(card => {
        const r = card.getBoundingClientRect();
        return r.width >= 44 && r.height >= 44 && r.bottom <= innerHeight &&
            card.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })""")
    previous = page.evaluate(APP + '.soloCoreMod')
    for index in (1, 2, 0, previous):
        choice = f'#duel-seal [data-seal="{index}"]'
        check_hit(page, choice)
        press(page, choice, touch)
        assert page.locator(choice).get_attribute('aria-pressed') == 'true'
        assert page.evaluate(APP + '.multiplayer.localProfile.coreMod') == index
    press(page, '.duel-swatch[data-hero-idx="19"]', touch)
    if not touch:
        for key, name in [('ArrowUp', '帝江'), ('ArrowLeft', '诸犍'), ('End', '乘黄')]:
            page.keyboard.press(key)
            assert page.locator('.duel-swatch.selected strong').inner_text() == name
    check_rematch_layout(page, touch)
    press(page, '#duel-back', touch)
    page.locator('#overlay-duel').wait_for(state='hidden')
    if touch:
        resize(page, 640, 360)


def check_split_aim(page, touch):
    press(page, 'button.hero-card[data-hero-idx="1"]', touch)
    press(page, '#try-skill', touch)
    page.wait_for_function(APP + '.practice?.world?.getLocalMech().heroIdx === 1')
    mech = APP + '.practice.world.getLocalMech()'
    origin = page.evaluate(mech + '.x')
    if touch:
        session = page.context.new_cdp_session(page)

        def point(selector, finger):
            box = visible_box(page, selector)
            return dict(id=finger, x=round(box['x'] + box['width']/2), y=round(box['y'] + box['height']/2))

        def drag(event, *points):
            session.send('Input.dispatchTouchEvent', dict(type=event, touchPoints=list(points)))

        stick = point('#joy-pad', 1)
        attack = point('#btn-attack', 2)
        skill = point('#btn-skill-1', 3)
        left = dict(stick, x=stick['x'] - 16)
        right = dict(attack, x=attack['x'] + 28)
        up = dict(skill, y=skill['y'] - 38)
        drag('touchStart', stick)
        drag('touchMove', left)
        # A slow CDP round trip may outlast the hold threshold. Explicitly
        # fire once on auto, then check the next shot after steering right.
        drag('touchStart', left, attack)
        page.wait_for_function(mech + '.attackCombo === 1 && ' + mech + '.input.attackHeld')
        assert page.evaluate(APP + '._basicAim') is None
        assert abs(page.evaluate(mech + '.attackAimAngle')) > .1
        drag('touchMove', left, right)
        page.wait_for_function(APP + '._basicAim === 0 && ' + mech + '.attackCombo === 2')
        assert abs(page.evaluate(mech + '.attackAimAngle')) < .03
        drag('touchEnd', right)
        drag('touchStart', left, skill)
        drag('touchMove', left, up)
        page.wait_for_function(APP + '.renderer._skillAim?.manual')
        assert not page.evaluate(mech + '.input.attackHeld')
        drag('touchEnd', up)
        page.wait_for_function(mech + '.skillCooldowns[0] > 0')
        assert abs(page.evaluate(mech + '.castAimAngle') + 1.571) < .04
        assert page.evaluate(mech + '.moveThrottle') > .3
        drag('touchEnd', left)
        session.detach()
    else:
        page.keyboard.down('a')
        page.mouse.move(1020, 382)
        page.mouse.down()
        page.wait_for_function(mech + '.attackCombo > 0')
        assert abs(page.evaluate(mech + '.attackAimAngle')) < .6
        page.mouse.up()
        page.mouse.move(665, 112)
        page.keyboard.press('q')
        page.wait_for_function(mech + '.skillCooldowns[0] > 0')
        assert page.evaluate(mech + '.castAimAngle') < -.7
        assert page.evaluate(mech + '.moveThrottle') == 1
        page.keyboard.up('a')
    assert abs(page.evaluate(mech + '.targetAngle')) > 3.1
    assert page.evaluate(mech + '.x') < origin
    assert not page.evaluate(mech + '.moveThrottle || ' + mech + '.input.attackHeld')
    assert not page.evaluate(APP + '.renderer._skillAim')
    assert page.evaluate(APP + '._basicAim') is None
    # The strike rhythm reuses one button, including in the narrow touch layout.
    assert page.evaluate('''() => {
        const {hud, practice: {world}} = window.__BATTLE_OF_KUNLUN__;
        const m = world.getLocalMech(), btn = document.querySelector('#btn-attack');
        const name = btn.querySelector('#attack-title');
        const {attackCombo, spellbladeTimer} = m;
        try {
            Object.assign(m, {attackCombo: 2, spellbladeTimer: 1});
            hud.syncSkillPads(world);
            const bar = btn.getBoundingClientRect(), label = name.getBoundingClientRect();
            const fits = name.textContent === '双强化' && btn.classList.contains('combined')
                && btn.querySelectorAll('.aa-combo-pip.lit').length === 3
                && label.width && label.left >= bar.left && label.right <= bar.right
                && label.bottom <= bar.bottom && name.scrollWidth <= name.clientWidth + 1;
            m.spellbladeTimer = m.attackCombo = 0;
            hud.syncSkillPads(world);
            return !!fits && !btn.classList.contains('combined') && !btn.querySelector('.aa-combo-pip.lit');
        } finally {
            Object.assign(m, {attackCombo, spellbladeTimer});
            hud.syncSkillPads(world);
        }
    }''')
    press(page, '#practice-close', touch)


def check_practice(page, touch):
    press(page, 'button.hero-card[data-hero-idx="6"]', touch)
    saved = page.evaluate('JSON.stringify(localStorage)')
    press(page, '#try-skill', touch)
    page.locator('#practice').wait_for()
    page.wait_for_function(APP + '?.practice?.world?.getLocalMech().heroIdx === 6')
    assert count_visible_screen_controls(page) == 1
    initial_zoom = page.evaluate(APP + '.world.camZoom')
    initial_mode = 'clear' if touch else 'standard'
    assert page.evaluate(APP + '.world.cameraMode') == initial_mode
    zooms = {initial_mode: initial_zoom}
    for mode in (('standard', 'wide', 'clear') if touch else ('wide', 'clear', 'standard')):
        if touch:
            press(page, '#practice-camera', True)
        else:
            page.keyboard.press('c')
        page.wait_for_function(APP + f".world.cameraMode === '{mode}'")
        press(page, '#practice-reset', touch)
        assert page.evaluate(APP + '.practice.menu.cameraMode') == mode
        zooms[mode] = page.evaluate(APP + '.world.camZoom')
    assert zooms['clear'] > 1.2
    assert zooms['wide'] < zooms['standard'] < zooms['clear']
    assert zooms['wide'] < zooms['clear'] * .75
    assert page.evaluate(APP + '.world.camZoom') == initial_zoom
    positions = control_positions(page, touch)
    if touch:
        size = page.viewport_size
        check_drag_cancel(page)
        resize(page, size['width'], size['height'])
    check_positioning(page, touch)
    check_body_block(page, touch)
    press(page, '#btn-skill-2', touch)
    page.wait_for_function(APP + '.practice.world.getLocalMech().skillCooldowns[1] > 0')
    advance_practice(page, APP + '.practice.world.getLocalMech().waterPushes === 1')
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
    # Begin at the same damaged outer tower in all three drills. Wait for
    # actual wave contact, not simply the opening damage on its health bar.
    assert page.evaluate(APP + '.practice.tower?.maxHp === 3000 && ' + APP + '.practice.tower.hp === 960')
    assert page.evaluate(APP + '.practice.world.minions.length === 5 && ' +
                         APP + '.practice.world.minions.filter(m => m.ranged).length === 1')
    assert '破甲' not in page.locator('#practice-help').inner_text()
    advance_practice(page, APP + '.practice.tower.hp < 960')
    assert '破甲' in page.locator('#practice-help').inner_text()
    assert page.evaluate(APP + '.world.mechs.length === 2')
    press(page, '#practice-scene', touch)
    page.wait_for_function(APP + ".practice.world.practice.scene === 'defense'")
    assert page.locator('#practice-title').inner_text() == '守门试招'
    if touch:
        resize(page, 480, 270)
        page.wait_for_function('''() => {
            const d = window.__BATTLE_OF_KUNLUN__.practice;
            const r = d.renderer;
            const archer = r.targets.find(t => t.actor === d.world.mechs[1]);
            const bar = document.querySelector('.top-actions').getBoundingClientRect();
            const view = d.canvas.getBoundingClientRect();
            const action = document.querySelector('#btn-recover').getBoundingClientRect();
            return archer && archer.y * view.height / r.logicalH > bar.bottom + 8
                && archer.x * view.width / r.logicalW < action.left - 10;
        }''')
        resize(page, 844, 390)
    assert page.locator('#practice-scene').inner_text() == '练打野'
    assert page.evaluate(APP + '.practice.tower.team === ' + APP + '.world.getLocalMech().team')
    assert page.evaluate(APP + '.world.simTime === 0')
    if touch:
        press(page, '#btn-attack', True)
    else:
        page.keyboard.press('j')
    # Read the first impact in a single animation tick. A saturated runner
    # can miss the entire interval between two strikes across separate RPCs.
    impact = page.wait_for_function("""() => {
        const app = window.__BATTLE_OF_KUNLUN__, w = app.world;
        const p = w.getLocalMech(), gate = app.practice.tower;
        if (p.hp < p.maxHp || w.simTime >= 1.5)
            return [w.simTime, p.hp < p.maxHp, gate.hp, gate.maxHp];
    }""").json_value()
    assert .65 < impact[0] < 1.5 and impact[1:] == [True, 960, 3000], impact
    page.evaluate("""() => {
        const app = window.__BATTLE_OF_KUNLUN__, old = app.world;
        document.querySelector('#practice-reset').addEventListener('click', () => {
            window.didReset = app.world !== old && app.world.simTime === 0;
        }, {once: true});
    }""")
    press(page, '#practice-reset', touch)
    assert page.evaluate('window.didReset'), 'reset must replace the defense drill at time zero'
    press(page, '#practice-scene', touch)
    page.wait_for_function(APP + '.practice.camp?.alive')
    advance_practice(page, APP + '.world.getLocalMech().hp < ' + APP + '.world.getLocalMech().maxHp')
    assert page.evaluate(APP + '.practice.camp.hp === ' + APP + '.practice.camp.maxHp')
    assert page.locator('#hud-tier-badge').inner_text() == '1级'
    origin = page.evaluate('[{0}.world.getLocalMech().x, {0}.world.getLocalMech().y]'.format(APP))
    page.keyboard.down('j')
    advance_practice(page, APP + '.world.getLocalMech().blueBuffTimer > 0')
    page.keyboard.up('j')
    assert page.locator('#hud-tier-badge').inner_text() == '2级'
    assert page.locator('#hud-length').inner_text() == '1/6'
    # The thunder sweep clears both small birds without a second blessing.
    assert page.evaluate(APP + '.world.neutrals.filter(n => n.parentId === ' +
                         APP + '.practice.camp.id && !n.alive).length') == 2
    assert page.evaluate(APP + '.practice.camp.dropTime === 0')
    assert origin == page.evaluate('[{0}.world.getLocalMech().x, {0}.world.getLocalMech().y]'.format(APP))
    assert '回气加快' in page.locator('#practice-help').inner_text()
    press(page, '#practice-reset', touch)
    assert page.locator('#hud-tier-badge').inner_text() == '1级'
    press(page, '#practice-scene', touch)
    assert page.locator('#practice-title').inner_text() == '夺牙试招'
    page.keyboard.down('j')
    advance_practice(page, APP + '.practice.camp.dropTime > 0')
    page.keyboard.up('j')
    advance_practice(page, APP + '.practice.camp.dropTime < 10.5')
    assert page.evaluate('!' + APP + '.world.getLocalMech().overlordBuffTimer')
    page.keyboard.down('w')
    page.keyboard.down('d')
    advance_practice(page, APP + '.world.getLocalMech().overlordBuffTimer > 0')
    page.keyboard.up('w')
    page.keyboard.up('d')
    assert page.evaluate(APP + '.practice.camp.dropTime === 0')
    assert '持牙' in page.locator('#practice-help').inner_text()
    press(page, '#practice-reset', touch)
    assert page.evaluate('!' + APP + '.world.getLocalMech().overlordBuffTimer')
    advance_practice(page, APP + '.practice.camp?.strike?.remaining > 0')
    assert page.evaluate(APP + '.practice.camp.aggroTargetId === ' + APP + '.world.mechs[1].id')
    # Drag the enemy into the pit. The same last hit from outside should
    # lose the fang when we choose not to step into the circle.
    check_positioning(page, touch, contest=True)
    page.keyboard.down('j')
    advance_practice(page, APP + '.practice.camp.dropTime > 0')
    page.keyboard.up('j')
    advance_practice(page, APP + '.world.mechs[1].overlordBuffTimer > 0')
    assert '对手夺牙' in page.locator('#practice-help').inner_text()
    assert page.evaluate('!' + APP + '.world.getLocalMech().overlordBuffTimer')
    press(page, '#practice-scene', touch)
    assert page.locator('#practice-title').inner_text() == '云门试招'
    assert page.locator('#practice-rule').text_content() == '5 秒冷却'
    assert '穷奇' in page.locator('#portal-exit').inner_text()
    assert page.locator('#btn-portal').is_enabled()
    assert not page.locator('#btn-recall').is_visible()
    at_gate = '''id => {
        const w = window.__BATTLE_OF_KUNLUN__.world;
        const p = w.getLocalMech(), gate = w.portals[id];
        return Math.hypot(p.x - gate.x, p.y - gate.y) <= gate.r;
    }'''
    assert page.evaluate(at_gate, 0)
    if touch:
        press(page, '#btn-portal', True)
    else:
        page.keyboard.press('g')
    page.wait_for_function(at_gate, arg=1)
    assert not page.evaluate(at_gate, 0)
    assert page.evaluate(APP + '.world.portals.every(gate => gate.cd > 0)')
    assert page.locator('#btn-portal').is_disabled()
    assert '烛龙' in page.locator('#portal-exit').inner_text()
    press(page, '#practice-scene', touch)
    assert page.locator('#practice-title').inner_text() == '弱水试招'
    assert page.locator('#practice-rule').text_content() == '技能免冷却'
    assert not page.locator('#btn-portal').is_visible()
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
    # Check the actual caption in combat. A visible 48px button can still
    # paint its last character outside the hit area when nowrap wins.
    assert toggle.evaluate("""button => {
        const bounds = button.getBoundingClientRect(), range = document.createRange();
        range.selectNodeContents(button);
        const lines = Array.from(range.getClientRects());
        return bounds.width >= 44 && bounds.height >= 44
            && button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight
            && lines.length === 2 && lines[1].top > lines[0].top
            && Math.abs(lines[0].width - lines[1].width) <= 1
            && lines.every(r => r.left >= bounds.left && r.right <= bounds.right
                && r.top >= bounds.top && r.bottom <= bounds.bottom
                && Math.abs(r.left + r.width / 2 - bounds.left - bounds.width / 2) < 1);
    }"""), page.viewport_size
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
    for width, height in [(480, 270), (480, 320), (568, 320), (640, 360), (844, 390)]:
        resize(page, width, height)
        check_hits(page, ['#hud-strip', '#btn-pause', '#btn-recover', '#btn-recall', '#btn-skill-1',
                         '#btn-skill-2', '#btn-phase', '#btn-attack', '#btn-ai', '#quick-signal',
                         *(['#btn-ai-stance', '#btn-ai-takeover'] if auto else ['#assist-hint'])], minimum=44)
        assert page.evaluate("""() => {
            const box = s => document.querySelector(s).getBoundingClientRect();
            const score = box('#hud-strip'), controls = box('.top-actions');
            const dock = box('.battle-dock'), map = box('#minimap-space');
            const r = window.__BATTLE_OF_KUNLUN__.renderer, m = r.minimapRect;
            const stick = box('#joy-idle-guide'), actions = box('.pilot-actions');
            const pads = Array.from(document.querySelectorAll('.skill-pad'), el => el.getBoundingClientRect());
            const recall = box('#btn-recall');
            const right = Math.min(actions.left, controls.left, ...pads.map(p => p.left));
            const left = Math.max(map.right, dock.right, score.right, stick.right);
            const clear = (a, b) => a.left >= b.right || a.right <= b.left || a.top >= b.bottom || a.bottom <= b.top;
            return map.bottom <= score.top && score.bottom <= dock.top && dock.bottom <= stick.top
                && controls.bottom <= 96 && controls.right >= innerWidth - 12
                && right - left >= Math.min(innerHeight * .89, innerWidth * .43)
                && pads.every(p => clear(p, controls) && clear(p, actions) && clear(p, recall))
                && Math.abs(m.x * innerWidth / r.logicalW - map.left) < 1
                && Math.abs(m.w * innerWidth / r.logicalW - map.width) < 1
                && ['#hud-clock', '#hud-objective', '#hud-team-score', '#hud-hp-text', '.hud-base-val'].every(s => {
                    const el = document.querySelector(s);
                    return el.clientWidth && el.scrollWidth <= el.clientWidth + 1;
                });
        }"""), (page.viewport_size, auto)


def check_ai_controls(page):
    press(page, '#btn-ai', True)
    page.wait_for_function(APP + '.world.aiEnabled')
    check_landscape_hud(page, auto=True)
    stance = page.evaluate(APP + '.world.aiStance')
    press(page, '#btn-ai-stance', True)
    assert stance != page.evaluate(APP + '.world.aiStance')
    press(page, '#btn-ai-takeover', True)
    page.wait_for_function('!' + APP + '.world.aiEnabled')
    press(page, '#hud-strip', True)
    visible_box(page, '#hud-score')
    check_tactical_map(page)


def check_tactical_map(page):
    # At 844x390 the panel fits both views, including all ten portraits.
    def loaded():
        page.wait_for_function('''() => {
            const c = document.getElementById('tactical-map');
            return c.clientWidth && c.getContext('2d').getImageData(48, 48, 1, 1).data[3];
        }''')
        box = visible_box(page, '#tactical-map')
        assert box['width'] >= 200 and abs(box['width'] - box['height']) < 1, box
        figures = page.evaluate('''() => ['ally','enemy'].flatMap(side =>
            ['towers','jade'].map(stat => document.getElementById('lb-' + side + '-' + stat).innerText))''')
        assert all(n.isdigit() for n in figures), figures

    def check_names():
        # Exercise a crowded online roster without joining a public room,
        # changing any combat stats or keeping a fixture between frames.
        assert page.evaluate('''() => {
            const { hud, world } = window.__BATTLE_OF_KUNLUN__;
            const entries = world.getLeaderboardEntries().map((m, i) => ({
                ...m, isHuman: true, name: '金羽', heroName: '文鳐鱼', level: 12,
                kills: 10, deaths: 11, assists: 12, damageDealt: 13063,
                coreMod: i % 3, healingDone: 16808, allyHealing: 15343,
                alive: false, respawnTimer: 13, mvpBadge: m.isSelf ? 'MVP' : 'SVP'
            }));
            const sample = Object.create(world);
            sample.getLeaderboardEntries = () => entries;
            const list = document.querySelector('#lb-body');
            try {
                hud.syncLeaderboard(sample, true);
                const rows = [...list.querySelectorAll('.lb-row')];
                return rows.length === 10 && list.scrollHeight <= list.clientHeight + 1 &&
                    rows.every(row => row.querySelector('.lb-name').textContent === '文鳐鱼' &&
                        row.querySelector('.lb-alias').textContent === '金羽' &&
                        row.querySelector('.lb-aid').textContent === '15343' &&
                        row.querySelector('.lb-heal').textContent === '16808' &&
                        ['狂袭', '磐石', '乘风'].includes(row.querySelector('.lb-seal').textContent) &&
                        row.querySelector('.lb-respawn-tag').textContent === '13s' &&
                        [...row.querySelectorAll('.lb-primary, .lb-alias, .lb-kda, .lb-hero, .lb-dmg, .lb-aid, .lb-heal, .lb-seal')].every(el =>
                            el.scrollWidth <= el.clientWidth + 1));
            } finally {
                hud.syncLeaderboard(world, true);
            }
        }'''), page.viewport_size

    def check_log():
        check_hit(page, '#btn-lb-log')
        toggle = page.locator('#btn-lb-log')
        press(page, '#btn-lb-log', True)
        assert page.locator('#lb-body').is_hidden()
        assert toggle.get_attribute('aria-expanded') == 'true'
        assert visible_box(page, '#log-list')['height'] >= 52
        for kind in ['status', 'boss', 'wild', 'hero', 'all']:
            tab = page.locator(f'.log-filters [data-kind={kind}]')
            press(page, f'.log-filters [data-kind={kind}]', True)
            assert tab.get_attribute('aria-pressed') == 'true'
            if kind == 'status':
                assert page.locator('#log-list').get_attribute('aria-label') == '当前可见状态'
                river = page.locator('#log-list .status-line').first
                assert '弱水' in river.inner_text()
                assert river.evaluate('line => [...line.children].every(s => s.scrollWidth <= s.clientWidth + 1)')
        press(page, '#btn-lb-log', True)
        assert page.locator('#lb-body').is_visible()
        assert page.locator('#battle-log').is_hidden()

    loaded()
    check_names()
    check_log()
    assert page.locator('#lb-body .lb-portrait').count() == 10
    assert page.locator('#btn-lb-map').is_hidden()
    for width in (568, 480):
        resize(page, width, 320)
        if width == 480:
            check_log()
        check_hit(page, '#btn-lb-map')
        toggle = page.locator('#btn-lb-map')
        before = visible_box(page, '#btn-lb-map')
        assert min(before['width'], before['height']) >= 44
        assert page.locator('#tactical-map').is_hidden()
        assert page.locator('#lb-body').is_visible()
        check_names()
        press(page, '#btn-lb-map', True)
        assert toggle.get_attribute('aria-expanded') == 'true'
        assert page.locator('#lb-body').is_hidden()
        loaded()
        assert before == visible_box(page, '#btn-lb-map')
        press(page, '#map-target', True)
        check_hits(page, [f'[data-signal={kind}]' for kind in ('rally', 'attack', 'retreat')])
        if width == 568:
            press(page, '#btn-lb-map', True)
            assert toggle.get_attribute('aria-expanded') == 'false'
    press(page, '#btn-lb-toggle', True)
    page.locator('#arena-leaderboard').wait_for(state='hidden')
    # Closing from the map should reopen at the roster.
    press(page, '#hud-strip', True)
    assert page.locator('#lb-body').is_visible() and page.locator('#tactical-map').is_hidden()
    press(page, '#btn-lb-toggle', True)
    page.locator('#arena-leaderboard').wait_for(state='hidden')
    resize(page, 844, 390)


def check_drag_cancel(page, mirrored=False):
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
    drag('touchMove', {'x': start['x'] + (31 if mirrored else -31), 'y': start['y'] - 31})
    page.wait_for_function(APP + '.renderer._skillAim?.manual')
    assert not page.evaluate(APP + '.renderer._skillAim.cancelled')
    # Aim is already in world coordinates. Project it back through the
    # assigned team's half-turn before comparing it with the thumb.
    assert page.evaluate('''right => {
        const a = window.__BATTLE_OF_KUNLUN__, angle = a.renderer._skillAim.angle;
        const sign = a.world.getLocalMech().team === 1 ? -1 : 1;
        return sign * Math.sin(angle) < 0 && (sign * Math.cos(angle) > 0) === right;
    }''', mirrored)
    assert visible_box(page, '#hud-hero-bar') == hp
    drag('touchMove', center('#skill-cancel-zone'))
    page.wait_for_function(APP + '.renderer._skillAim?.cancelled')
    drag('touchEnd')
    session.detach()
    page.wait_for_function('!' + APP + '.renderer._skillAim')
    assert page.evaluate(APP + '.world.getLocalMech().skillCooldowns[1] <= 0')


def check_map_drag(page):
    # Real Chromium contacts dispatch both pointer and touch events.
    session = page.context.new_cdp_session(page)
    box = visible_box(page, '#minimap-space')

    def press_map(event, x=0, y=0):
        point = {'x': box['x'] + box['width'] * x, 'y': box['y'] + box['height'] * y}
        session.send('Input.dispatchTouchEvent', {
            'type': event, 'touchPoints': [] if event in ['touchEnd', 'touchCancel'] else [point],
        })

    try:
        for end in ('touchEnd', 'touchCancel'):
            press_map('touchStart', .88, .12)
            page.wait_for_function(APP + '.world._camPeek?.active')
            press_map('touchMove', .16, .84)
            page.wait_for_function('''() => {
                const w = window.__BATTLE_OF_KUNLUN__.world, peek = w._camPeek;
                return peek && (w.getLocalMech().team
                    ? peek.x > w.worldW * .75 && peek.y < w.worldH * .25
                    : peek.x < w.worldW * .25 && peek.y > w.worldH * .75);
            }''')
            assert page.evaluate('''() => {
                const {world, input} = window.__BATTLE_OF_KUNLUN__;
                return world.awaitingPilot && !input._moveSources.swipe.active;
            }''')
            press_map(end)
            page.wait_for_function('!' + APP + '.world._camPeek')
            assert page.evaluate('''() => {
                const {world, input} = window.__BATTLE_OF_KUNLUN__, me = world.getLocalMech();
                return !input._moveSources.swipe.active && world.awaitingPilot &&
                    Math.hypot(world.camX - me.x, world.camY - me.y) < 280;
            }''')
    finally:
        session.detach()


def check_moving_stick(page, mirrored=False):
    session = page.context.new_cdp_session(page)
    area = visible_box(page, '#joy-idle-guide')
    radar = visible_box(page, '#minimap-space')

    def drag(event, *points):
        session.send('Input.dispatchTouchEvent', {'type': event, 'touchPoints': list(points)})

    start = {'id': 3, 'x': area['x'] + area['width'] / 2, 'y': area['y'] + area['height'] / 2}
    moved = {'id': 3, 'x': start['x'] + (-77 if mirrored else 77), 'y': start['y'] - 46}
    peek = {'id': 9, 'x': radar['x'] + radar['width'] * .87, 'y': radar['y'] + radar['height'] * .15}
    try:
        drag('touchStart', start)
        drag('touchMove', moved)
        page.wait_for_function("""() => {
            const a = window.__BATTLE_OF_KUNLUN__, box = a._hudLayout.movingStick;
            const dom = document.getElementById('joy-base').getBoundingClientRect();
            return a.input.joyOrigin && a.input._moveSources.joy.active &&
                Math.abs(box.x * innerWidth / a.renderer.logicalW - dom.x) < 1 &&
                Math.abs(box.y * innerHeight / a.renderer.logicalH - dom.y) < 1;
        }""")
        if mirrored:
            assert page.evaluate('Math.cos(' + APP + '.input._moveSources.joy.angle) < 0')
        drag('touchStart', moved, peek)
        page.wait_for_function(APP + '.world._camPeek?.active')
        assert page.evaluate(APP + '.input._moveSources.joy.active')
        assert not page.evaluate(APP + '.input._moveSources.swipe.active')
        drag('touchEnd')
        page.wait_for_function("""() => {
            const a = window.__BATTLE_OF_KUNLUN__;
            return !a.input.joyOrigin && !a.input._moveSources.joy.active && !a.world._camPeek;
        }""")
    finally:
        session.detach()


def check_hud_insets(page):
    # Moving browser chrome can change only the insets, with no window resize.
    session = page.context.new_cdp_session(page)
    session.send('DOM.enable')
    session.send('CSS.enable')
    for top, bottom in [(0, 21), (13, 21), (0, 0)]:
        session.send('Emulation.setSafeAreaInsetsOverride', {'insets': {'top': top, 'bottom': bottom}})
        page.wait_for_function("""([top, bottom]) => {
            const r = window.__BATTLE_OF_KUNLUN__.renderer, layout = window.__BATTLE_OF_KUNLUN__._hudLayout;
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


def check_observer(page, touch):
    # Hold the clock at the fountain so a press, a live stat refresh and
    # a revival all work without waiting for a particular battle outcome.
    ally = page.evaluate('''() => {
        const {world: w} = window.__BATTLE_OF_KUNLUN__, me = w.getLocalMech();
        const a = w.mechs.find(m => m !== me && m.team === me.team);
        const saved = [a.id, a.x, a.y, a.heroIdx, w.banner];
        Object.assign(me, {dead: true, respawnTimer: 9});
        Object.assign(a, {x: w.worldW / 2, y: w.worldH / 2});
        return saved;
    }''')
    try:
        box = visible_box(page, '#minimap-space')
        point = (box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        (page.touchscreen.tap if touch else page.mouse.click)(*point)
        assert page.evaluate(APP + '.world._camAlly') == ally[3]
        if not touch:
            page.keyboard.press('Tab')
            assert page.evaluate(APP + '.world._camAlly') not in (ally[3], None)
            page.keyboard.press('Space')
            assert page.evaluate(APP + '.world._camAlly') is None
            page.keyboard.press('i')
        else:
            press(page, '#hud-strip', True)
        enemy = page.locator('#lb-body .lb-row.is-enemy').first
        (enemy.tap if touch else enemy.click)()
        assert page.locator('.lb-insight').inner_text().strip()
        assert page.locator('.lb-follow').is_hidden()
        friend = page.locator('#lb-body .lb-row.is-ally:not(.is-self)').first
        (friend.tap if touch else friend.click)()
        assert page.locator('.lb-insight').count() == 1
        assert page.evaluate('''() => {
            const {hud, world} = window.__BATTLE_OF_KUNLUN__;
            const row = hud.lbInsight.row;
            hud._cache.lbHtml = '';
            hud.syncLeaderboard(world);
            const el = document.getElementById('lb-body');
            return row.isConnected && row.getAttribute('aria-expanded') === 'true' &&
                el.scrollWidth <= el.clientWidth + 1;
        }''')
        press(page, '.lb-follow', touch)
        assert page.evaluate(APP + '.world._camAlly') is not None
        assert not page.evaluate(APP + '.hud.leaderboardExpanded')
    finally:
        page.evaluate('''([id, x, y, _, banner]) => {
            const {world: w} = window.__BATTLE_OF_KUNLUN__;
            Object.assign(w.mechs.find(m => m.id === id), {x, y});
            Object.assign(w.getLocalMech(), {dead: false, respawnTimer: 0});
            w.updateCamera(.01);
            w.banner = banner;
        }''', ally)
    assert page.evaluate(APP + '.world._camAlly') is None


def check_quick_orders(page, touch, mirrored=False):
    if not mirrored:
        check_observer(page, touch)
    pilot = APP + '.world.getLocalMech()'
    signal = APP + '.world.teamSignals[' + pilot + '.team]'
    if touch:
        check_hit(page, '#quick-signal')
        rect = page.locator('#quick-signal').bounding_box()
        assert min(rect['width'], rect['height']) >= 44
        x, y = rect['x'] + rect['width'] / 2, rect['y'] + rect['height'] / 2
        session = page.context.new_cdp_session(page)
        try:
            page.evaluate('''() => {
                const {world} = window.__BATTLE_OF_KUNLUN__;
                Object.assign(world.getLocalMech(), {dead: true, respawnTimer: 12});
                world.setCameraPeek({active: true, x: 2100, y: 935});
            }''')
            for cancel in (True, False):
                def touch_event(kind, points):
                    session.send('Input.dispatchTouchEvent', dict(type=kind, touchPoints=points))
                touch_event('touchStart', [dict(x=x, y=y)])
                touch_event('touchMove', [dict(x=x + (40 if mirrored else -40), y=y + 34)])
                page.wait_for_selector('#quick-signal[data-pick="retreat"]')
                touch_event('touchCancel' if cancel else 'touchEnd', [])
                page.wait_for_selector('#quick-signal[data-pick]', state='detached')
                if cancel:
                    assert not page.evaluate(signal)
            page.wait_for_function(signal + '?.kind === "retreat"')
            point = page.evaluate(signal)
            assert (point['x'], point['y']) == (2100, 935), point
        finally:
            page.evaluate('''() => {
                const {world} = window.__BATTLE_OF_KUNLUN__;
                world.setCameraPeek(null);
                Object.assign(world.getLocalMech(), {dead: false, respawnTimer: 0});
            }''')
            session.detach()
    else:
        assert not page.locator('#quick-signal').is_visible()
        assert page.evaluate(APP + '.clickMove')
        rect = page.locator('#game-canvas').bounding_box()
        x, y = rect['x'] + rect['width'] * .61, rect['y'] + rect['height'] * .45
        page.keyboard.down('Alt')
        page.mouse.click(x, y)
        page.keyboard.up('Alt')
        page.wait_for_function(signal + '?.kind === "rally"')
        assert not page.evaluate(pilot + '.input.attackHeld')
        pre = page.evaluate(pilot + '.skillCooldowns[2]')
        page.keyboard.press('Space')
        assert page.evaluate(APP + '.input._keyAimSlot === null')
        assert page.evaluate(pilot + '.skillCooldowns[2]') == pre
        press(page, '#arena-settings summary', False)
        press(page, '#btn-key-layout', False)
        assert page.locator('#btn-phase').get_attribute('aria-keyshortcuts') == 'R'
        assert page.locator('#btn-attack .skill-keycap').text_content() == 'E'
        # Exercise real keydown/up and cancellation, observing orders before
        # the simulation consumes them. Leave the match untouched for HUD tests.
        page.evaluate('''() => {
            const {input} = window.__BATTLE_OF_KUNLUN__;
            window.orders = [];
            window.bound = {};
            for (const name of ['onSkill','onRecover','onPortal','onRestart']) {
                bound[name] = input[name];
                input[name] = slot => orders.push(name === 'onSkill' ? slot : name);
            }
        }''')
        for key in ('q', 'w', 'r', 'd', 'f'):
            page.keyboard.press(key)
        assert page.evaluate('orders') == [0, 1, 2, 'onRecover', 'onPortal']
        page.evaluate('Object.assign(window.__BATTLE_OF_KUNLUN__.input, bound); void 0')
        if not page.locator('#arena-settings').evaluate('el => el.open'):
            press(page, '#arena-settings summary', False)
        press(page, '#btn-key-layout', False)
        assert page.locator('#btn-phase').get_attribute('aria-keyshortcuts') == 'F'
        if page.locator('#arena-settings').evaluate('el => el.open'):
            press(page, '#arena-settings summary', False)
    assert not page.evaluate(APP + '.hud.leaderboardExpanded')


def check_clock(page):
    # Stationary clock in the top corner. The forecast has its own space
    # and the live weather glyph stays clear of a double-digit minute.
    assert page.evaluate("""() => {
        const {hud, world, theater} = window.__BATTLE_OF_KUNLUN__;
        const weather = world.weather;
        const clock = document.querySelector('#hud-clock');
        const goal = document.querySelector('#hud-objective');
        const next = document.querySelector('#hud-forecast');
        try {
            world.weather = {...weather, condition: 'storm', conditionAge: 1, remaining: 3, next: '雨歇', arrival: 20};
            hud.syncHUD(world, {matchTimeMs: 678000});
            const stamp = document.createRange();
            stamp.selectNodeContents(clock);
            const mark = getComputedStyle(clock, '::before');
            const edge = clock.getBoundingClientRect().left + parseFloat(mark.left) + parseFloat(mark.width);
            const readable = clock.dataset.weather === '雷' && clock.textContent === '11:18' &&
                stamp.getBoundingClientRect().left >= edge + 2 &&
                goal.innerText.includes('雷') && next.innerText === '歇3s' &&
                clock.clientWidth >= clock.scrollWidth && [goal, next].every(e => e.clientWidth >= e.scrollWidth - 1);
            // On an actual weather transition give one clear instruction
            // in the free space between the two HUD corners.
            theater.calls.clear();
            theater.calls.update(world, .03);
            hud.syncHUD(world, {matchTimeMs: 678000, skyAnnounced: theater.calls.channel === 'sky'});
            const line = theater.chapter, box = line.getBoundingClientRect();
            return readable && line.dataset.call === 'sky' && line.textContent.includes('上岸') &&
                getComputedStyle(line).visibility === 'visible' && box.width > 0 &&
                box.left > clock.getBoundingClientRect().right && box.right <= innerWidth &&
                !goal.classList.contains('sky-hint') && next.innerText === '歇3s';
        } finally {
            world.weather = weather;
            theater.calls.clear();
            hud.syncHUD(world);
        }
    }""")


def check_match(page, touch, training=None):
    press(page, '#btn-start', touch)
    page.wait_for_function(APP + ".world?.state === 'playing'")
    assert page.locator('.practice-only:visible').count() == 0
    assert page.locator('#btn-recall').is_disabled()
    if training:
        for name, rect in control_positions(page, touch).items():
            assert all(abs(v - training[name][k]) < 1 for k, v in rect.items()), (name, rect, training[name])
        assert page.locator('#hud-length').inner_text() == '0/4'
    assert not page.evaluate('!!window.requestedOrientation || !!document.fullscreenElement')
    assert not page.evaluate("document.documentElement.classList.contains('auto-landscape')")
    check_quick_orders(page, touch)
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
    page.wait_for_function(APP + ".world.state === 'playing' && " + APP + '.world?.awaitingPilot')
    assert t == page.evaluate(APP + '.world.simTime')
    # Measure while the match awaits input. A live fight can kill the pilot
    # between viewports and correctly hide the follow button until respawn.
    check_fullscreen(page, touch)
    check_clock(page)
    if touch:
        check_hud_insets(page)
        check_landscape_hud(page, auto=False)
        check_drag_cancel(page)
        check_map_drag(page)
        assert t == page.evaluate(APP + '.world.simTime')
    # At the new opening both sides are in their spring. Walk out in
    # screen space (also on the mirrored team) before channeling.
    page.keyboard.down('w')
    page.wait_for_function("!document.querySelector('#btn-recall').disabled")
    page.keyboard.up('w')
    page.wait_for_function(APP + '.world.getLocalMech().moveThrottle === 0')
    t = page.evaluate(APP + '.world.simTime')
    if touch:
        press(page, '#btn-recall', True)
    else:
        page.keyboard.press('z')
    page.wait_for_function(APP + '.world.getLocalMech().recallTimer > 0')
    assert page.locator('#recall-action').inner_text() == '取消'
    page.keyboard.down('w')
    page.wait_for_function(APP + '.world.getLocalMech().recallTimer === 0')
    page.wait_for_function(APP + '.world.simTime > ' + str(t + .12))
    page.keyboard.up('w')
    assert page.evaluate(APP + '.world.getLocalMech().skillCooldowns[1] <= 0')
    if touch:
        check_moving_stick(page)
        check_ai_controls(page)
    else:
        # A heading or ultimate pad may still own keyboard focus. Mouse
        # orders return to the field before the next Space key arrives.
        rect = page.locator('#game-canvas').bounding_box()
        x, y = rect['x'] + .66 * rect['width'], rect['y'] + .32 * rect['height']
        pilot = APP + '.world.getLocalMech()'
        before = page.evaluate(pilot + '.skillCooldowns[2]')
        for control in ['#arena-settings summary', '#btn-phase']:
            page.locator(control).focus()
            assert page.evaluate('s => document.activeElement.matches(s)', control)
            page.mouse.click(x, y, button='right')
            assert page.evaluate(APP + '.input.destination !== null')
            assert page.evaluate('document.activeElement.id === "game-canvas"')
            page.keyboard.press('Space')
            assert page.evaluate(APP + '.input.destination === null')
            assert not page.evaluate('document.querySelector("#arena-settings").open')
        page.locator('#btn-phase').focus()
        page.keyboard.down('a')
        assert page.evaluate('document.activeElement.id === "game-canvas"')
        page.keyboard.up('a')
        page.keyboard.press('Space')
        t = page.evaluate(APP + '.world.simTime')
        page.wait_for_function('t => ' + APP + '.world.simTime > t + .1', arg=t)
        assert page.evaluate(pilot + '.skillCooldowns[2]') <= before


def check_invite_layout(page, url):
    # Render a host invitation without opening a public room. The browser
    # denies both clipboard methods so both manual copy paths are exercised.
    code = 'KUNLUN1912345678'
    link = url + '#room=' + code
    resize(page, 480, 320)
    page.evaluate("""([code, link]) => {
        const room = window.__BATTLE_OF_KUNLUN__.multiplayer;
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


def check_impact_edges(page):
    # Four separated wave meshes can still read as a single hoop. Check
    # pixels after compositing, not only the individual Canvas paths.
    rings = page.evaluate("""async () => {
        const api = await import(document.querySelector('script[type=module]').src);
        const { drawShockwaves } = await api.loadBattle();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 448;
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        const rays = Array.from({length: 72}, (_, i) => {
            const a = i * Math.PI / 36;
            return [Math.cos(a), Math.sin(a)];
        });
        const failures = [];
        for (const style of ['flood', 'flood_e', 'frost', 'tide', 'venom', 'venom_q', 'venom_e',
                'shield', 'warden', 'warden_e', 'gold', 'heal', 'longevity', 'shadow', 'dance']) {
            for (const t of [.12, .32, .55, .69]) {
                ctx.clearRect(0, 0, 448, 448);
                const radius = 180 - 168 * Math.exp(-4.5 * t);
                const wave = {style, x: 224, y: 224, maxRadius: 180, radius, maxAlpha: 1, alpha: 1-t};
                drawShockwaves(ctx, [wave], {inView: () => true});
                const pixels = ctx.getImageData(0, 0, 448, 448).data;
                let widest = 0;
                for (let r = 48; r <= 205; r += 3) {
                    let hits = 0;
                    for (const [dx, dy] of rays) {
                        for (let d = r-3; d <= r+3; d++) {
                            const index = 4 * (448 * Math.round(224 + d*dy) + Math.round(224 + d*dx));
                            if (pixels[index+3] > 105 && pixels[index]+pixels[index+1]+pixels[index+2] > 345) {
                                hits++;
                                break;
                            }
                        }
                    }
                    widest = Math.max(widest, hits);
                }
                if (widest >= .7 * rays.length) failures.push({style, t, widest});
            }
        }
        return failures;
    }""")
    assert not rings, rings


def open_offline_scene(page, link):
    # Navigation, SW delivery and scene construction are all real. Each
    # caller waits for the actual playable state, independent of onload.
    response = page.goto(link, wait_until='commit')
    assert response.ok and response.from_service_worker


def check_mountain_weather(page, url, touch):
    open_offline_scene(page, url + '?roam=夫诸&site=crag&weather=storm')
    page.wait_for_function(APP + '?.world?.practice?.roam?.hold && ' + APP + '.world.weather.condition === "storm"')
    assert page.locator('#practice-title').inner_text() == '章莪·雷雨'
    assert page.evaluate(APP + '.world.weather.rain === 1 && ' + APP + '.world.weather.strength === 1')
    # Thunderstorms wet the seam, so a lone F suffices. The reverse
    # operation still requires a free passage when the stone lands.
    if touch:
        press(page, '#btn-phase', True)
    else:
        page.keyboard.press('f')
    page.wait_for_function(APP + '.world.openPasses === 16')
    press(page, '#practice-scene', touch)
    check_hit(page, '#atlas-weather')
    t = page.evaluate(APP + '.world.simTime')
    for key in ['wind', 'mist', 'snow']:
        page.locator('#atlas-weather').select_option(value=key)
        assert page.evaluate(APP + '.world.weather.condition') == key
        assert page.evaluate(APP + '.world.openPasses') == 16
    assert page.evaluate("async () => (await fetch('./art/frost.webp')).ok")
    assert page.evaluate("async () => (await (await fetch('./art/relief.json')).json()).sections.length > 0")
    page.locator('#atlas-traveller').select_option(label='精卫')
    assert t == page.evaluate(APP + '.world.simTime')
    press(page, '#atlas-close', touch)
    page.wait_for_function(APP + '.world.simTime > ' + str(t))
    page.wait_for_function(APP + '.renderer._snow.tile?.gates === 16')
    if touch:
        press(page, '#btn-skill-1', True)
    else:
        page.keyboard.press('q')
    page.wait_for_function(APP + '.world.openPasses === 0')
    assert page.evaluate(APP + '.world.weather.condition') == 'snow'
    page.wait_for_function(APP + '.renderer._snow.tile?.gates === 0')
    if not touch:
        check_impact_edges(page)
    press(page, '#practice-close', touch)

    # On the outer approach the wet pass feeds a second route. Reversing
    # the current must not reset the cut or the traveller's ability to seal it.
    if touch:
        open_offline_scene(page, url + '?roam=夫诸&site=jade&weather=storm')
        page.wait_for_function(APP + '?.world?.practice?.roam?.hold && ' + APP + '.world.weather.condition === "storm"')
        assert page.locator('#practice-title').inner_text() == '青丘·雷雨'
        assert page.evaluate(APP + '.world.openPasses') == 0
        press(page, '#btn-phase', True)
        page.wait_for_function(APP + '.world.openPasses === 1')
        press(page, '#practice-scene', True)
        page.locator('#atlas-weather').select_option(value='break')
        page.locator('#atlas-traveller').select_option(label='精卫')
        press(page, '#atlas-close', True)
        assert page.evaluate(APP + '.world.openPasses') == 1
        assert page.locator('#practice-title').inner_text() == '青丘·雨歇'
        press(page, '#btn-skill-1', True)
        page.wait_for_function(APP + '.world.openPasses === 0')
        press(page, '#practice-close', True)


def check_study_links(page, url, touch):
    # Offline links use the existing shell. A lesson is a temporary hero choice.
    page.goto(url)
    press(page, 'button.hero-card[data-hero-idx="7"]', touch)
    open_offline_scene(page, url + '?lesson=夔')
    page.wait_for_function(APP + '?.practice?.lesson?.mode === "watch"')
    assert page.locator('#combo-keys kbd').all_text_contents() == ['E', 'Q']
    press(page, '#practice-close', touch)
    assert page.evaluate(APP + '.soloHeroIdx === 6')
    for subject, keys in [('J', 'J'), ('trait', 'EQF'), ('counter', 'FEQ'), ('special', 'QE')]:
        open_offline_scene(page, url + '?lesson=夔&show=' + subject)
        page.wait_for_function(APP + '?.practice?.lesson?.mode === "watch"')
        assert page.locator('#combo-keys kbd').all_text_contents() == list(keys)
        press(page, '#practice-close', touch)
    open_offline_scene(page, url + '?observe=1')
    page.wait_for_function(APP + '?.practice?.camp?.kind === "blue_buff"')
    assert page.evaluate(APP + '.soloHeroIdx === 7')
    press(page, '#practice-close', touch)
    open_offline_scene(page, url + '?observe=何罗鱼')
    page.wait_for_function(APP + '?.practice?.camp?.kind === "heluo"')
    assert page.evaluate(APP + '.soloHeroIdx === 7')
    assert page.locator('#practice-tide').inner_text() == '雨歇'
    press(page, '#practice-close', touch)
    open_offline_scene(page, url + '?roam=文鳐鱼')
    page.wait_for_function(APP + '?.world?.practice?.roam?.site === "mulberry"')
    press(page, '#practice-scene', touch)
    page.locator('#valley-atlas[open]').wait_for()
    t = page.evaluate(APP + '.world.simTime')
    press(page, '#atlas-hour', touch)
    press(page, '#atlas-spots [data-site="jade"]', touch)
    assert page.locator('#atlas-name').inner_text() == '青丘'
    assert page.locator('#atlas-traveller option').count() == 20
    press(page, '#atlas-chapter', touch)
    assert page.locator('#atlas-name').inner_text() == '文鳐鱼'
    assert '以夜飞' in page.locator('#atlas-quote').inner_text()
    assert ' E ' in page.locator('#atlas-seek').inner_text()
    press(page, '#atlas-chapter', touch)
    assert page.locator('#atlas-name').inner_text() == '青丘'
    # A cold offline start must have the recorded cues and both scores, even
    # when this browser has no audio output and keeps the context suspended.
    for clip in ['valley-foley.mp3', 'night-crossing.mp3', 'sunlit-ridge.mp3', 'canopy.mp3']:
        assert page.evaluate('''async src => {
            const response = await fetch(src);
            return response.ok && (await response.arrayBuffer()).byteLength > 100000;
        }''', './audio/' + clip)
    music = '#valley-atlas #btn-lobby-bgm'
    check_hit(page, music)
    setting = page.evaluate(APP + '.sound.bgmEnabled')
    press(page, music, touch)
    assert page.evaluate(APP + '.sound.bgmEnabled') != setting
    press(page, music, touch)
    assert page.evaluate(APP + '.sound.bgmEnabled') == setting
    page.locator('#atlas-traveller').select_option(label='精卫')
    assert page.locator('#atlas-name').inner_text() == '精卫'
    assert '以堙于东海' in page.locator('#atlas-quote').inner_text()
    assert '去青丘' == page.locator('#atlas-go').inner_text()
    assert page.evaluate(APP + '.world.getLocalMech().ownSkill === "stone"')
    assert t == page.evaluate(APP + '.world.simTime')
    press(page, '#atlas-go', touch)
    page.wait_for_function(APP + '.world.simTime > ' + str(t))
    assert page.evaluate(APP + '.world.practice.roam.site === "jade"')
    press(page, '#practice-tide', touch)
    # The held rising-water stop is between showers, well before
    # peak thunder. Reset must keep the hour, intensity AND waterline.
    def held_sky():
        return page.evaluate('''() => {
            const { weather, practice } = window.__BATTLE_OF_KUNLUN__.world;
            return [practice.roam.hold, practice.roam.hour, weather.phase, weather.rain, weather.level];
        }''')

    rising = held_sky()
    assert rising == [True, 29, '涨水', .48, .59326171875], rising
    press(page, '#practice-reset', touch)
    assert held_sky() == rising
    press(page, '#practice-close', touch)
    assert page.locator('.moba-header #btn-lobby-bgm').is_visible()
    assert not page.evaluate(APP + '.sound.isBGMPlaying()')
    check_mountain_weather(page, url, touch)
    for query in ['?lesson=夔&observe=1', '?lesson=无名兽', '?lesson=夔&lesson=驳',
                  '?observe=鱼', '?observe=穷奇&observe=1', '?roam=1&lesson=夔', '?roam=青丘', '?roam=1&roam=1', '?sight=1&roam=1', '?sight=2',
                  '?drill=thunder&lesson=夔', '?drill=thunder&drill=thunder', '?drill=1']:
        if query == '?lesson=夔&observe=1':
            page.goto(url + query)
            page.wait_for_function(APP + '?.lobby')
        else:
            # The first case exercises navigation. Reuse the production
            # parser without reinitializing the same idle lobby each time.
            assert page.evaluate('''async q => {
                history.replaceState(null, '', q);
                await window.__BATTLE_OF_KUNLUN__._checkLaunchParam();
                return !window.__BATTLE_OF_KUNLUN__.world;
            }''', query)
        assert page.evaluate('!' + APP + '.practice && ' + APP + '.soloHeroIdx === 7')
    page.goto(url + '?lesson=夔#room=AB12')
    page.locator('#duel-room').wait_for()
    assert not page.evaluate(APP + '.practice')


def check_report_practice(page, touch):
    # Isolate the report transition. The engine tests cover which actions
    # can produce these notes. Do not save a completed match here.
    resize(page, *((844, 390) if touch else (1280, 720)))
    if not touch:
        page.evaluate("document.getElementById('btn-key-layout').click()")
        assert page.evaluate(APP + '.mouseKeys')
    page.evaluate("""() => {
        const app = window.__BATTLE_OF_KUNLUN__;
        const world = app.world, pilot = world.getLocalMech();
        const log = world.battleLogs[pilot.team];
        log.length = 0;
        for (const [actor, target] of [[1, 'slowCatch'], [6, 'echo']]) {
            log.push({kind: 'note', at: log.length + 1, actor, target, team: 1 - pilot.team});
        }
        world.state = 'gameover';
        app.hud.showGameOver(world);
    }""")
    before = page.evaluate(APP + '.world.battleLogs')
    check_team_columns(page)
    assert page.locator('#go-lineups .allies .is-self').count() == 1
    press(page, '#go-stats summary', touch)
    # Chromium may expose the open details and its final box before any
    # descendant has painted text. Wait for the report, then check all rows.
    page.wait_for_function("""() => document.querySelector('#go-stats[open] .go-mvp-fields')?.innerText.includes('伤害')""")
    assert page.locator('.go-mvp-row').evaluate_all('''rows => rows.length === 10 && rows.every(row =>
        row.clientWidth >= row.scrollWidth && /级 · (狂袭|磐石|乘风)/.test(row.querySelector('.go-mvp-kit').textContent) &&
        ['伤害','治疗','助疗','攻城','经验'].every(label => row.innerText.includes(label)))''')
    press(page, '#go-stats summary', touch)
    assert page.locator('#go-note-try').inner_text() == ('看 Q → F 擒回' if touch else '看 Q → R 擒回')
    press(page, '#go-note-try', touch)
    lesson = APP + '?.practice?.lesson'
    page.wait_for_function(lesson + '?.round?.lesson?.subject === "counter"')
    assert page.locator('#combo-keys kbd').all_text_contents() == list('QF' if touch else 'QR')
    press(page, '#practice-close', touch)
    press(page, '#go-note-more', touch)
    # Wait for the second disclosure itself. The first is still open
    # while a touch-generated click is being dispatched.
    echo = '#log-list .field-note:last-child'
    assert page.locator(echo + ' summary b').inner_text() == '夔'
    press(page, echo + ' summary', touch)
    button = echo + ' details[open] .field-trials button:last-child'
    page.locator(button).wait_for(state='visible')
    assert page.locator(button).inner_text() == '看余雷传导'
    press(page, button, touch)
    page.wait_for_function(lesson + '?.round?.lesson?.subject === "trait"')
    assert page.evaluate(APP + '.practice.settings.heroIdx') == 6
    press(page, '#practice-close', touch)
    page.wait_for_selector('#round-log[open] .field-trials button:focus')
    assert page.locator(button).evaluate('b => b === document.activeElement')
    assert page.evaluate(APP + '.world.battleLogs') == before
    press(page, '#btn-log-close', touch)
    if not touch:
        page.evaluate("document.getElementById('btn-key-layout').click()")


def download_media(page, touch):
    page.wait_for_function('!!navigator.serviceWorker.controller', timeout=35000)
    press(page, '#training-menu', touch)
    control = page.locator('#offline-download')
    control.wait_for()
    if '已就绪' not in control.inner_text():
        press(page, '#offline-download', touch)
    page.wait_for_function("document.querySelector('#offline-download').textContent.includes('已就绪')", timeout=60000)
    assert page.locator('#training-dialog').is_visible()
    assert re.search(r'(\d+)/\1$', control.inner_text()), control.inner_text()
    press(page, '#training-dialog [data-dismiss]', touch)


def check_offline(context, page, url, touch):
    download_media(page, touch)
    context.set_offline(True)
    try:
        response = page.reload()
        assert response.ok and response.from_service_worker
        page.wait_for_function(APP + '?.lobby')
        assert count_visible_screen_controls(page) == 1
        press(page, '#training-menu', touch)
        guide = page.locator('#guide-btn')
        start = guide.bounding_box()
        page.wait_for_function("document.querySelector('#offline-download').textContent.includes('已就绪')")
        assert guide.bounding_box() == start, 'Cache inventory moved the guide button'
        press(page, '#guide-btn', touch)
        with context.expect_page() as tab:
            press(page, '.manual-credits a', touch)
        notices = tab.value
        try:
            assert notices.locator('h1').inner_text() == '联机与字体许可'
            assert notices.locator('details').count() == 6
            press(notices, 'details:last-child summary', touch)
            assert 'SIL OPEN FONT LICENSE' in notices.locator('details[open] pre').inner_text()
            assert notices.evaluate('document.documentElement.scrollWidth <= innerWidth')
        finally:
            notices.close()
        assert page.locator('#controls-guide').is_visible()
        check_study_links(page, url, touch)
        page.goto(url + 'classic.html?demo=1#lobby')
        page.wait_for_url(url + '?demo=1#lobby')
        page.wait_for_function(APP + '?.world?.simTime > .1')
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


def open_lobby(context, base, touch):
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
    page.set_default_timeout(18000)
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
    if touch:
        resize(page, 640, 360)
    return page, errors


def check_lobby(page, touch):
    for size in [(480, 320), (568, 320), (844, 390), (640, 360)] if touch else [(1366, 768)]:
        resize(page, *size)
        assert page.evaluate("""() => {
            const box = id => document.querySelector(id).getBoundingClientRect();
            return ['#quick-guide', '#btn-career'].every(id => {
                const el = document.querySelector(id), text = document.createRange();
                text.selectNodeContents(el);
                return text.getBoundingClientRect().height < 32 && el.scrollWidth <= el.clientWidth + 1;
            }) && box('#core-desc').bottom <= box('.moba-footer').top;
        }"""), size
        check_hits(page, ['#btn-start', '#try-skill', '#quick-guide', '#quick-compare', '#learn-skill', '#learn-combo', '#learn-trait', '#training-menu', '#solo-menu', '#btn-multiplayer', '#lobby-settings', TOGGLE])
        assert page.locator('.hero-card').evaluate_all("""cards => cards.length === 20 && cards.every(card => {
            const r = card.getBoundingClientRect();
            return r.width >= 44 && r.height >= 44 && r.bottom <= document.querySelector('.moba-footer').getBoundingClientRect().top
                && card.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        })"""), size
        # The pads may already have layout boxes under the roster.
        # Neither a pointer nor Tab should reach those controls.
        assert page.locator('.mobile-side button, #joy-pad').evaluate_all("""buttons =>
            buttons.length >= 5 && buttons.every(button => {
                button.focus({preventScroll: true});
                const b = button.getBoundingClientRect();
                const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
                return document.activeElement !== button && !button.contains(top);
            })"""), size
        assert count_visible_screen_controls(page) == 1
    press(page, '#lobby-settings', touch)
    check_hits(page, ['#sfx-volume', '#music-volume', '#btn-left-hand', '#btn-contrast'], minimum=44)
    assert not page.evaluate(APP + '.world || ' + APP + '.sound')
    for key in ('#btn-left-hand', '#btn-contrast'):
        press(page, key, touch)
        assert page.locator(key).get_attribute('aria-pressed') == 'true'
        press(page, key, touch)
    page.locator('#music-volume').fill('57')
    assert page.evaluate(APP + '.preferences.musicVolume') == .57
    press(page, '#play-dialog [data-dismiss]', touch)
    page.wait_for_function("document.querySelector('#arena-settings #music-volume')?.value === '57'")
    press(page, '#training-menu', touch)
    check_hits(page, ['#roam-valley', '#btn-start-ai', '#guide-btn', '[data-drill=weather]'])
    press(page, '#training-dialog [data-dismiss]', touch)
    press(page, '#solo-menu', touch)
    assert page.locator('#solo-blessing').get_attribute('aria-pressed') == 'false'
    if not touch:
        assert page.evaluate(APP + '.clickMove')
        press(page, '#solo-walk', touch)
        assert not page.evaluate(APP + '.clickMove')
        press(page, '#solo-keys', touch)
        assert page.evaluate(APP + '.mouseKeys')
        assert page.locator('#hero-orb-e small').text_content() == 'W'
        assert page.locator('#hero-orb-f small').text_content() == 'R'
        press(page, '#solo-keys', touch)
        assert not page.evaluate(APP + '.mouseKeys')
        assert page.locator('#btn-click-move').get_attribute('aria-pressed') == 'true'
    for level in ('expert', 'casual', 'standard'):
        press(page, f'#solo-dialog [data-difficulty={level}]', touch)
        assert page.evaluate(APP + '.difficulty') == level
    press(page, '#solo-dialog [data-dismiss]', touch)


def check_play_settings(page):
    # One persisted preference set, two fresh game controllers. The
    # phone keeps its screen axes even when the controls change sides.
    press(page, '#arena-settings summary', True)
    page.locator('#arena-settings[open] #btn-left-hand').wait_for()
    check_hits(page, ['#btn-sound', '#btn-bgm', '#sfx-volume', '#music-volume',
                      '#btn-left-hand', '#btn-contrast'], minimum=44)
    page.locator('#sfx-volume').fill('32')
    page.locator('#music-volume').fill('64')
    assert page.locator('.volume-control output').all_text_contents() == ['32%', '64%']
    for button, enabled in (('#btn-sound', 'enabled'), ('#btn-bgm', 'bgmEnabled')):
        press(page, button, True)
        assert not page.evaluate(APP + '.sound.' + enabled)
        press(page, button, True)
        assert page.evaluate(APP + '.sound.' + enabled)
    press(page, '#btn-contrast', True)
    press(page, '#btn-left-hand', True)
    assert page.locator('#btn-left-hand').get_attribute('aria-pressed') == 'true'
    press(page, '#arena-settings summary', True)
    page.locator('#btn-left-hand').wait_for(state='hidden')
    selectors = ['#btn-attack', '#btn-skill-1', '#btn-skill-2', '#btn-phase',
                 '#btn-recover', '#quick-signal', '#hud-strip', '#arena-settings summary']
    check_hits(page, selectors, minimum=44)
    assert page.evaluate("""() => {
        const a = window.__BATTLE_OF_KUNLUN__;
        const edge = id => document.querySelector(id).getBoundingClientRect();
        return a.renderer.highContrast && a.sound.sfxVolume === .32 && a.sound.musicVolume === .64 &&
            edge('#joy-pad').left > innerWidth / 2 && edge('#minimap-space').left > innerWidth / 2 &&
            edge('#btn-attack').right < innerWidth / 2 && edge('#btn-recall').right < innerWidth / 2;
    }""")
    check_quick_orders(page, True, mirrored=True)
    check_drag_cancel(page, mirrored=True)
    check_hits(page, selectors, minimum=44)
    check_moving_stick(page, mirrored=True)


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
      localStorage.setItem('battle_of_kunlun_best_kills', '7');
      localStorage.setItem('battle_of_kunlun_career_v1', JSON.stringify({
        v: 1, matches: 3, wins: 2, soloLevels: {expert: {matches: 2, wins: 1}}, heroExp: {'4': 50, '19': 105},
        heroMatches: {'4': 1, '19': 2}, heroWins: {'4': 1, '19': 1}, unlocked: ['first_win'],
        recentMatches: [{heroIdx: 19, win: true, mode: 'coop', difficulty: 'expert',
            usedAI: false, isMvp: true, kills: 1, deaths: 2, assists: 9, durationSec: 386,
            coreMod: 2, teamKills: 19, damageDealt: 680, healingDone: 518}]
      }));
    """)
    page.locator('#btn-career').tap()
    page.locator('.career-backup').tap()
    page.locator('#game-backup').wait_for()
    with page.expect_download() as download:
        page.locator('#backup-save').click()
    backup = download.value.path().read_bytes()
    assert set(json.loads(backup)['records']) == {'battle_of_kunlun_career_v1', 'battle_of_kunlun_best_kills'}
    assert b'private' not in backup
    page.evaluate("""localStorage.removeItem('battle_of_kunlun_career_v1');
                    localStorage.setItem('battle_of_kunlun_best_kills', '11')""")
    page.locator('#game-backup input[type=file]').set_input_files({
        'name': 'records.json', 'mimeType': 'application/json', 'buffer': backup})
    page.locator('#backup-review').wait_for()
    assert '只补空缺' in page.locator('#backup-keep').inner_text()
    assert page.evaluate("localStorage.getItem('battle_of_kunlun_career_v1')") is None
    page.locator('#backup-keep').tap()
    page.wait_for_function("JSON.parse(localStorage.getItem('battle_of_kunlun_career_v1'))?.heroExp['4'] === 50")
    assert page.evaluate("localStorage.getItem('battle_of_kunlun_best_kills')") == '11'
    assert page.evaluate("localStorage.getItem('unrelated_data')") == 'private'
    assert '3 场' in page.locator('#stat-battle-of-kunlun').text_content()
    page.evaluate("localStorage.setItem('battle_of_kunlun_career_v1', JSON.stringify({v:1,matches:13,wins:4}))")
    page.locator('#game-backup input[type=file]').set_input_files({
        'name': 'records.json', 'mimeType': 'application/json', 'buffer': backup})
    page.locator('#backup-review').wait_for()
    assert page.locator('#backup-review tbody td').all_text_contents() == [
        '13 场 4 胜', '3 场 2 胜', '未分档', '2 场 1 胜', '11 次', '7 次']
    check_hit(page, '#backup-keep')
    check_hit(page, '#backup-replace')
    press(page, '#backup-replace', True)
    check_hit(page, '#backup-confirm')
    assert page.locator('#backup-replace').inner_text() == '取消'
    press(page, '#backup-replace', True)
    assert page.locator('#backup-confirm').is_hidden()
    assert page.evaluate("JSON.parse(localStorage.getItem('battle_of_kunlun_career_v1')).matches") == 13
    assert page.evaluate("localStorage.getItem('battle_of_kunlun_best_kills')") == '11'
    press(page, '#backup-replace', True)
    press(page, '#backup-confirm', True)
    page.locator('#backup-review').wait_for(state='hidden')
    assert '3 场' in page.locator('#stat-battle-of-kunlun').text_content()
    assert page.evaluate("localStorage.getItem('battle_of_kunlun_best_kills')") == '7'
    assert page.evaluate("JSON.parse(localStorage.getItem('battle_of_kunlun_career_v1')).soloLevels.expert") == {'matches': 2, 'wins': 1}
    assert page.evaluate("localStorage.getItem('unrelated_data')") == 'private'
    page.locator('#wake-play').uncheck()
    page.goto(base + GAME)
    page.locator('.core-mod-btn[data-mod="1"]').tap()
    page.locator('#btn-career').tap()
    page.locator('.career-pilot').first.wait_for()
    expert = page.locator('.career-stat-box').filter(has_text='强敌')
    assert '强敌 · 50%' in expert.inner_text() and '1 胜 / 2 场' in expert.inner_text()
    assert page.locator('.career-pilot strong').all_text_contents() == ['乘黄', '应龙']
    assert '2 场 1 胜' in page.locator('.career-pilot').first.inner_text()
    assert '熟练度 105' in page.locator('.career-pilot').first.inner_text()
    assert page.locator('.hero-card .mastery-mark').count() == 2
    rank = page.locator('.hero-card[data-hero-idx="19"]')
    assert rank.locator('.mastery-mark').get_attribute('data-level') == '3'
    assert '熟练度 3 级' in rank.get_attribute('aria-label')
    assert not page.locator('#career-recent').evaluate('el => el.open')
    press(page, '#career-recent summary', True)
    page.locator('#career-recent li').wait_for()
    result = page.locator('#career-recent li').inner_text()
    for text in ['胜 · 乘黄', '1 / 2 / 9', '同队 · 强敌 · 6:26 · MVP', '乘风 · 伤害 680 · 治疗 518 · 我方击败 19']:
        assert text in result, result
    assert count_visible_screen_controls(page) == 1
    check_hit(page, '#btn-career-close')
    page.locator('.career-pilot').first.tap()
    assert page.locator('#overlay-career').is_hidden()
    assert page.locator('.hero-card.selected strong').inner_text() == '乘黄'
    assert page.locator('.core-mod-btn[aria-checked="true"]').get_attribute('data-mod') == '1'
    assert page.evaluate(APP + '.state === "menu"')
    page.locator('#btn-start').tap()
    page.wait_for_function(APP + ".world?.state === 'playing'")
    page.wait_for_timeout(200)
    assert page.evaluate('locks') == 0
    check_play_settings(page)
    resize(page, 844, 390)
    page.goto(base + '#game-backup')
    page.locator('#wake-play').check()
    page.goto(base + GAME)
    page.locator('#btn-start').tap()
    page.wait_for_function('locks === 1')
    assert page.evaluate('''() => {
        const a = window.__BATTLE_OF_KUNLUN__;
        return !!document.querySelector('.app-shell.left-hand.high-contrast') &&
            a.renderer.highContrast && a.sound.sfxVolume === .32 && a.sound.musicVolume === .64;
    }''')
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
    page.wait_for_function(APP + ".world?.state === 'playing'")
    page.keyboard.down('w')
    page.wait_for_function(APP + '.world.simTime > .2')
    page.keyboard.up('w')
    assert not errors, errors
    page.close()
    print('PASS restricted storage, no screen API and legacy Canvas', flush=True)


def check_cold_lobby(browser, base):
    # With workers blocked the menu must not imply a previous failed download.
    page = browser.new_page(viewport=dict(width=844, height=390), has_touch=True,
                            service_workers='block')
    paths = []
    page.on('request', lambda request: paths.append(request.url.split('?')[0]))
    errors = track_failures(page)
    try:
        page.goto(base + GAME)
        page.wait_for_function(APP + '?.lobby')
        page.wait_for_load_state('networkidle')
        media = [path for path in paths if '/art/' in path or path.endswith(('.mp3', '.wav'))]
        assert media == [base + GAME + 'art/portraits.webp'], media
        assert len([path for path in paths if path.endswith('.js')]) <= 3, paths
        assert len(paths) <= 8, paths
        assert not any('/activities-' in path or '/battle-runtime-' in path for path in paths), paths
        assert page.evaluate('!{0}.world && !{0}.renderer && !{0}.sound'.format(APP))
        startup_bytes = page.evaluate('''performance.getEntriesByType('resource')
            .filter(e => new URL(e.name).pathname.endsWith('.js'))
            .reduce((sum, e) => sum + e.decodedBodySize, 0)''')
        # Keep combat physics and wildlife simulation behind the battle import.
        assert 0 < startup_bytes <= 220_000, startup_bytes
        total = len(paths)
        # Compare actual response bodies including the HTML on our static server.
        cold_bytes, atlas_bytes = page.evaluate('''() => {
            const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')];
            return [entries.reduce((sum, e) => sum + e.encodedBodySize, 0),
                    entries.find(e => e.name.includes('/art/portraits.webp')).encodedBodySize];
        }''')
        assert 0 < atlas_bytes <= 300_000 and atlas_bytes < cold_bytes <= 790_000, (atlas_bytes, cold_bytes)
        page.evaluate('''() => {
            Object.defineProperty(navigator, 'connection', {configurable:true, value:{saveData:true}});
            document.querySelector('#try-skill').dispatchEvent(new Event('touchstart'));
            document.querySelector('#btn-start').dispatchEvent(new Event('pointerenter'));
        }''')
        assert not any('/beast-traits-' in path for path in paths)
        press(page, '#quick-compare', True)
        # The close target must stay fixed even during a cold, lazy import.
        assert page.locator('#controls-guide').evaluate(
            "el => !el.getAnimations().some(a => a.transitionProperty === 'scale')")
        page.locator('#beast-index li').first.wait_for()
        assert any('/beast-traits-' in path for path in paths)
        assert [path for path in paths if '/art/' in path] == media
        press(page, '#manual-close', True)
        page.locator('#controls-guide[open]').wait_for(state='detached')
        press(page, '#training-menu', True)
        assert not page.locator('#offline-media').is_visible()
        page.wait_for_load_state('networkidle')
        assert not any('/audio/' in path for path in paths), paths
        press(page, '#training-dialog [data-dismiss]', True)
        assert not any('/battle-runtime-' in path for path in paths)
        page.evaluate('delete navigator.connection')
        page.locator('#btn-multiplayer').focus()
        page.wait_for_function("performance.getEntriesByType('resource').some(e => e.name.includes('/battle-runtime-'))")
        page.wait_for_load_state('networkidle')
        assert page.evaluate('!{0}.world && !{0}.renderer && !{0}.sound'.format(APP))
        assert not page.locator('#activity-status').is_visible()
        assert [path for path in paths if '/art/' in path or '/audio/' in path] == media
        page.locator('#btn-start').tap()
        page.wait_for_function(APP + '.world?.awaitingPilot')
        assert sum('/battle-runtime-' in path for path in paths) == 1
        assert not any('/activities-' in path for path in paths)
        page.wait_for_function("""performance.getEntriesByType('resource').some(
            e => e.name.includes('/art/valley.webp') && e.decodedBodySize > 0)""")
        page.wait_for_function("""performance.getEntriesByType('resource').some(
            e => e.name.includes('/art/relief.json?v=') && e.decodedBodySize > 0)""")
        page.wait_for_function("""performance.getEntriesByType('resource').some(
            e => e.name.includes('/audio/valley-foley.mp3') && e.decodedBodySize > 0)""")
        assert not errors, errors
    finally:
        page.close()
    print('PASS cold lobby,', total, 'requests,', cold_bytes, 'bytes,', startup_bytes,
          'JS bytes,', atlas_bytes, 'portrait bytes, intent prewarm, terrain on play', flush=True)


def check_updating_game(browser):
    # Hold a shell response during update. Neither launch link may await it.
    # Only explicit download (or actual play) may fetch replacement media.
    published, blocked, finish, first_batch = Event(), Event(), Event(), Event()
    art_requests, shell_requests, initial = [], [], []
    worker = Path(GAME + 'sw.js').read_text()
    media = re.findall(r"'\./((?:art|audio)/[^']+)': \['[a-f0-9]{64}', (\d+)\]", worker)
    total = len(media)

    def remaining_size(size):
        if size >= 1_000_000:
            return f'余 {size / 1e6:.1f} MB'
        return f'余 {(size + 999) // 1000} KB'

    # Install two older images from local fixtures. Other media must survive
    # the update without a network request or a second copy.
    previous = re.sub(r'(\$\{CACHE_PREFIX\}v)\d+', r'\g<1>0', worker)
    old_images = {}
    for current, old in [('wild-habits', 'spirits'), ('valley', 'kunlun')]:
        path = GAME + 'art/' + current + '.webp'
        old_bytes = Path(GAME + 'art/' + old + '.webp').read_bytes()
        old_hash = sha256(old_bytes).hexdigest()
        previous = previous.replace(sha256(Path(path).read_bytes()).hexdigest(), old_hash)
        old_images['/' + path + '?v=' + old_hash[:16]] = old_bytes
    previous = previous.encode()

    class Upgrading(QuietHandler):
        # The simulated failures and old shell end at connection close.
        protocol_version = "HTTP/1.0"

        def do_GET(self):
            if self.path == '/' + GAME + 'sw.js' and not published.is_set():
                self.send_response(200)
                self.send_header('Content-Type', 'text/javascript')
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                self.wfile.write(previous)
                return
            if self.path in old_images:
                self.send_response(200)
                self.send_header('Content-Type', 'image/webp')
                self.end_headers()
                self.wfile.write(old_images[self.path])
                return
            path = self.path.split('?')[0]
            if path.startswith(('/' + GAME + 'art/', '/' + GAME + 'audio/')):
                (art_requests if published.is_set() else initial).append(path)
                if not published.is_set() and len(initial) > 1 and not first_batch.wait(45):
                    return self.send_error(504)
                if published.is_set() and path.endswith('/wild-habits.webp') and art_requests.count(path) <= 2:
                    self.send_response(503)
                    self.send_header('Cache-Control', 'no-store')
                    self.end_headers()
                    return
            if published.is_set() and path == '/' + GAME + 'classic.html':
                shell_requests.append(path)
                if len(shell_requests) == 1:
                    return self.send_error(503)
            if published.is_set() and path == '/' + GAME + 'icons/icon-512.png':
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
            page.wait_for_function(APP + '?.lobby')
            page.wait_for_function('!!navigator.serviceWorker.controller', timeout=35000)
            # Exercise the former idle installer on a normal connection.
            page.wait_for_timeout(6100)
            assert initial == ['/' + GAME + 'art/portraits.webp'], initial
            press(page, '#training-menu', True)
            page.locator('#offline-download').wait_for()
            check_hit(page, '#offline-download')
            assert '重试' not in page.locator('#offline-download').inner_text()
            page.evaluate('''() => {
                window.progress = [];
                const status = document.querySelector('#offline-download');
                new MutationObserver(() => progress.push(status.textContent))
                    .observe(status, {childList: true});
            }''')
            press(page, '#offline-download', True)
            page.wait_for_function("document.querySelector('#offline-clear').textContent === '暂停下载'")
            check_hit(page, '#offline-clear')
            press(page, '#offline-clear', True)
            page.wait_for_function("document.querySelector('#offline-clear').textContent === '暂停中'")
            first_batch.set()
            page.wait_for_function("document.querySelector('#offline-download').textContent.includes('补齐离线包')")
            assert f'4/{total}' in page.locator('#offline-download').inner_text()
            assert page.locator('#offline-clear').inner_text() == '清理媒体'
            first = initial[1:]
            assert len(set(first)) == 4
            missing = sum(int(size) for file, size in media if '/' + GAME + file not in first)
            assert remaining_size(missing) in page.locator('#offline-download').inner_text()
            press(page, '#offline-download', True)
            page.wait_for_function("document.querySelector('#offline-download').textContent.includes('已就绪')", timeout=60000)
            assert all(initial.count(path) == 1 for path in first)
            assert page.locator('#training-dialog').is_visible()
            assert any(re.search(rf'\b[1-9]/{total}$', row) for row in page.evaluate('progress'))
            old_cache = GAME.split('/')[1] + '-v0'
            assert old_cache in page.evaluate('caches.keys()')
            published.set()
            page.goto(base)
            assert blocked.wait(12), 'The portal did not start a background update'
            assert page.evaluate('''async ([scope, oldCache]) => {
                const installing = (await caches.keys()).find(k => k !== oldCache && k.startsWith('battle-of-kunlun-v'));
                return !!installing && !await caches.match(scope, {cacheName: installing});
            }''', [url, old_cache]), 'The portal must not see an unfinished entry'
            page.locator('.card-link').tap()
            page.wait_for_url(url, wait_until='commit', timeout=5000)
            page.wait_for_function(APP + '?.lobby')
            page.evaluate('window.firstController = navigator.serviceWorker.controller')
            other = ctx.new_page()
            other_errors = track_failures(other)
            other.goto(base)
            other.locator('.demo').click()
            other.wait_for_url(url + '?demo=1', wait_until='commit', timeout=5000)
            other.wait_for_function(APP + '?.world?.aiEnabled')
            other.goto(base)
            other.evaluate('async url => { window.release = await navigator.serviceWorker.getRegistration(url); }', url)
            finish.set()
            # Installing a new package must not switch modules under a live page.
            other.wait_for_function("window.release.waiting?.state === 'installed'")
            assert page.evaluate('window.firstController === navigator.serviceWorker.controller')
            page.close()
            other.wait_for_function("!window.release.waiting && window.release.active?.state === 'activated'")
            assert old_cache not in other.evaluate('caches.keys()')
            assert len(shell_requests) == 2 and not art_requests, (shell_requests, art_requests)
            other.goto(url)
            other.wait_for_function(APP + '?.lobby')
            press(other, '#training-menu', True)
            other.wait_for_function("progress => document.querySelector('#offline-download').textContent.includes(progress)",
                                    arg=f'{total - 2}/{total}')
            press(other, '#offline-download', True)
            other.wait_for_function("document.querySelector('#offline-download').textContent.includes('重试')")
            retry_size = remaining_size(Path(GAME + 'art/wild-habits.webp').stat().st_size)
            assert other.locator('#offline-download').inner_text() == f'重试下载 · {total - 1}/{total} · {retry_size}'
            press(other, '#offline-download', True)
            other.wait_for_function("document.querySelector('#offline-download').textContent.includes('已就绪')")
            assert sorted(Path(p).name for p in art_requests) == ['valley.webp'] + ['wild-habits.webp'] * 3, art_requests
            press(other, '#offline-clear', True)
            check_hit(other, '#offline-confirm')
            assert other.locator('#offline-clear').inner_text() == '取消'
            press(other, '#offline-clear', True)
            assert other.locator('#offline-confirm').is_hidden()
            assert '已就绪' in other.locator('#offline-download').inner_text()
            press(other, '#offline-clear', True)
            press(other, '#offline-confirm', True)
            other.locator('#offline-clear').wait_for(state='hidden')
            assert other.evaluate('''async () => {
                const bucket = await caches.open('battle-of-kunlun-media');
                return (await bucket.keys()).length === 0;
            }''')
            # On-demand read after clear should fetch only the requested asset.
            assert other.evaluate("fetch('./art/portraits.webp').then(r => r.ok)")
            # The normal HTTP cache may still have this file after clearing the offline copy.
            assert art_requests[4:] in ([], ['/' + GAME + 'art/portraits.webp']), art_requests
            assert other.evaluate('''async () => {
                const keys = await (await caches.open('battle-of-kunlun-media')).keys();
                return keys.length === 1 && new URL(keys[0].url).pathname.endsWith('/portraits.webp');
            }''')
            other.goto(base)
            ctx.set_offline(True)
            other.locator('.card-link').click()
            other.wait_for_function(APP + '?.lobby')
            assert not errors and not other_errors, (errors, other_errors)
        finally:
            first_batch.set()
            finish.set()
            ctx.close()
            server.shutdown()
    print('PASS pause and resume, selective retry, launch and demo during update, deferred activation and offline relaunch', flush=True)


def check_portal(browser, base):
    context = browser.new_context(has_touch=True, reduced_motion='reduce')
    page = context.new_page()
    errors = track_failures(page)
    page.goto(base)
    assert page.locator('h1').count() == 1
    assert page.locator('a.demo').evaluate('a => a.href') == base + GAME + '?demo=1'
    assert page.locator('a.try-thunder').evaluate('a => a.href') == base + GAME + '?drill=thunder'
    for width, height in [(320, 568), (360, 640), (390, 844), (768, 1024), (1366, 768), (640, 360), (480, 320), (800, 320)]:
        resize(page, width, height)
        check_hits(page, ['a.card-link', '.demo', '.try-thunder', '#map-open', '#backup-open'], minimum=44)
        assert page.evaluate('[...document.images].every(i => i.complete && i.naturalWidth > 0)')
        press(page, '#map-open', True)
        page.locator('#map-overlay polygon').wait_for()
        page.locator('#arena-info').evaluate("d => Promise.all(d.getAnimations().map(a => a.finished))")
        fixed = page.locator('[data-view=river]').bounding_box()
        # Real taps exercise every layer in both orientations. At the
        # additional widths, batch the same DOM actions and hit tests
        # in one turn, retaining every layer's geometry and content.
        modes = [('lane', '外门'), ('boss', '穷奇'), ('brush', '草丛'), ('river', '弱水')]
        snapshot = """([selectors, activate]) => selectors.map(selector => {
                const $ = s => document.querySelector(s);
                const panel = $('#arena-info'), svg = $('#map-overlay'), button = $(selector);
                const r = button.getBoundingClientRect();
                if (!button.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2)) ||
                    button.disabled || r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
                    throw Error('Unreachable map control ' + selector);
                if (activate) button.click();
                const count = sel => svg.querySelectorAll(sel).length;
                return {
                    stable: panel.scrollHeight === panel.clientHeight &&
                        Array.from($('.map-views').children).every(b => b.offsetWidth >= 44 && b.offsetHeight >= 44),
                    active: button.getAttribute('aria-pressed') === 'true' &&
                        $('#map-note [data-layer=' + button.dataset.view + ']').checkVisibility({visibilityProperty: true}),
                    after: $('[data-view=river]').getBoundingClientRect().toJSON(),
                    labels: svg.textContent, note: $('#map-note').innerText,
                    walls: count('[data-wall]'), lanes: count('polyline'), trails: count('[data-trail]'),
                    bushes: count('[data-bush]'), gates: count('[data-gate]'),
                    radii: Array.from(svg.querySelectorAll('[data-range]'), n => Number(n.getAttribute('r')))
                };
            })"""
        selectors = ['[data-view=' + mode + ']' for mode, _ in modes]
        if (width, height) in [(320, 568), (640, 360)]:
            layers = []
            for control in selectors:
                check_hit(page, control)
                press(page, control, True)
                layers.extend(page.evaluate(snapshot, [[control], False]))
        else:
            layers = page.evaluate(snapshot, [selectors, True])
        for (mode, label), layer in zip(modes, layers, strict=True):
            assert layer['stable'] and layer['active'], (mode, page.viewport_size)
            assert all(abs(fixed[k] - layer['after'][k]) < 1 for k in fixed)
            labels, note = layer['labels'], layer['note']
            assert label in labels
            assert layer['walls'] == (56 if mode == 'brush' else 0)
            if mode == 'lane':
                assert labels.count('木禾') == 2
                assert layer['lanes'] == 3 and layer['trails'] == 4
                assert sorted(layer['radii']) == [245] * 12 + [265] * 6 + [310] * 2
                assert all(labels.count(name) == 6 for name in ('高地门', '内门', '外门'))
                assert all(labels.count(name) == 7 for name in ('上路', '中路', '下路'))
            if mode == 'brush':
                assert layer['bushes'] == 52 and '普攻伏击' in note and '采过' in note
            if mode == 'river':
                assert layer['gates'] == 2 and layer['lanes'] == 15
                assert '回潭' in note and '破山' in note
                assert '烛龙岸' in labels and '穷奇岸' in labels and '直接走过不会传送' in note
            if mode == 'boss':
                assert all(labels.count(name) == 2 for name in ('灌灌', '狌狌', '长右', '狸力'))
                assert '烛龙' in labels and '12 秒' in note
        page.keyboard.press('Escape')
        page.locator('#arena-info').wait_for(state='hidden')
    page.locator('.demo').tap()
    page.wait_for_function(APP + '?.world?.aiEnabled')
    assert not errors, errors
    context.close()
    print('PASS landing page, projected map, shortcuts and demo', flush=True)


def check_river_trial(browser, base):
    page = browser.new_page(viewport=dict(width=320, height=568), has_touch=True, is_mobile=True, service_workers='block')
    errors = track_failures(page)
    try:
        page.goto(base)
        page.locator('.try-thunder').tap()
        check_gate(page)
        resize(page, 568, 320)
        page.wait_for_function(APP + '?.practice?.trial?.wait === 0')
        assert page.evaluate(APP + '.world.simTime === 0')
        assert page.locator('#practice-reset').inner_text() == '开始'
        check_hits(page, ['#practice-reset', '#btn-skill-1'], minimum=44)
        # Drive real taps and keyboard releases against the same simulation
        # clock on both fast and overloaded runners.
        page.evaluate('cancelAnimationFrame(' + APP + '._rafId)')
        for frame, outcome, cue in [(0, 'hit', '−15'), (55, 'blocked', '石滩'), (62, 'cut', '半途')]:
            page.locator('#practice-reset').tap()
            if frame:
                advance_practice(page, f'app.world.simTime > {frame / 30 - .001}')
                assert page.locator('#btn-skill-1.lesson-cue').is_visible()
                if frame == 55:
                    page.keyboard.press('q')
                else:
                    page.locator('#btn-skill-1').tap()
            advance_practice(page, 'app.practice.finished')
            assert page.evaluate(APP + '.world.practice.weather.outcome') == outcome
            assert page.evaluate(APP + '.world.getLocalMech().hp') == (145 if frame else 130)
            assert cue in page.locator('#river-hint').inner_text()
            assert page.locator('#practice-reset').inner_text() == '再试'
            assert page.locator('.lesson-cue').count() == 0
        page.locator('#practice-scene').tap()
        assert not page.locator('#river-trial').is_visible()
        assert page.locator('.top-actions #practice-reset').inner_text() == '归位'
        assert page.evaluate(APP + '.world.getLocalMech().ownSkill') == 'pulse'
        page.locator('#practice-close').tap()
        assert page.locator('#hero-spot-name').inner_text() == '精卫'
        page.goto(base + GAME + '?drill=skip')
        page.wait_for_function(APP + '?.world?.practice?.firstStone?.dist === 0')
        assert page.locator('#practice-scene').inner_text() == '换土坡'
        page.locator('#practice-scene').tap()
        assert page.locator('#practice-title').inner_text() == '土坡首投'
        assert not errors, errors
    finally:
        page.close()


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
                              ('games/battle-of-kunlun/lost/old/', GAME),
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


def check_ford_performance(browser, base):
    """Opt-in full-speed profiling. Keep the same ten fighters, lens and viewport across builds."""
    page = browser.new_page(viewport=dict(width=844, height=390), has_touch=True, is_mobile=True,
                            device_scale_factor=1, service_workers='block')
    errors = track_failures(page)
    try:
        page.add_init_script('''let seed = 209;
            Math.random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);''')
        page.goto(base + GAME)
        page.locator('#btn-start').tap()
        page.wait_for_function(APP + '?.world?.state === "playing"')
        page.wait_for_function("performance.getEntriesByType('resource').some(e => e.name.includes('/art/valley.webp'))")
        page.wait_for_timeout(2400)
        stats = page.evaluate("""async () => {
            const {world, renderer} = window.__BATTLE_OF_KUNLUN__;
            const frame = () => new Promise(requestAnimationFrame);
            const ranks = [0, 0], times = [], first = [], fight = [], full = [];
            const start = await frame();
            for (const m of world.mechs) {
                const offset = (ranks[m.team]++ - 2) * 64;
                m.x = 1800 + (m.team ? 105 : -105) + offset;
                m.y = 1800 + (m.team ? -105 : 105) + offset;
                m.spawnProtectTimer = 0;
            }
            world.awaitingPilot = false;
            world.aiEnabled = true;
            world._camPeek = { active: true, x: 1800, y: 1800, followX: world.camX, followY: world.camY };
            world.camX = world.camY = 1800;
            let previous = start;
            while (previous - start < 13000) {
                const now = await frame(), gap = now - previous;
                times.push(gap);
                let onScreen = 0;
                for (const m of renderer._layers.visible) {
                    if (renderer._viewCtx.inView(m.x, m.y, 0)) onScreen++;
                }
                if (onScreen === 10) full.push(gap);
                if (previous - start < 3500) first.push(gap);
                else if (onScreen >= 7) fight.push(gap);
                previous = now;
            }
            const sample = gaps => {
                if (!gaps.length) return null;
                gaps.sort((a,b) => a - b);
                const n = gaps.length;
                return {frames:n, fps:+(n * 1000 / gaps.reduce((a,b) => a+b)).toFixed(1),
                    p95Ms:Math.round(gaps[Math.floor(n * .95)]), worstMs:Math.round(gaps[n-1]),
                    stalls:gaps.filter(ms => ms >= 200).length};
            };
            return {seats:ranks, ten:full.length, total:sample(times), first:sample(first),
                atTen:sample(full), sustained:sample(fight)};
        }""")
        print('Ford', json.dumps(stats), flush=True)
        assert stats['seats'] == [5, 5] and stats['ten'] and stats['sustained'], stats
        assert not errors, errors
    finally:
        page.close()


def check_hillsides(browser, base):
    # One unmodified spread bridges two patches in the same shower.
    page = browser.new_page(viewport=dict(width=844, height=390), has_touch=True, is_mobile=True,
                            service_workers='block')
    errors = track_failures(page)
    page.set_default_timeout(18000)
    try:
        page.goto(base + GAME + '?roam=毕方&site=jade&weather=storm')
        page.wait_for_function(APP + '?.world?.practice?.roam?.hold')
        assert page.evaluate(APP + '.world.weather.rain') == 1
        page.locator('#btn-skill-2.sky-cue').wait_for()
        press(page, '#btn-skill-2', True)
        page.wait_for_function(APP + '.world.zones.some(z => z.kind === "stubble")')
        assert page.evaluate("""() => {
            const w = window.__BATTLE_OF_KUNLUN__.world;
            const burnt = w.zones.find(z => z.kind === 'stubble');
            return !w.isMechInBush(burnt) && w.zones.some(z => z.kind === 'steam' &&
                Math.hypot(z.x - burnt.x, z.y - burnt.y) > 100);
        }""")
        page.goto(base + GAME + '?observe=灌灌')
        page.wait_for_function(APP + '?.world?.practice?.observation')
        # Use actual trips, including a return to the young. No test
        # spawns, edits to plant density or moves to a scripted marker.
        advance_practice(page, "app.world.practice.camp.habit === 'eat'")
        first = page.evaluate("""() => {
            const w = window.__BATTLE_OF_KUNLUN__.world, c = w.practice.camp;
            return w.bushes.find(b => b.wood && (b.x-c.x)**2+(b.y-c.y)**2 <= b.r**2)?.id;
        }""")
        assert first is not None
        advance_practice(page, "app.world.practice.camp.habit === 'share'")
        assert page.evaluate("""id => {
            const w = window.__BATTLE_OF_KUNLUN__.world;
            return w.foliage[id] < 128 && !w.isMechInBush(w.bushes[id]);
        }""", first)
        advance_practice(page, "app.world.practice.camp.habit === 'eat'")
        assert page.evaluate("""id => {
            const w = window.__BATTLE_OF_KUNLUN__.world, c = w.practice.camp;
            return w.bushes.some(b => b.wood && b.id !== id && (b.x-c.x)**2+(b.y-c.y)**2 <= b.r**2);
        }""", first)
        page.wait_for_function("""['wild-habits', 'garden', 'valley'].every(key =>
            performance.getEntriesByType('resource').some(item => item.name.includes('/art/'+key+'.webp')))""")
        # From the final report to two real landings. The note alone
        # is supplied by the test, not the footing, cast or result.
        page.goto(base + GAME + '?review')
        press(page, '#btn-start', True)
        page.wait_for_function(APP + '?.world?.state === "playing"')
        page.evaluate("""() => {
            const app = window.__BATTLE_OF_KUNLUN__, w = app.world, pilot = w.getLocalMech();
            w.battleLogs[pilot.team].push({kind: 'note', at: 3, team: pilot.team,
                actor: pilot.heroIdx, target: 'slide'});
            w.state = 'gameover';
            app.hud.showGameOver(w);
        }""")
        press(page, '#go-note-try', True)
        page.wait_for_function(APP + '?.practice?.world?.practice?.study === "slide"')
        assert 'Q' in page.locator('#practice-help').inner_text()
        distances = []
        for surface in ['湿泥', '干岸']:
            page.wait_for_function("s => document.querySelector('#practice-title').textContent === s", arg=surface)
            page.evaluate("""() => {
                const w = window.__BATTLE_OF_KUNLUN__.practice.world;
                window.takeoff = w.mechs[1].x;
                w.onFieldEvent = e => { if (e.kind === 'slide') window.slid = true; };
                window.slid = false;
            }""")
            press(page, '#btn-skill-1', True)
            advance_practice(page, 'app.practice.world.mechs[1].x > window.takeoff + 60 && '
                             '!app.practice.world.mechs[1].pulsePushTime')
            distances.append(page.evaluate(APP + '.practice.world.mechs[1].x - window.takeoff'))
            assert str(round(distances[-1])) in page.locator('#practice-help').inner_text()
            assert page.evaluate('window.slid') == (surface == '湿泥')
            if surface == '湿泥':
                press(page, '#practice-tide', True)
        assert distances[0] > distances[1] + 25, distances
        press(page, '#practice-close', True)
        page.locator('#go-note-try').wait_for()
        # Same leftward escape with or without steam. The lock must be
        # live, the pilot still inside range and the contact unforced.
        page.evaluate("""() => {
            const app = window.__BATTLE_OF_KUNLUN__, w = app.world, m = w.getLocalMech();
            w.battleLogs[m.team].push({kind: 'note', at: 5, team: m.team, actor: m.heroIdx, target: 'exposed'});
            app.hud.showGameOver(w);
        }""")
        assert '显形' in page.locator('#go-note-lesson').inner_text()
        assert page.locator('#go-note-try').inner_text() == '试断锁'
        page.evaluate("""() => {
            const app = window.__BATTLE_OF_KUNLUN__, w = app.world, m = w.getLocalMech();
            w.battleLogs[m.team].push({kind: 'note', at: 6, team: m.team, actor: m.heroIdx, target: 'lostLock'});
            app.hud.showGameOver(w);
        }""")
        assert '截断' in page.locator('#go-note-lesson').inner_text()
        press(page, '#go-note-try', True)
        page.wait_for_function(APP + '?.practice?.world?.practice?.study === "lostLock"')
        for expected in ['借雾断锁', '追光命中']:
            assert page.evaluate(APP + '.world.structures[0].lockedTargetId === ' + APP + '.world.localMechId')
            page.keyboard.down('a')
            advance_practice(page, 'app.world.simTime > .5')
            page.keyboard.up('a')
            assert expected in page.locator('#practice-help').inner_text()
            if expected == '借雾断锁':
                press(page, '#practice-tide', True)
        press(page, '#practice-close', True)
        page.locator('#go-note-try').wait_for()
        assert not errors, errors
    finally:
        page.close()


def check_tour(browser, base):
    page = browser.new_page(viewport=dict(width=568, height=320), has_touch=True, is_mobile=True,
                            service_workers='block')
    page.set_default_timeout(18000)
    errors = track_failures(page)
    try:
        page.goto(base + GAME + '?roam=夫诸&site=crag&weather=storm')
        page.wait_for_function(APP + '?.world?.practice?.roam?.hold')
        press(page, '#practice-scene', True)
        atlas = page.locator('#valley-atlas[open]')
        atlas.wait_for()
        # Wait for the opening scale before resizing and measuring the 44px controls.
        atlas.evaluate("d => Promise.all(d.getAnimations().map(a => a.finished))")
        for width, height in ((480, 270), (844, 390)):
            resize(page, width, height)
            check_hits(page, ['#atlas-tour', '#atlas-close', '#atlas-weather'], minimum=44)
            check_hit(page, '#atlas-spots [data-site=grove]')
        anchor = APP + '.world.getLocalMech()'
        point = page.evaluate('[{0}.x, {0}.y]'.format(anchor))
        press(page, '#atlas-tour', True)
        page.wait_for_function(APP + '.theater.projection?.scene?.simTime > .1')
        assert not page.locator('#practice').is_visible() and not page.locator('#mobile-right').is_visible()
        assert page.evaluate("""() => {
            const app = window.__BATTLE_OF_KUNLUN__, tour = app.theater.projection.scene;
            return tour !== app.world && tour.presentation === 'tour' && !tour.mechs.length &&
              app.world.weather.condition === 'storm' && app.world.practice.roam.hold &&
              app.sound._ear.camera && app.sound._ear.x === tour.camX;
        }""")
        page.touchscreen.tap(433, 172)
        page.wait_for_function('!' + APP + '.theater.projection')
        assert page.locator('#practice').is_visible() and page.locator('#mobile-right').is_visible()
        assert page.evaluate('[{0}.x, {0}.y]'.format(anchor)) == point
        assert page.evaluate(APP + '.world.weather.condition') == 'storm'
        page.emulate_media(reduced_motion='reduce')
        press(page, '#practice-scene', True)
        press(page, '#atlas-tour', True)
        page.wait_for_function(APP + '.theater.projection?.scene?.simTime > .1')
        page.keyboard.press('w')
        assert not page.evaluate(APP + '.theater.projection')
        assert not page.evaluate(anchor + '.moveThrottle')
        assert page.evaluate('[{0}.x, {0}.y]'.format(anchor)) == point

        # Two real touch crossings on opposite banks. Only the sky is held.
        # Returning to the pier must neither clear the first dam nor cast for us.
        page.goto(base + GAME + '?roam=精卫&site=bend&weather=ebb')
        page.wait_for_function(APP + '?.world?.practice?.roam?.bank && ' + APP + '.world.practice.roam.hold')
        for mask in (2, 3):
            press(page, '#btn-skill-1', True)
            advance_practice(page, 'app.world.getLocalMech().lastRiverStone && app.world.getLocalMech().skillCooldowns[0] <= 0')
            press(page, '#btn-skill-1', True)
            advance_practice(page, 'app.world.zones.some(z => z.artId === "sandbar" && z.life > 0)')
            press(page, '#btn-phase', True)
            advance_practice(page, f'app.world.dryBanks === {mask}')
            expected = '归位' if mask == 2 else '合龙'
            page.wait_for_function("s => document.querySelector('#practice-help').textContent.includes(s)", arg=expected)
            assert page.locator('#practice-help').evaluate('e => e.scrollWidth <= e.clientWidth + 1')
            if mask == 2:
                press(page, '#practice-reset', True)
                assert page.evaluate(APP + '.world.dryBanks === 2 && ' + APP + '.world.practice.roam.bank.target.x < 1800')

        # The old channel is still playable after the second drag. An
        # ordinary touch release has an independent front in each direction.
        page.goto(base + GAME + '?roam=应龙&site=ford&weather=storm')
        page.wait_for_function(APP + '?.world?.practice?.roam?.hold')
        session = page.context.new_cdp_session(page)
        try:
            for dx, dy in ((-44, -5), (0, -46)):
                box = visible_box(page, '#btn-skill-1')
                x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
                session.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[dict(x=x, y=y)]))
                session.send('Input.dispatchTouchEvent', dict(type='touchMove', touchPoints=[dict(x=x+dx, y=y+dy)]))
                page.wait_for_function(APP + '.renderer._skillAim?.manual')
                session.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))
                if dx:
                    advance_practice(page, 'app.world.streams.length && app.world.getLocalMech().skillCooldowns[0] <= 0')
        finally:
            session.detach()
        advance_practice(page, 'app.world.streams.length === 2 && app.world.streams[1].remaining <= 0')
        assert page.evaluate("""() => {
          const [a,b] = window.__BATTLE_OF_KUNLUN__.world.streams;
          return a.life > 0 && a.life < b.life && a.dx < -.8 && b.dy < -.8;
        }""")
        assert '两道水' in page.locator('#practice-help').inner_text()

        # One un-aimed cast on the natural shore. The renderer gets the
        # hot footprint and two independent screens without a UI overlay.
        page.goto(base + GAME + '?roam=毕方')
        page.wait_for_function(APP + '?.world?.practice?.roam && ' + APP + '.world.simTime > .2')
        assert page.evaluate(APP + '.practice.cast(1)')
        page.wait_for_function(APP + '.world.zones.some(z => z.kind === "stubble")')
        assert page.evaluate(APP + '.world.zones.filter(z => z.kind === "steam").length') == 2
    finally:
        page.close()
        assert not errors, errors


def check_team_columns(page):
    assert page.locator('#go-lineups').evaluate("""el => {
        const [a,b] = el.querySelectorAll('.report-side');
        const left = [...a.querySelectorAll('.report-player')], right = [...b.querySelectorAll('.report-player')];
        const card = el.closest('.match-report'), box = card.getBoundingClientRect();
        const roles = ['marksman','mage','warrior','assassin','support'];
        const fit = r => r.scrollWidth <= r.clientWidth + 1;
        return el.dataset.order === 'role' && fit(card) && card.scrollHeight <= card.clientHeight + 1 &&
          a.getBoundingClientRect().right < b.getBoundingClientRect().left &&
          left.length === 5 && right.length === 5 && left.every((l, i) => {
            const r = right[i], p = l.getBoundingClientRect(), q = r.getBoundingClientRect();
            return l.dataset.role === roles[i] && r.dataset.role === roles[i] &&
              Math.abs(p.y-q.y) < 1 && p.bottom <= box.bottom && fit(l) && fit(r);
          });
    }"""), page.viewport_size
    check_hits(page, ['#report-sort', '#go-stats summary', '#btn-play-again', '#btn-back-menu',
                      '#btn-go-poster', '#btn-go-log'], 44)


def check_report_screen(browser, base):
    # Android can resolve fullscreen before settling the orientation lock.
    # Do not let that pending promise, the curtain, or a dialog swallow exit.
    page = browser.new_page(viewport=dict(width=844, height=390), has_touch=True, is_mobile=True,
                            service_workers='block')
    page.set_default_timeout(15000)
    errors = track_failures(page)
    try:
        page.add_init_script("""screen.orientation.lock = () => new Promise(ok => { window.finishLock = ok; });
            screen.orientation.unlock = () => { window.unlocked = true; };""")
        page.goto(base + GAME + '?demo=1')
        page.wait_for_function(APP + '?.world?.cinema && !document.querySelector("#film-skip").hidden')
        press(page, TOGGLE, True)
        page.wait_for_function("!!document.fullscreenElement && !!window.finishLock")
        page.evaluate("""() => {
            const app = window.__BATTLE_OF_KUNLUN__, w = app.world;
            app.theater.skipScene();
            const base = w.structures.find(s => s.kind === 'base' && s.team !== w.getLocalMech().team);
            base.hp = 0;
            base.destroyed = true;
            w.checkTeamVictory();
            app._tick(.04);
            app.theater.tick(2.01);
        }""")
        page.locator('#overlay-gameover.visible').wait_for()
        check_hits(page, [TOGGLE], minimum=44)
        assert page.locator(TOGGLE).inner_text() == '退出全屏'
        press(page, TOGGLE, True)
        page.wait_for_function("!document.fullscreenElement && window.unlocked")
        page.evaluate("window.finishLock()")
        page.evaluate(APP + '.theater.tick(6)')
        assert not page.evaluate('window.screenMode.isActive()')
        assert page.locator('#btn-autoplay').inner_text() == '恢复连播'
        assert page.locator('#overlay-gameover.visible').count() == 1
        assert not page.locator('#go-lineups .is-self').count()
        for width, height in [(844, 390), (568, 320), (480, 320)]:
            resize(page, width, height)
            check_team_columns(page)
        for key in ('damageDealt', 'allyHealing', 'siegeDamage', 'level'):
            page.locator('#report-sort').select_option(key)
            assert page.locator('#go-lineups').get_attribute('data-order') == key
            for side in ('allies', 'enemies'):
                stat = 'level' if key == 'level' else 'result'
                values = page.locator('#go-lineups .' + side + ' .report-' + stat).all_inner_texts()
                assert len(values) == 5 and values == sorted(values, key=int, reverse=True)
        page.locator('#report-sort').select_option('role')
        check_team_columns(page)
        press(page, TOGGLE, True)
        page.wait_for_function("!!document.fullscreenElement")
        check_team_columns(page)
        press(page, '#btn-go-log', True)
        page.locator('#round-log[open]').evaluate("el => Promise.all(el.getAnimations().map(a => a.finished))")
        check_hits(page, ['#round-log ' + TOGGLE, '#btn-log-close'], minimum=44)
        press(page, TOGGLE, True)
        page.wait_for_function("!document.fullscreenElement")
        assert page.locator('#round-log[open]').count() == 1
        press(page, '#btn-log-close', True)
        assert count_visible_screen_controls(page) == 1
    finally:
        page.close()
        assert not errors, errors


def check_cinema(browser, base):
    page = browser.new_page(viewport=dict(width=844, height=390), has_touch=True, is_mobile=True,
                            service_workers='block')
    page.set_default_timeout(18000)
    errors = track_failures(page)
    def cast():
        seats = page.evaluate(APP + '.world.mechs.map(m => [m.team, m.heroIdx, m.role])')
        ids = {hero for team, hero, role in seats}
        assert len(ids) == len(seats) == 10, seats
        for side in (0, 1):
            assert len({role for team, hero, role in seats if team == side}) == 5, seats
        name = page.evaluate(APP + '.world.getLocalMech().skin.name')
        assert page.locator('#film-take').text_content() == '接管' + name
        assert page.evaluate(APP + '.world.cinema.followHero === ' + APP + '.world.getLocalMech().heroIdx')
        return ids

    def check_follow(name):
        assert page.locator('#film-director').text_content() == '跟' + name
        assert page.locator('#film-take').text_content() == '接管' + name
        assert page.locator('#hud-mech-name').inner_text() == name
        assert page.locator('#mobile-right').is_visible() and not page.locator('#joy-pad').is_visible()
        assert page.evaluate("""name => {
            const {world: w, renderer: r, theater} = window.__BATTLE_OF_KUNLUN__;
            const actor = w.mechs.find(m => m.skin.name === name);
            const strip = document.querySelector('#playback').getBoundingClientRect();
            const log = document.querySelector('#observed-casts').getBoundingClientRect();
            const hp = document.querySelector('#hud-hero-bar').getBoundingClientRect();
            const clear = b => b.left >= strip.right || b.right <= strip.left || b.bottom <= strip.top;
            const pads = ['skill-1','skill-2','phase','attack','recover'].map(id => document.getElementById('btn-' + id));
            return w.aiEnabled && !w.cinema.automatic && w.cinema.followHero === actor.heroIdx &&
              (w._camAlly ?? w.getLocalMech().heroIdx) === actor.heroIdx &&
              r.camera.team === actor.team && theater.reel.team === actor.team &&
              (!log.width || (log.top >= hp.bottom && clear(log))) &&
              pads.every(p => p.disabled && p.offsetWidth && clear(p.getBoundingClientRect()));
        }""", name), name

    try:
        page.goto(base + GAME + '?demo=1')
        page.wait_for_function(APP + '?.world?.cinema && !document.querySelector("#film-skip").hidden')
        first = cast()
        pilot = page.evaluate(APP + '.world.getLocalMech().skin.name')
        assert page.locator('.app-shell').get_attribute('data-film') == 'pure'
        assert not page.locator('#hud-strip').is_visible()
        assert not page.locator('#mobile-right').is_visible()
        press(page, '#film-skip', True)
        page.locator('#playback').wait_for()
        buttons = ['#film-' + name for name in ('play', 'speed', 'director', 'choose', 'mode', 'take', 'leave')]
        check_hits(page, buttons, minimum=44)
        press(page, '#film-play', True)
        page.wait_for_function(APP + '.world.state === "paused"')
        pause_at = page.evaluate(APP + '.world.simTime')
        # Compare real painted widths at fixed positions, across both teams
        # and an entire nest. No extra layer or text may identify a side.
        health = page.evaluate("""() => {
            const a = window.__BATTLE_OF_KUNLUN__, w = a.world, r = a.renderer, ctx = r.ctx;
            const actors = [w.neutrals.find(c => c.parentId), w.mechs.find(m => m.team === 0),
                w.structures.find(s => s.role === 'outer'), w.mechs.find(m => m.team === 1),
                w.neutrals.find(c => c.kind === 'blue_buff')];
            const old = actors.map(({ x, y, hp }) => ({ x, y, hp }));
            const labels = new Set(), text = ctx.fillText;
            const camera = { camX: w.camX, camY: w.camY, camZoom: w.camZoom };
            const rect = ctx.fillRect, rounded = ctx.roundRect;
            let spans;
            const watch = draw => function(x, y, width, height, ...rest) {
                if (width > 0 && height >= 2 && height < 12) {
                    const {e, f} = this.getTransform();
                    const key = [Math.round(e), Math.round(f), x, y, height, this.fillStyle].join();
                    spans.set(key, width);
                }
                return draw.call(this, x, y, width, height, ...rest);
            };
            const paint = ratio => {
                spans = new Map();
                actors.forEach(m => { m.hp = ratio ? m.maxHp * ratio : 1; });
                a.renderWorld();
                return spans;
            };
            try {
                Object.assign(w, { camX: 1800, camY: 1800, camZoom: .82 });
                actors.forEach((m, i) => Object.assign(m, {x: 1800 + (i-2) * 270, y: 1800}));
                ctx.fillText = function(s, ...params) {
                    labels.add(s);
                    return text.call(this, s, ...params);
                };
                ctx.fillRect = watch(rect);
                ctx.roundRect = watch(rounded);
                const low = paint(0), half = paint(.5), full = paint(1);
                const bars = [...full].filter(([k, w]) => low.get(k) < half.get(k) && half.get(k) * 2 === w);
                return {count: bars.length, positions: new Set(bars.map(([k]) => k.split(',')[0])).size,
                    words: labels.has('蓝') || labels.has('红')};
            } finally {
                Object.assign(ctx, { fillText: text, fillRect: rect, roundRect: rounded });
                Object.assign(w, camera);
                actors.forEach((m, i) => Object.assign(m, old[i]));
                a.renderWorld();
            }
        }""")
        assert health == dict(count=5, positions=5, words=False), health
        press(page, '#film-choose', True)
        check_hits(page, [f'#film-cast [data-hero="{idx}"]' for idx in first], minimum=44)
        rival = page.locator('#film-cast button').nth(5)
        name = rival.text_content()
        pick = '#film-cast [data-hero="' + rival.get_attribute('data-hero') + '"]'
        page.evaluate("""name => {
            const w = window.__BATTLE_OF_KUNLUN__.world;
            const actor = w.mechs.find(m => m.skin.name === name);
            actor.skillCooldowns = [2.32, 4.1, 12.6];
            actor.recoverCd = 6.4;
            actor.recentCasts = [-1, 2, 1, 0].map(slot => ({slot, count: 1, at: w.simTime}));
            w.teamKills[actor.team] = 3;
        }""", name)
        press(page, pick, True)
        for width, height in [(480, 270), (667, 375), (844, 390)]:
            resize(page, width, height)
            check_follow(name)
        assert page.locator('#hud-team-score').text_content() == '3 : 0'
        assert [page.locator('#' + key + '-status').text_content() for key in
                ('skill1', 'skill2', 'phase', 'recover')] == ['2.4s', '5s', '13s', '7s']
        assert page.locator('#skill1-title').text_content() in page.locator('#observed-casts').inner_text()
        assert page.evaluate(APP + '.world.getLocalMech().skin.name') == pilot
        assert page.evaluate(APP + '.world.state') == 'paused'
        press(page, '#film-director', True)
        assert not page.locator('#mobile-right').is_visible()
        assert page.locator('.app-shell').get_attribute('data-film') == 'pure'
        assert name in page.locator('#film-director').get_attribute('aria-label')
        page.evaluate(APP + '.world.teamKills.fill(0)')
        press(page, '#film-speed', True)
        assert page.evaluate(APP + '.world.cinema.rate') == 2
        assert page.evaluate(APP + '.world.simTime') == pause_at
        press(page, '#film-play', True)
        page.wait_for_function(APP + '.world.simTime > ' + str(pause_at))
        press(page, '#film-mode', True)
        assert page.locator('#hud-strip').is_visible()
        press(page, '#film-director', True)
        check_follow(name)
        page.keyboard.press('Space')
        check_follow(name)
        page.keyboard.press('Tab')
        assert not page.evaluate(APP + '.world.cinema.automatic')
        next_name = page.locator('#film-take').text_content()[2:]
        assert next_name != name
        check_follow(next_name)
        press(page, '#film-director', True)
        assert page.locator('.app-shell').get_attribute('data-film') == 'tactical'
        press(page, '#film-mode', True)
        assert page.locator('#film-take').text_content() == '接管' + pilot
        # Advance only presentation time to check inactivity, not an entire match.
        assert page.evaluate("""() => {
            const app = window.__BATTLE_OF_KUNLUN__, w = app.world, a = app.sound;
            app.theater.tick(3.1);
            const film = w.cinema;
            film.observe({ kind: 'unbrace', x: w.camX < 1800 ? 3500 : 100, y: w.camY < 1800 ? 3500 : 100 }, w);
            if (film.caption.includes('门前')) return false;
            film.observe({ kind: 'unbrace', x: w.camX, y: w.camY }, w);
            if (!film.caption.includes('门前')) return false;
            w.cinema.mark({x: w.camX, y: w.camY}, '夔鼓裂山 · 两岸开道', 42, true);
            a.listenToValley(w, app.renderer);
            const ear = a.field?.listener;
            return a._submerged && ear?.camera && ear.x === w.camX && ear.y === w.camY &&
              a._sfxFilter?.type === 'lowpass' && a._bgmFilter?.type === 'lowpass';
        }""")
        page.locator('#chapter[data-line]').wait_for()
        assert page.locator('#theater[data-idle]').count()
        page.touchscreen.tap(454, 155)
        page.wait_for_function('!document.querySelector("#theater").hasAttribute("data-idle")')
        assert page.evaluate(APP + '.world.aiEnabled')
        page.evaluate("""() => {
            const app = window.__BATTLE_OF_KUNLUN__, film = app.world.cinema;
            const w = app.world;
            film.mark({x: w.camX, y: w.camY}, '夔鼓裂山', 48, true, '破山开道');
            app.theater.tick(.97);
            app.renderWorld();
            window.watchingReel = app.theater.reel;
        }""")
        assert not page.locator('#chapter[data-line]').count()
        # A distant first feat cuts on the next paint. At double speed even
        # the last frame of the original fight must survive the insert.
        assert page.evaluate("""() => {
            const app = window.__BATTLE_OF_KUNLUN__, w = app.world, film = w.cinema;
            const remote = w.mechs.find(m => !m.dead && m.kind === 'bot' &&
              (Math.abs(m.x - w.camX) * w.camZoom > w._viewLogicalW * .48 ||
               Math.abs(m.y - w.camY) * w.camZoom > w._viewLogicalH * .55));
            if (!remote || film.title !== '破山开道') return false;
            const camera = [w.camX, w.camY, w.camZoom];
            film.witness(remote, 'lostLock', remote, null, true);
            app._tick(.016);
            const call = document.querySelector('#chapter[data-call="feat"][data-line]');
            if (!call?.textContent.includes(remote.skin.name + '「雾隐门前」') ||
                Math.abs(w.camX - remote.x) * w.camZoom > w._viewLogicalW * .45 ||
                Math.abs(w.camY - remote.y) * w.camZoom > w._viewLogicalH * .45) return false;
            const at = w.simTime;
            for (let i = 0; i < 10 && film.insert; i++) app._tick(.03, .22);
            return !film.insert && at === w.simTime && film.title === '破山开道' &&
                camera.every((v,i) => Math.abs(v - [w.camX, w.camY, w.camZoom][i]) < .01);
        }""")
        press(page, '#film-choose', True)
        press(page, pick, True)
        old_side = page.evaluate(APP + '.world.getLocalMech().team')
        check_follow(name)
        box = visible_box(page, '#btn-skill-1')
        page.touchscreen.tap(box['x'] + box['width']/2, box['y'] + box['height']/2)
        assert page.evaluate(APP + '.world.aiEnabled')
        assert page.evaluate(APP + '.renderer.camera.team') == 1 - old_side
        press(page, '#film-take', True)
        assert page.locator('#btn-skill-1').is_enabled()
        assert page.evaluate(APP + '.world.getLocalMech().skin.name') == name
        assert page.evaluate(APP + '.renderer.camera.team') == 1 - old_side
        assert page.evaluate(APP + '.theater.reel !== window.watchingReel')
        assert page.evaluate("""() => {
            const {world: w, renderer: r, sound: a} = window.__BATTLE_OF_KUNLUN__;
            return !a._submerged && a.field.listener === w.getLocalMech() &&
              !w.cinema && !w.aiEnabled && !w._camPeek && w._camAlly == null &&
              r.camera.camZoom === w.camZoom && w.mechs.length === 10 &&
              !r.targets.some(t => t.actor.heroIdx != null && t.actor.team !== w.getLocalMech().team);
        }""")
        assert page.locator('#hud-strip').is_visible() and page.locator('#mobile-right').is_visible()
        assert not page.locator('#playback').is_visible()
        page.evaluate(APP + '.setAI(true)')
        assert not page.evaluate(APP + '.world.cinema')

        def record_clash():
            # A busy worker can reach an actual fight before the handoff.
            # Stage a fresh, witnessed duel between living seats. Advancing
            # only the render clock cannot age an unrelated, earlier cue.
            shot = page.evaluate("""() => {
                const app = window.__BATTLE_OF_KUNLUN__, w = app.world;
                const local = w.getLocalMech(), reel = app.theater.reel;
                const a = local.dead ? w.mechs.find(m => m.team === local.team && !m.dead) : local;
                const b = w.mechs.find(m => m.team !== local.team && !m.dead);
                const before = { at: w.simTime, state: w.state, score: reel.best.score };
                if (!a || !b) return {before, missing: true};
                const x = (w.structures[0].x + w.structures[1].x) / 2;
                const y = (w.structures[0].y + w.structures[1].y) / 2;
                Object.assign(a, {x: x-135, y, angle: 0, lastSpeed: 150, combatDelay: 1});
                Object.assign(b, {x: x+135, y, angle: Math.PI, lastSpeed: 130, combatDelay: 1,
                    hp: Math.round(b.maxHp * .25) + 43});
                w.vfxArcs.length = 0;
                let visible, contact;
                for (let i = 0; i < 15; i++) {
                    w.simTime += .23;
                    a.x += 6;
                    b.x -= 7;
                    if (i === 8) {
                        b.hp -= 43;
                        visible = w.hasSight(a.team, a) && w.hasSight(a.team, b);
                        a.attackAnimTimer = .16;
                        a.attackAimAngle = 0;
                        w.addShockwave(b.x, b.y, 112, '#aafffc', 'frost');
                        w.vfxArcs.push({style: 'transfer', turn: 'ram', maxLife: .82, life: .81,
                            witnesses: 1 << a.team, x1: a.x, y1: a.y, x2: b.x, y2: b.y});
                    }
                    app.renderWorld();
                    if (i === 8) {
                        contact = reel.focus.turn;
                        w.vfxArcs.pop();
                    }
                }
                return {before, visible, contact, ready: reel.ready, turn: reel.best.turn, score: reel.best.score};
            }""")
            assert shot.get('visible') and shot['contact'] == 'ram', shot
            assert shot['ready'] and shot['turn'] == 'ram', shot

        def replay_clash(key):
            report = page.evaluate("[window.__BATTLE_OF_KUNLUN__.world.simTime, JSON.stringify(localStorage)]")
            check_hits(page, ['#btn-go-log', '#btn-go-replay'], minimum=44)
            press(page, '#btn-go-replay', True)
            page.locator('#theater[data-projection="memory"]').wait_for()
            assert not page.locator('#overlay-gameover').is_visible()
            assert count_visible_screen_controls(page) == 1
            clip = page.evaluate("""() => {
                const app = window.__BATTLE_OF_KUNLUN__, shot = app.theater.projection;
                const peak = shot.scene.reel.times[shot.scene.reel.peak];
                const beat = offset => {
                    shot.scene.simTime = peak + offset;
                    app.theater.advanceView(0);
                    return document.querySelector('#chapter[data-line]')?.textContent || '';
                };
                const lead = beat(-1), contact = beat(0);
                const isolated = app.world !== shot.scene && app.world.state === 'gameover';
                const active = shot.scene.mechs.length >= 2 && app.sound._submerged && shot.scene.slow;
                const strokes = shot.scene.vfxArcs.map(a => a.style);
                return {peak, lead, contact, isolated, active, strokes, result: beat(.42), best: shot.scene.reel.best};
            }""")
            assert clip['active'] and clip['isolated'] and 'transfer' in clip['strokes'], clip
            assert clip['lead'] and not clip['contact'] and '壁' in clip['result'] and clip['lead'] != clip['result'], clip
            if key:
                page.keyboard.press('r')
            else:
                page.touchscreen.tap(367, 177)
            page.locator('#overlay-gameover.visible').wait_for()
            assert page.evaluate(APP + '.world.state === "gameover" && !' + APP + '.sound._submerged')
            assert not page.locator('#chapter[data-line]').count()
            assert report == page.evaluate("[window.__BATTLE_OF_KUNLUN__.world.simTime, JSON.stringify(localStorage)]")

        def end_match(watch_curtain=False):
            assert page.evaluate("""watch => {
                const app = window.__BATTLE_OF_KUNLUN__, w = app.world;
                w.awaitingPilot = false;
                const tree = w.structures.find(s => s.kind === 'base' && s.team !== w.getLocalMech().team);
                tree.hp = 0;
                tree.destroyed = true;
                w.checkTeamVictory();
                app._tick(.04);
                if (!watch) return !!w.finale === app.sound._submerged;
                const at = w.simTime;
                app.theater.tick(.97);
                app.renderWorld();
                if (!w.finale || !app.sound._submerged || !document.querySelector('#theater[data-wide]') ||
                    document.querySelector('#overlay-gameover.visible')) return false;
                app.theater.tick(1.04);
                return w.simTime === at && !w.finale && !app.theater.report && !app.sound._submerged;
            }""", watch_curtain)

        page.evaluate(APP + '.setAI(false)')
        record_clash()
        end_match()
        assert page.evaluate('!!' + APP + '.world.finale')
        assert not page.locator('#overlay-gameover').is_visible()
        assert not page.locator('#theater[data-wide]').count()
        page.keyboard.press('Enter')
        page.locator('#overlay-gameover.visible').wait_for()
        assert '再来一局' in page.locator('#btn-play-again').text_content()
        assert not page.locator('#btn-autoplay').is_visible()
        assert page.evaluate(APP + '.career.data.matches') == 1
        assert not page.evaluate(APP + '.sound._submerged')

        replay_clash(True)
        # Pick a beast from the first cast. Watching must not reserve it in the second.
        press(page, '#btn-back-menu', True)
        choice = min(first)
        press(page, f'.hero-card[data-hero-idx="{choice}"]', True)
        press(page, '.core-mod-btn[data-mod="2"]', True)
        press(page, '#training-menu', True)
        press(page, '#btn-start-ai', True)
        page.wait_for_function(APP + '.world.cinema?.automatic')
        assert first.isdisjoint(cast())
        page.evaluate(APP + '.theater.skipScene()')
        # Held movement and key repeat must not immediately reclaim a handed-off seat.
        page.keyboard.down('w')
        assert page.evaluate(APP + '.theater.canReturn')
        page.keyboard.press('t')
        page.keyboard.down('w')
        page.keyboard.up('w')
        assert page.evaluate("""() => {
            const {world: w, input} = window.__BATTLE_OF_KUNLUN__;
            return w.aiEnabled && w.getLocalMech().aiAuto && w.cinema?.pure &&
                !w.cinema.intro && !w.cinema.automatic && !input._keysHeld.up;
        }""")
        press(page, '#film-director', True)
        assert page.evaluate(APP + '.world.cinema.automatic')
        page.keyboard.press('p')
        page.keyboard.press('Tab')
        chosen = page.evaluate(APP + '.world._camAlly')
        assert chosen is not None and page.evaluate(APP + '.world.state') == 'paused'
        page.keyboard.press('t')
        assert page.evaluate(APP + '.world.getLocalMech().heroIdx') == chosen
        assert page.evaluate(APP + '.world.state') == 'playing'
        # Holding the stick suppresses the usual synthetic click on Android.
        # Releasing just the second finger must hand over immediately.
        session = page.context.new_cdp_session(page)
        try:
            def finger(selector, number):
                box = visible_box(page, selector)
                return dict(x=box['x'] + box['width']/2, y=box['y'] + box['height']/2, id=number)

            stick, button = finger('#joy-pad', 1), finger('#btn-ai', 2)
            session.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[stick]))
            stick['x'] += 42
            session.send('Input.dispatchTouchEvent', dict(type='touchMove', touchPoints=[stick]))
            page.wait_for_function(APP + '.input._moveSources.joy.active')
            session.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[stick, button]))
            session.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[button]))
            assert page.evaluate(APP + '.world.cinema?.pure && !' + APP + '.input.joyOrigin')
            session.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[stick]))
        finally:
            session.detach()
        assert page.evaluate(APP + '.world.aiEnabled')
        page.wait_for_function('!!' + APP + '.world.aiPlan')
        record_clash()
        records = APP + '.career.data'
        played = page.evaluate(records)
        end_match(watch_curtain=True)
        page.locator('#overlay-gameover.visible').wait_for()
        assert '连播下一场' in page.locator('#btn-play-again').text_content()
        replay_clash(False)
        assert page.locator('#btn-autoplay').inner_text() == '恢复连播'
        page.evaluate(APP + '.theater.tick(6)')
        assert page.locator('#overlay-gameover.visible').count()

        page.emulate_media(reduced_motion='reduce')
        page.wait_for_function(APP + '.renderer._reducedMotion')
        press(page, '#btn-play-again', True)
        page.wait_for_function(APP + '.world.cinema?.automatic')
        third = cast()
        assert len(first & third) == 5
        assert page.evaluate("""() => {
            const {world: w, sound: a, renderer: r} = window.__BATTLE_OF_KUNLUN__;
            w.cinema.mark(w.getLocalMech(), '穷奇倒地 · 谁人夺牙', 50, true);
            a.listenToValley(w, r);
            return !w.cinema.intro && !w.cinema.slow && !a._submerged;
        }""")
        assert not page.locator('#film-skip').is_visible()
        resize(page, 568, 320)
        # A busy resize can outlast the three-second playback bar. Check
        # the real idle state and wake it with one tap before hit testing.
        page.wait_for_function("""() => document.querySelector('#theater[data-idle]') &&
            getComputedStyle(document.querySelector('#playback')).pointerEvents === 'none'""")
        page.touchscreen.tap(284, 160)
        assert page.evaluate(APP + '.world.cinema?.automatic && !document.querySelector("#theater[data-idle]")')
        check_hits(page, buttons, minimum=44)
        press(page, '#film-speed', True)
        press(page, '#film-mode', True)
        end_match()
        assert not page.evaluate(APP + '.world.finale')
        page.locator('#overlay-gameover.visible').wait_for()
        again, toggle = page.locator('#btn-play-again'), page.locator('#btn-autoplay')
        check_hits(page, ['#btn-play-again', '#btn-autoplay', '#btn-back-menu', '#btn-go-poster'], minimum=44)
        assert page.locator('.go-actions button').evaluate_all('buttons => buttons.every(b => b.scrollWidth <= b.clientWidth)')
        press(page, '#btn-autoplay', True)
        page.evaluate(APP + '.theater.tick(6)')
        assert toggle.inner_text() == '恢复连播' and again.inner_text() == '连播下一场'
        press(page, '#btn-autoplay', True)
        page.keyboard.press('Escape')
        assert toggle.inner_text() == '恢复连播'
        press(page, '#btn-autoplay', True)
        press(page, '#go-stats summary', True)
        assert toggle.inner_text() == '恢复连播'
        press(page, '#go-stats summary', True)
        # No clicks after resuming. The actual display loop must open the next
        # game even with reduced motion, independent of double-speed playback.
        start = monotonic()
        press(page, '#btn-autoplay', True)
        page.wait_for_function(APP + '.world.cinema?.automatic')
        assert monotonic() - start >= 4.5
        assert third.isdisjoint(cast())
        assert page.evaluate(APP + '.world.cinema.rate') == 2
        assert page.locator('.app-shell').get_attribute('data-film') == 'tactical'
        end_match()
        assert toggle.inner_text() == '取消连播'
        resize(page, 320, 568)
        page.locator(GATE + '[open]').wait_for()
        resize(page, 568, 320)
        toggle.wait_for()
        assert toggle.inner_text() == '恢复连播'
        assert page.evaluate(records) == played
        press(page, '#btn-play-again', True)
        page.wait_for_function(APP + '.world.cinema?.automatic')
        assert len(third & cast()) == 5
        press(page, '#film-choose', True)
        check_hits(page, ['#film-choose', '#film-take', '#film-cast button:first-of-type',
                          '#film-cast button:last-of-type'], minimum=44)
        press(page, '#film-cast button:last-of-type', True)
        target_name = page.locator('#film-take').text_content()[2:]
        page.keyboard.press('w')
        assert not page.evaluate(APP + '.world.cinema')
        assert not page.evaluate(APP + '.world.aiEnabled')
        assert page.evaluate(APP + '.world.getLocalMech().skin.name') == target_name
        # Return while paused. Select the other side without a new draw, a
        # respawn, or any time passing until the next explicit takeover.
        press(page, '#btn-pause', True)
        before = page.evaluate(APP + '.world.simTime')
        check_hits(page, ['#btn-ai'], minimum=44)
        assert '不计个人战绩' in page.locator('#pause-tip').text_content()
        back = page.locator('#btn-ai')
        assert back.inner_text().strip() == '回剧场' and back.evaluate('b => b.scrollWidth <= b.clientWidth')
        assert page.evaluate("""() => {
            const w = window.__BATTLE_OF_KUNLUN__.world;
            window.lastSeat = w.getLocalMech();
            window.lastCast = w.mechs.slice();
            Object.assign(window.lastSeat, {dead: true, hp: 0, respawnTimer: 8.5});
            return w.state === 'paused';
        }""")
        press(page, '#btn-ai', True)
        assert not page.locator('#overlay-pause').is_visible()
        assert page.locator('#film-play').get_attribute('aria-label') == '播放'
        check_follow(target_name)
        assert page.locator('.app-shell').get_attribute('data-film') == 'tactical'
        assert page.evaluate(APP + '.world.cinema.rate') == 2
        press(page, '#film-choose', True)
        assert page.locator('#film-cast button').count() == 10
        assert page.locator('#film-cast [aria-pressed=true]').get_attribute('data-wait') == '9s'
        other = page.locator('#film-cast button').nth(5)
        other_name = other.text_content()
        press(page, '#film-cast [data-hero="' + other.get_attribute('data-hero') + '"]', True)
        assert page.evaluate(APP + '.world.simTime') == before
        assert page.evaluate(APP + '.world.getLocalMech() === window.lastSeat && window.lastSeat.aiAuto')
        assert page.evaluate('window.lastSeat.respawnTimer') == 8.5
        check_follow(other_name)
        # The director keeps a different control seat. Neither a detour
        # through that seat nor a camera cut should erase the last subject.
        press(page, '#film-director', True)
        assert page.locator('#film-take').text_content() == '接管' + target_name
        press(page, '#film-take', True)
        assert page.evaluate(APP + '.world.getLocalMech() === window.lastSeat')
        page.keyboard.press('t')
        check_follow(other_name)
        press(page, '#film-director', True)
        press(page, '#film-director', True)
        check_follow(other_name)
        assert page.evaluate(APP + '.world.getLocalMech() === window.lastSeat && window.lastSeat.aiAuto')
        press(page, '#film-take', True)
        assert page.evaluate(APP + '.world.getLocalMech().skin.name') == other_name
        assert page.evaluate("""() => {
            const {world: w, renderer: r} = window.__BATTLE_OF_KUNLUN__;
            return !w.cinema && !w.aiEnabled && w.state === 'playing' && w._camAlly == null &&
                w.mechs.every((m, i) => m === window.lastCast[i]) && window.lastSeat.kind === 'bot' &&
                r.camera.team === 1 - window.lastSeat.team && w.getLocalMech().team === r.camera.team;
        }""")
        end_match()
        assert '不计战绩' in page.locator('#overlay-gameover .panel-eyebrow').text_content()
        assert not toggle.is_visible() and page.evaluate(records) == played
        press(page, '#btn-back-menu', True)
        assert page.locator('.hero-card.selected').get_attribute('data-hero-idx') == str(choice)
        assert page.locator('.core-mod-btn[aria-checked=true]').get_attribute('data-mod') == '2'
        press(page, '#btn-start', True)
        assert page.evaluate(APP + '.world.getLocalMech().heroIdx') == choice
        assert page.evaluate(APP + '.world.getLocalMech().coreMod') == 2
        assert back.inner_text().strip() == 'AI'
        press(page, '#btn-ai', True)
        assert page.evaluate(APP + '.world.aiEnabled && !' + APP + '.world.cinema')
        assert not page.evaluate(APP + '.theater.hasReturned')
    finally:
        page.close()
        assert not errors, errors


def check_preferences_page(browser, base):
    page = browser.new_page(viewport=dict(width=844, height=390), is_mobile=True, has_touch=True)
    errors = track_failures(page)
    check_preferences(page, base)
    assert not errors, errors
    page.close()


# One group keeps dependent checks on the same page (notably the practice
# and match control positions). Other groups can start from a clean profile.
SITE = (check_report_screen, check_missing_bookmarks, check_portal, check_river_trial, check_cold_lobby, check_cinema, check_tour, check_hillsides, check_preferences_page, check_restricted_browser)
SCENES = {
    'play': (check_lobby, check_choices, check_room, check_split_aim, check_practice, check_match, check_report_practice),
    'guide': (check_overview, check_guide, check_observation, check_trials),
    'lessons': (check_lesson, check_lesson_library, check_free_combo, check_weather_lesson),
    'offline': (check_offline,),
}
# A nested assertion needs the same scene, inputs and transitions as its parent.
NESTED = {
    check_preferences_page: (check_preferences, check_play_settings),
    check_lobby: (check_gate,),
    check_room: (check_rematch_layout, check_room_insets),
    check_practice: (check_drag_cancel, check_positioning, check_body_block),
    check_match: (check_quick_orders, check_fullscreen, check_clock, check_hud_insets, check_landscape_hud,
                  check_drag_cancel, check_map_drag, check_moving_stick, check_ai_controls, check_tactical_map),
    check_offline: (check_study_links, check_invite_layout, check_mountain_weather, check_impact_edges),
}


def pace_background_paints(page):
    # The tests assert frames, not frame rate. While the driver queries
    # the DOM, keep running the real simulation, audio and HUD on every
    # tick but batch redundant intermediate canvas paints. Never defer
    # a scene change, resize, targeting, camera peek or physical joystick.
    page.evaluate("""() => {
        const app = window.__BATTLE_OF_KUNLUN__;
        const proto = Object.getPrototypeOf(app), paint = proto.renderWorld;
        let last, layout, scene, board, dragging;
        proto.renderWorld = function () {
            const now = performance.now();
            const expanded = this.hud.leaderboardExpanded;
            // endPlacement clears drag *before* painting the restored target.
            // That paint must reach the hit list even on a very fast retry.
            const released = dragging && !this.practice?.drag;
            dragging = !!this.practice?.drag;
            if (released || this.practice && !this.renderer.targets.length) last = -Infinity;
            if (this.world.state === 'playing' && scene === this.world && this.renderer.camera &&
                this._hudLayout === layout && expanded === board && !this.renderer._skillAim &&
                !this.world._camPeek && !this.input.joyOrigin && !dragging &&
                !this.practice?.dirty && now - last < 120) return;
            scene = this.world;
            layout = this._hudLayout;
            board = expanded;
            last = now;
            return paint.call(this);
        };
    }""")


def check_device(browser, base, device, steps):
    touch = device == 'mobile'
    # Exercise both full and reduced backing-store paths at the same CSS viewports.
    reduced = steps[0] in (*SCENES['guide'], *SCENES['lessons'], check_offline)
    context = browser.new_context(viewport=dict(width=360, height=640) if touch else dict(width=1366, height=768),
                                  is_mobile=touch, has_touch=touch, reduced_motion='reduce',
                                  service_workers='allow' if check_offline in steps else 'block',
                                  device_scale_factor=.5 if reduced else 1)
    try:
        if any(s in steps for s in (check_lobby, check_match, check_report_practice, check_fullscreen, check_quick_orders)):
            page, errors = open_lobby(context, base, touch)
        else:
            page = context.new_page()
            page.set_default_timeout(18000)
            errors = track_failures(page)
            if touch:
                page.set_viewport_size(dict(width=640, height=360))
            page.goto(base + GAME)
            page.wait_for_function(APP + '?.lobby')
        # A busy multi-process run may queue the first desktop canvas and
        # deferred modules behind several mobile decodes. Only lengthen the
        # watchdog, never game deadlines or intervals between interactions.
        if not touch:
            page.set_default_timeout(30000)
        page.evaluate('document.fonts.ready')
        if check_offline not in steps:
            pace_background_paints(page)
        training = None
        for step in steps:
            start = monotonic()
            if step in (check_overview, check_guide, check_room):
                press(page, 'button.hero-card[data-hero-idx="19"]', touch)
            if step in (check_lesson, check_lesson_library):
                press(page, 'button.hero-card[data-hero-idx="17"]', touch)
            if step in (check_match, check_quick_orders) and not touch and not page.evaluate(APP + '.clickMove'):
                press(page, '#solo-menu', touch)
                press(page, '#solo-walk', touch)
                press(page, '#solo-dialog [data-dismiss]', touch)
            if step in (check_clock, check_quick_orders, check_fullscreen):
                press(page, '#btn-start', touch)
                page.wait_for_function(APP + "?.world?.state === 'playing'")
                if step == check_clock:
                    check_clock(page)
                else:
                    step(page, touch)
            elif step == check_offline:
                resize(page, *((844, 390) if touch else (1280, 720)))
                check_offline(context, page, base + GAME, touch)
            elif step == check_match:
                resize(page, *((640, 360) if touch else (1366, 768)))
                check_match(page, touch, training)
            elif step == check_report_practice:
                if check_match not in steps:
                    press(page, '#btn-start', touch)
                    page.wait_for_function(APP + "?.world?.state === 'playing'")
                check_report_practice(page, touch)
                press(page, '#btn-back-menu', touch)
            else:
                result = step(page, touch)
                if step == check_practice:
                    training = result
            assert not errors, errors
            print(f'PASS {device} {step.__name__} {monotonic()-start:.1f}s', flush=True)
    finally:
        context.close()


def run_groups(groups):
    # Browser startup is expensive. Reuse one per worker, keeping each
    # scenario's cookies, storage, SW and input devices in its own context.
    with ThreadingHTTPServer(('127.0.0.1', 0), QuietHandler) as server, sync_playwright() as playwright:
        Thread(target=server.serve_forever, kwargs={'poll_interval': .05}, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}/'
        # Playwright redirects shared bitmaps to the profile volume by
        # default, which can fill a small disk with several concurrent fights.
        shm = Path('/dev/shm')
        use_shm = shm.is_dir() and shutil.disk_usage(shm).free > 1_500_000_000
        browser = playwright.chromium.launch(
            executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'),
            ignore_default_args=['--disable-dev-shm-usage'] if use_shm else [],
            args=['--disable-gpu', '--disable-accelerated-2d-canvas',
                  '--disable-smooth-scrolling', '--num-raster-threads=1'])
        errors = []
        try:
            for device, steps in groups:
                try:
                    if device:
                        check_device(browser, base, device, steps)
                    else:
                        for step in steps:
                            start = monotonic()
                            if step == check_updating_game:
                                step(browser)
                            else:
                                step(browser, base)
                            print(f'PASS {step.__name__} {monotonic()-start:.1f}s', flush=True)
                except Exception:
                    print('FAIL', device or 'site', [fn.__name__ for fn in steps] if device else step.__name__, flush=True)
                    traceback.print_exc()
                    errors.append(device or step.__name__)
            assert not errors, f'Failed groups: {errors}'
        finally:
            browser.close()
            server.shutdown()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--only', action='append', help='function name substring or group, e.g. cold, lesson, mobile')
    parser.add_argument('--device', choices=('mobile', 'desktop'))
    parser.add_argument('--jobs', type=int, choices=range(1, 5),
                        default=3 if (os.cpu_count() or 1) < 4 else 4)
    parser.add_argument('--list', action='store_true', help='list matching cases without opening a browser')
    args = parser.parse_args()
    work = os.getenv('CHECK_WORK')
    if work and work != GAME.split('/')[1]:
        parser.error('Unknown work ' + work)
    keywords = [value.lower().replace('-', '_') for value in args.only or ['']]
    groups = []

    def select(device, name, functions):
        steps = []
        for case in functions:
            if any(word in (device, name) or word in case.__name__ for word in keywords):
                steps.append(case)
                continue
            children = [child for child in NESTED.get(case, ()) if any(word in child.__name__ for word in keywords)]
            if children:
                direct = (check_clock, check_quick_orders, check_fullscreen)
                steps.append(children[0] if len(children) == 1 and children[0] in direct else case)
        if steps:
            if name == 'lessons':
                # Within the same input profile the last drill goes back
                # to the roster. Reuse its decoded valley and app modules.
                for owner, course in groups:
                    if device == owner and course[0] in SCENES['guide']:
                        course.extend(steps)
                        return
            groups.append((device, steps))

    devices = [args.device] if args.device else ['mobile', 'desktop']
    for name, cases in SCENES.items():
        if name == 'offline' and not args.device:
            if not work:
                select(None, 'offline', (check_updating_game,))
            select(None, 'site', (check_restricted_browser,) if work else SITE)
        for device in devices:
            select(device, name, cases)
    # Timings are meaningful only on an idle machine. Keep the probe
    # out of the parallel release run, and do not pace its paints.
    if keywords == ['ford_performance']:
        groups = [(None, (check_ford_performance,))]
    if not groups:
        parser.error('No matching check. Use --list for available checks.')
    if args.list:
        for device, steps in groups:
            for step in steps:
                print(device or 'site', step.__name__, *(f.__name__ for f in NESTED.get(step, ())))
        return
    assert Path('index.html').is_file()
    start = monotonic()
    jobs = min(len(groups), args.jobs)
    if jobs == 1:
        run_groups(groups)
    else:
        # Front-load the two long battles and the interactive courses.
        # Distribute the independent checks by measured relative work,
        # so one worker doesn't inherit the phone fight and both installs.
        def cost(group):
            device, steps = group
            if check_match in steps:
                return 15 if device == 'mobile' else 9
            if check_trials in steps:
                return 12 if check_lesson in steps else 7
            if check_offline in steps:
                return 6
            return len(steps) + 1
        lanes, loads = [[] for _ in range(jobs)], [0] * jobs
        for group in sorted(groups, key=cost, reverse=True):
            lane = loads.index(min(loads))
            lanes[lane].append(group)
            loads[lane] += cost(group)
        with ProcessPoolExecutor(max_workers=jobs) as pool:
            for future in as_completed([pool.submit(run_groups, lane) for lane in lanes]):
                future.result()
    print(f'PASS {len(groups)} groups, {jobs} workers in {monotonic()-start:.1f}s', flush=True)


if __name__ == '__main__':
    main()
