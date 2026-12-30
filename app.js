const RATE = 24000;
const NAMES = {
  af: 'Heart Alloy Aoede Bella Jessica Kore Nicole Nova River Sarah Sky', am: 'Adam Echo Eric Fenrir Liam Michael Onyx Puck Santa',
  bf: 'Alice Emma Isabella Lily', bm: 'Daniel Fable George Lewis',
};
const VOICES = Object.entries(NAMES).flatMap(([group, names]) => names.split(' ').map(name =>
  ({ id: group + '_' + name.toLowerCase(), name, accent: group[0], gender: group[1] === 'f' ? 'Female' : 'Male' })));
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
let saved = {};
try { saved = JSON.parse(localStorage.getItem('voice-studio-web')) || {}; } catch {}
let voice = VOICES.some(v => v.id === saved.voice) ? saved.voice : 'af_heart';
let busy = false, cancelled = false, clips = [], count = 0;

function save() {
  try { localStorage.setItem('voice-studio-web', JSON.stringify({ voice, text: $('text').value, speed: $('speed').value, pitch: $('pitch').value, pause: $('pause').value })); } catch {}
}
function status(message, bad = false) {
  $('status').textContent = message;
  $('status').classList.toggle('bad', bad);
}
function showSliders() {
  $('speedOut').textContent = Number($('speed').value).toFixed(2) + '×';
  const pitch = Number($('pitch').value);
  $('pitchOut').textContent = pitch ? Math.abs(pitch) + (pitch > 0 ? ' higher' : ' deeper') : 'Normal';
  $('pitch').setAttribute('aria-valuetext', $('pitchOut').textContent);
  $('pauseOut').textContent = Number($('pause').value).toFixed(1) + ' s';
}

// The voice model works in the background so the page stays responsive.
const waiting = new Map();
let doing = '';
const worker = new Worker('worker.js', { type: 'module' });
worker.onmessage = ({ data }) => {
  if (data.loading) {
    $('progress').value = data.loading / data.total;
    status(`Downloading the voices, once… ${Math.min(100, Math.round(data.loading / data.total * 100))}%`);
  } else if (data.started) {
    status(doing);
  } else {
    const { resolve, reject } = waiting.get(data.id);
    waiting.delete(data.id);
    data.error ? reject(new Error(data.error)) : resolve(data.audio);
  }
};
worker.onerror = () => {
  waiting.forEach(({ reject }) => reject(new Error('The voice engine could not start. Check your connection, then reload the page.')));
  waiting.clear();
};
async function speak(text, id, speed, pitch) {
  // Resampling raises the pitch and shortens the clip, so the voice first reads slower to match.
  const ratio = 2 ** (pitch / 12);
  const audio = await new Promise((resolve, reject) => {
    waiting.set(++count, { resolve, reject });
    worker.postMessage({ id: count, text, voice: id, speed: Math.min(2, Math.max(0.5, speed / ratio)) });
  });
  if (!pitch) return audio;
  const context = new OfflineAudioContext(1, Math.ceil(audio.length / ratio), RATE);
  const buffer = context.createBuffer(1, audio.length, RATE);
  buffer.copyToChannel(audio, 0);
  const source = new AudioBufferSourceNode(context, { buffer, playbackRate: ratio });
  source.connect(context.destination);
  source.start();
  return (await context.startRendering()).getChannelData(0);
}
function split(text, limit = 280) {
  const pieces = [];
  for (const line of text.split(/\n+/)) {
    if (!/[\p{L}\p{N}]/u.test(line)) continue;
    const group = [];
    let current = '';
    for (const word of line.trim().split(/(?<=[.!?…])\s+/).flatMap(s => s.length > limit ? s.match(new RegExp(`.{1,${limit}}(?:\\s|$)|.{1,${limit}}`, 'g')) : [s])) {
      if (current && current.length + word.length >= limit) { group.push(current); current = word; }
      else current = (current + ' ' + word).trim();
    }
    group.push(current);
    group.forEach((piece, i) => pieces.push([piece, i === group.length - 1]));
  }
  return pieces;
}
function wav(parts) {
  const length = parts.reduce((n, p) => n + p.length, 0);
  let peak = 0;
  for (const p of parts) for (const x of p) peak = Math.max(peak, Math.abs(x));
  const view = new DataView(new ArrayBuffer(44 + length * 2));
  const word = (at, text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); view.setUint32(4, 36 + length * 2, true); word(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  word(36, 'data'); view.setUint32(40, length * 2, true);
  let at = 44;
  for (const p of parts) for (const x of p) { view.setInt16(at, x * (peak ? 0.89 / peak : 0) * 32767, true); at += 2; }
  return { url: URL.createObjectURL(new Blob([view], { type: 'audio/wav' })), seconds: length / RATE };
}

const player = new Audio();
let playing = null;
function stopPreview() {
  player.pause();
  if (playing) playing.textContent = 'Preview';
  playing = null;
}
player.onended = stopPreview;
const previews = {};
function setBusy(value) {
  busy = value;
  $('generate').disabled = value;
  $('progress').hidden = !value;
  $('progress').value = 0;
  document.querySelectorAll('.voice button').forEach(b => { b.disabled = value; });
}
async function preview(v, button) {
  const same = playing === button;
  stopPreview();
  if (same || busy) return;
  document.querySelectorAll('#clips audio').forEach(a => a.pause());
  const key = v.id + $('pitch').value;
  try {
    if (!previews[key]) {
      setBusy(true);
      button.textContent = 'Loading';
      status(doing = `Preparing ${v.name}…`);
      previews[key] = wav([await speak('Hi there. This is how I sound when I read your script.', v.id, 1, Number($('pitch').value))]).url;
      status('');
    }
    player.src = previews[key];
    playing = button;
    button.textContent = 'Stop';
    await player.play();
  } catch (error) {
    stopPreview();
    button.textContent = 'Preview';
    status(error.name === 'NotAllowedError' ? 'The preview is ready. Press Preview again to hear it.' : error.message, error.name !== 'NotAllowedError');
  }
  if (busy) setBusy(false);
}
function showVoices() {
  stopPreview();
  $('voices').replaceChildren(...VOICES.filter(v => v.accent === $('language').value).map(v => {
    const radio = el('input', { type: 'radio', name: 'voice', checked: v.id === voice });
    const button = el('button', { type: 'button', textContent: 'Preview', disabled: busy });
    button.setAttribute('aria-label', 'Preview ' + v.name);
    button.onclick = () => preview(v, button);
    const row = el('div', { className: 'voice' + (v.id === voice ? ' on' : '') },
      el('label', {}, radio, v.name, el('small', { textContent: v.gender })), button);
    radio.onchange = () => {
      voice = v.id;
      document.querySelectorAll('.voice').forEach(r => r.classList.toggle('on', r === row));
      save();
    };
    return row;
  }));
}
function showClips() {
  if (!clips.length) {
    $('clips').replaceChildren(el('li', { className: 'empty', textContent: 'Clips you make appear here. Download the ones you want to keep: they disappear when you close or reload the page.' }));
    return;
  }
  $('clips').replaceChildren(...clips.map(clip => clip.row));
}
function addClip(sound, text, name, pitch) {
  const audio = el('audio', { controls: true, src: sound.url });
  audio.onplay = () => {
    stopPreview();
    document.querySelectorAll('#clips audio').forEach(a => a !== audio && a.pause());
  };
  const remove = el('button', { className: 'plain', textContent: 'Remove' });
  const slug = text.replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/).slice(0, 5).join('-').slice(0, 40);
  const clip = {};
  clip.row = el('li', {},
    el('div', {}, el('p', { textContent: text.slice(0, 300), title: text.slice(0, 300) }),
      el('div', { className: 'info', textContent: `${name}${pitch ? ', pitch ' + (pitch > 0 ? '+' : '−') + Math.abs(pitch) : ''}, ${sound.seconds.toFixed(1)} sec` })),
    el('div', { className: 'actions' }, el('a', { className: 'plain', textContent: 'Download', href: sound.url, download: `${name}-${slug}.wav` }), remove),
    audio);
  remove.onclick = () => { audio.pause(); URL.revokeObjectURL(sound.url); clips = clips.filter(c => c !== clip); showClips(); };
  clips.unshift(clip);
  showClips();
  audio.play().catch(() => {});
}
async function generate() {
  if (busy) return;
  const text = $('text').value, pieces = split(text);
  if (!pieces.length) return status('Type something for the voice to say first.', true);
  stopPreview();
  const speaker = VOICES.find(v => v.id === voice), speed = Number($('speed').value), pitch = Number($('pitch').value), pause = Number($('pause').value);
  setBusy(true);
  cancelled = false;
  $('stop').hidden = $('stop').disabled = false;
  const parts = [];
  try {
    for (const [i, [piece, endsLine]] of pieces.entries()) {
      doing = pieces.length > 1 ? `Making your clip… part ${i + 1} of ${pieces.length}` : 'Making your clip…';
      status(doing);
      parts.push(await speak(piece, speaker.id, speed, pitch));
      if (cancelled) break;
      $('progress').value = (i + 1) / pieces.length;
      if (i < pieces.length - 1) parts.push(new Float32Array(Math.round(RATE * (endsLine ? pause : 0.25))));
    }
    if (!cancelled) addClip(wav(parts), text, speaker.name, pitch);
    status(cancelled ? 'Stopped.' : 'Done. Download it to keep it.');
  } catch (error) {
    status(error.message, true);
  }
  $('stop').hidden = true;
  setBusy(false);
}

$('generate').onclick = generate;
$('stop').onclick = () => { cancelled = true; $('stop').disabled = true; status(doing = 'Stopping…'); };
$('language').onchange = () => { voice = VOICES.find(v => v.accent === $('language').value).id; save(); showVoices(); };
$('text').oninput = save;
$('text').onkeydown = event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); generate(); } };
for (const id of ['speed', 'pitch', 'pause']) $(id).oninput = () => { if (id === 'pitch') stopPreview(); showSliders(); save(); };
$('pitch').ondblclick = () => { $('pitch').value = 0; stopPreview(); showSliders(); save(); };
$('text').value = saved.text ?? 'Good morning! Welcome back to the show.';
for (const id of ['speed', 'pitch', 'pause']) if (saved[id]) $(id).value = saved[id];
$('language').value = voice[0];
showSliders();
showVoices();
showClips();
