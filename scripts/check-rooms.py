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


def exercise(browser, url, count):
    relay = LocalSignalling()
    errors = []
    pages = [join(browser, url, relay, i, errors) for i in range(count)]
    host, guest = pages[0], pages[-1]
    for i, page in enumerate(pages):
        page.wait_for_function('n => room.connected && room.players.length === n', arg=count)
        page.locator('#duel-seal button').nth((i + 1) % 3).click()
    for page in pages:
        page.wait_for_function('room.players.every(p => p.coreMod === (p.id + 1) % 3)')
        page.locator('#duel-ready').click()
    for i, page in enumerate(pages):
        page.wait_for_function("room.match?.phase === 'playing' && world.state === 'playing'")
        assert page.evaluate('world.getLocalMech().coreMod') == (i + 1) % 3
    if count == 3:
        assert host.evaluate('room.players[0].color !== room.players[2].color')
        guest.locator('#hud-strip').click()
        guest.locator('#map-target').click()
        guest.locator('[data-signal=attack]').click()
        guest.wait_for_function("signals.includes('attack')")
        assert host.evaluate("world.teamSignals[world.getLocalMech().team]?.kind") == 'attack'
        assert pages[1].evaluate('signals') == []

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
    assert not errors, errors
    print(f'PASS {count} Firefox seats, local WebRTC, live loadout, dropout and return', flush=True)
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
        finally:
            browser.close()
            server.shutdown()
