import { EventEmitter } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PeerTransport, peerIdFor } from '../js/net/transport.js';

function channel() {
  const peerConnection = new EventTarget();
  return Object.assign(new EventEmitter(), {
    peerConnection,
    change(state) {
      peerConnection.iceConnectionState = state;
      peerConnection.dispatchEvent(new Event('iceconnectionstatechange'));
    },
    close() { this.emit('close'); },
  });
}

test('initial signalling, missing room and direct ICE failure offer different next steps', t => {
  const failures = [];
  const transport = new PeerTransport({
    PeerCtor: class extends EventEmitter {},
    onFail: message => failures.push(message),
  });
  t.after(() => transport.cleanup());
  assert.equal(peerIdFor('A42'), 'battle-of-kunlun-a42');
  for (const type of ['socket-error', 'peer-unavailable']) {
    transport.openPeer('guest', 'A42', transport.generation, 'guest');
    transport.peer.emit('error', { type });
    transport.cleanup();
  }
  assert.match(failures[0], /房间服务/);
  assert.match(failures[1], /找不到房间 A42/);
  const current = channel();
  transport.bindConnection(current);
  current.change('disconnected');
  current.change('checking');
  assert.equal(failures.length, 2);
  current.change('failed');
  assert.match(failures[2], /直连.*手机热点/);
  current.close();
  assert.equal(failures.length, 3);
});

test('an abandoned channel or failed secondary path cannot close the reliable connection', t => {
  const transport = new PeerTransport({ onFail: assert.fail });
  t.after(() => transport.cleanup());
  const previous = channel();
  transport.bindConnection(previous);
  const reliable = channel();
  transport.bindConnection(reliable);
  previous.change('failed');
  const fast = channel();
  transport.bindFastConnection(fast);
  fast.change('failed');
  assert.equal(transport.fastConn, null);
  assert.equal(transport.conn, reliable);
});

test('failed incoming ICE frees the pending slot immediately and keeps the invitation', t => {
  const notices = [];
  const transport = new PeerTransport({
    isHost: () => true, onFail: assert.fail, onClientDropped: assert.fail,
    onStatus: message => notices.push(message),
  });
  t.after(() => transport.cleanup());
  const conn = channel();
  transport.acceptClientConnection(conn);
  conn.change('failed');
  assert.equal(transport.pending.size, 0);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /房号不变/);
});
