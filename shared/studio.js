import { stageCounts, validCampaign } from './campaign-record.js';

export const byId = id => document.getElementById(id);

export function element(tag, text, className = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function dayKey(date = new Date()) {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

export function randomStream(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function localRecord(key, initial, validate) {
  let writable = true;
  let data = initial;
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (!validate(parsed)) throw new Error();
      data = parsed;
    }
  } catch {
    writable = false;
    byId('notice').textContent = '无法读取本地记录，暂用临时模式，原记录保留。';
  }
  return {
    data,
    save() {
      if (!writable) return;
      try { localStorage.setItem(key, JSON.stringify(data)); }
      catch { byId('notice').textContent = '存储空间或权限不足，本次进度未保存。'; }
    }
  };
}

export function setup() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      byId('notice').textContent = '离线缓存不可用，请保持联网。';
    });
  }
  byId('help').onclick = () => byId('guide').showModal();
  const sound = byId('sound');
  let audio;
  function play(frequency = 440, seconds = 0.16) {
    if (!sound || sound.ariaPressed !== 'true' || !window.AudioContext) return;
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = frequency;
    gain.gain.value = 0.09;
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + seconds);
    tone.connect(gain).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + seconds);
  }
  if (sound) sound.onclick = () => {
    sound.ariaPressed = String(sound.ariaPressed !== 'true');
    sound.textContent = sound.ariaPressed === 'true' ? '声开' : '声关';
    play();
  };
  return play;
}

// A stage can be replayed freely. Only its best rating counts toward the map.
export function campaign(key) {
  const count = stageCounts.get(key);
  const record = localRecord(key, { bestScore: 0, stars: {} }, value => validCampaign(key, value));
  const stars = record.data.stars ??= {};
  const menu = byId('level');
  function refresh() {
    for (let i = 1; i <= count; i++) {
      const label = '第 ' + i + ' 关 ' + '★'.repeat(stars[i] || 0);
      if (!menu.options[i - 1]) menu.add(new Option(label, i));
      else menu.options[i - 1].text = label;
    }
  }
  refresh();
  menu.value = String(Math.min(count, Array.from({ length: count }, (_, i) => i + 1)
    .find(i => !stars[i]) ?? count));
  return {
    get best() { return record.data.bestScore; },
    get level() { return Number(menu.value); },
    get cleared() { return Object.keys(stars).length; },
    finish(score, rating = 0) {
      if (rating) stars[menu.value] = Math.max(rating, stars[menu.value] || 0);
      record.data.bestScore = Math.max(record.data.bestScore, score);
      record.save();
      refresh();
    },
    advance() { menu.value = String(Number(menu.value) % count + 1); }
  };
}

export function downloadText(name, text) {
  const link = element('a', name);
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
