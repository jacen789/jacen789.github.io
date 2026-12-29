"""Run from the repository root with Python Playwright and its Firefox build."""
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright


class StaticFiles(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class LocalSignalling:
    """Relay PeerJS offers and candidates. Gameplay stays on real data channels."""
    def __init__(self):
        self.peers = {}
        self.lose_next = False

    def connect(self, socket):
        peer = parse_qs(urlsplit(socket.url).query)['id'][0]
        if self.lose_next:
            self.lose_next = False
            return
        if peer in self.peers:
            socket.send(json.dumps({'type': 'ID-TAKEN', 'payload': {'msg': 'occupied'}}))
            return

        def relay(raw):
            packet = json.loads(raw)
            # No seat credentials in an offer visible to a signalling provider.
            metadata = packet.get('payload', {}).get('metadata', {})
            assert 'key' not in metadata
            destination = self.peers.get(packet.get('dst'))
            if destination:
                destination.send(json.dumps({**packet, 'src': peer}))

        self.peers[peer] = socket
        socket.on_message(relay)
        socket.send('{"type":"OPEN"}')


def join(browser, server_url, relay, seat, errors):
    page = browser.new_page(viewport={'width': 844, 'height': 390}, has_touch=True, service_workers='block')
    page.set_default_timeout(45000)
    page.route_web_socket('**/*', relay.connect)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script("""window.RTCPeerConnection = class extends RTCPeerConnection {
        constructor(opts, ...args) { super({ ...opts, iceServers: [] }, ...args); }
    }""")
    page.goto(server_url)
    page.wait_for_function('window.__BATTLE_OF_KUNLUN__?.lobby')
    page.evaluate('document.fonts.ready')
    page.locator('#btn-multiplayer').click()
    page.wait_for_function('window.__BATTLE_OF_KUNLUN__?.multiplayer?.transport')
    page.evaluate("""() => {
        window.app = window.__BATTLE_OF_KUNLUN__;
        window.room = app.multiplayer;
        window.world = app.world;
        window.signals = [];
        const receive = room.transport.onMessage;
        room.transport.onMessage = message => {
            if (message.type === 'signal') signals.push(message.kind);
            receive(message);
        };
    }""")
    page.locator('#duel-name').fill(['霁川', '长林', '秋谷'][seat])
    page.locator('.duel-swatch[data-hero-idx="2"]').click()
    page.locator('#duel-room').fill('TESTROOM')
    page.locator('#duel-join').click()
    page.wait_for_function('room.connected' if seat else 'room.host && room.transport.peer?.open')
    return page


def check_rotation(host, page, seat):
    tick = host.evaluate('room.match.tick')
    page.set_viewport_size({'width': 390, 'height': 844})
    page.wait_for_function('app._screenBlocked && world.aiEnabled')
    host.wait_for_function("tick => room.match.tick > tick + 3 && !room.match.paused", arg=tick)
    if seat:
        host.wait_for_function("id => world.getHumanMech(id).linkPilot", arg=seat)
    page.set_viewport_size({'width': 844, 'height': 390})
    page.wait_for_function('!app._screenBlocked && world.aiEnabled')
    if seat:
        host.wait_for_function("id => !world.getHumanMech(id).linkPilot", arg=seat)
    page.keyboard.press('w')
    page.wait_for_function('!world.aiEnabled')


def exercise(browser, url, count, coop=False):
    relay = LocalSignalling()
    errors = []
    host = join(browser, url, relay, 0, errors)
    if coop:
        host.locator('#duel-rule-teams').select_option('coop')
    pages = [host] + [join(browser, url, relay, i, errors) for i in range(1, count)]
    guest = pages[-1]
    for i, page in enumerate(pages):
        page.wait_for_function('n => room.connected && room.players.length === n', arg=count)
        page.locator('#duel-seal button').nth((i + 1) % 3).click()
    if count == 2:
        team = host.evaluate('room.players[0].team')
        guest.locator('#duel-switch').click()
        guest.wait_for_function("document.querySelector('#duel-status').textContent.includes('对抗双方')")
        assert host.evaluate('room.roomRules.revision === 0 && room.players[0].team !== room.players[1].team')
        host.locator('[data-seat="0"]').click()
        assert host.locator('[data-seat="0"]').get_attribute('aria-pressed') == 'true'
        host.locator('[data-seat="1"]').click()
        guest.wait_for_function('t => room.roomRules.revision === 1 && room.players[1].team === t && room.players[0].team !== t', arg=team)
    if coop:
        assert not guest.locator('#duel-switch').is_visible()
        guest.locator('#duel-ready').click()
        host.wait_for_function('room.players.at(-1).ready')
        host.locator('#duel-rule-level').select_option('expert')
        guest.wait_for_function("room.roomRules.difficulty === 'expert' && !room.players.some(p => p.ready)")
        assert guest.locator('#duel-rule-teams').is_disabled()
        assert guest.locator('#duel-rule-level').input_value() == 'expert'
        assert guest.evaluate('new Set(room.players.map(p => p.team)).size') == 1
    for page in pages:
        page.wait_for_function('room.players.every(p => p.coreMod === (p.id + 1) % 3)')
        page.locator('#duel-ready').click()
    for i, page in enumerate(pages):
        page.wait_for_function("room.match?.phase === 'playing' && world.state === 'playing'")
        assert page.evaluate('world.getLocalMech().coreMod') == (i + 1) % 3
        if coop:
            assert page.evaluate('world.coopTeam === world.getLocalMech().team')
            assert page.evaluate('world.mechs.filter(m => m.team !== world.coopTeam && m.kind === "bot").length') == 5
            assert page.evaluate('world.difficulty') == 'expert'
    if coop:
        check_rotation(host, guest, count - 1)
        check_rotation(host, host, 0)
    elif count == 3:
        assert host.evaluate('room.players[0].color !== room.players[2].color')
        guest.locator('#hud-strip').click()
        guest.locator('#map-target').click()
        guest.locator('[data-signal=attack]').click()
        guest.wait_for_function("signals.includes('attack')")
        assert host.evaluate("world.teamSignals[world.getLocalMech().team]?.kind") == 'attack'
        assert pages[1].evaluate('signals') == []
        guest.keyboard.press('p')
        for page in pages:
            page.wait_for_function("room.match.pausedBy === 2 && world.state === 'paused'")
            assert '秋谷' in page.locator('.pause-pill-text').inner_text()
        assert pages[1].locator('#btn-resume').is_disabled()
        pages[1].keyboard.press('p')
        assert host.evaluate('room.match.paused')
        host.locator('#btn-resume').click()
        guest.wait_for_function("!room.match.paused && world.state === 'playing'")
        guest.keyboard.press('p')
        guest.wait_for_function("world.banner?.text.includes('秒才能再次暂停')")
        assert not host.evaluate('room.match.paused')
        pages[1].keyboard.press('p')
        host.wait_for_function('room.match.pausedBy === 1')
        pages[1].locator('#btn-resume').click()
        for page in pages:
            page.wait_for_function("!room.match.paused && world.state === 'playing'")

    host.evaluate("""id => {
        window.slot = id;
        window.unit = world.getHumanMech(id);
        window.old = room.clients.get(id);
        window.tick = room.match.tick;
    }""", count - 1)
    guest.wait_for_function('room.fastConn?.open')
    relay.lose_next = True
    guest.evaluate('window.previous = room.conn; previous.close()')
    host.wait_for_function('unit.linkPilot && room.match.tick > tick')
    guest.wait_for_function('room.recovery.pending')
    assert all(page.evaluate("room.connected && world.state === 'playing'") for page in pages[:-1])
    guest.keyboard.press('p')
    assert guest.evaluate("world.state === 'paused'")
    guest.wait_for_function("""room.connected && !room.recovery.pending &&
        room.conn !== previous && room.fastConn?.open && world.state === 'playing'""")
    host.evaluate('old.conn.close()')
    assert host.evaluate("""room.clients.get(slot) !== old && room.clients.get(slot)?.connected &&
        world.getHumanMech(slot) === unit && !unit.linkPilot && room.match.tick > tick""")
    assert guest.evaluate('room.localId') == count - 1
    assert guest.evaluate('world.getLocalMech().team') == host.evaluate('unit.team')
    guest.keyboard.press('q')
    host.wait_for_function('unit.skillCooldowns[0] > 0', timeout=6000)
    assert not host.evaluate("dispatchEvent(new Event('beforeunload', {cancelable:true}))")
    assert guest.evaluate("dispatchEvent(new Event('beforeunload', {cancelable:true}))")
    host.evaluate('room.leave()')
    for peer in pages[1:]:
        peer.wait_for_function("!room.match && !room.recovery.pending && document.querySelector('#duel-status').textContent.includes('房主已退出')", timeout=5000)
    assert not errors, errors
    mode = 'cooperative expert and rotation' if coop else 'versus'
    print(f'PASS {count} Firefox seats, local WebRTC, {mode}, live loadout, dropout and return', flush=True)
    for page in pages:
        page.context.close()


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), StaticFiles) as server, sync_playwright() as playwright:
        Thread(target=server.serve_forever, daemon=True).start()
        address = f'http://127.0.0.1:{server.server_port}/games/battle-of-kunlun/'
        browser = playwright.firefox.launch(firefox_user_prefs={
            'media.peerconnection.ice.loopback': True, 'media.peerconnection.ice.default_address_only': False,
        })
        try:
            for seats in (2, 3):
                exercise(browser, address, seats)
            exercise(browser, address, 3, coop=True)
        finally:
            browser.close()
            server.shutdown()
