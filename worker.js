// Runs the Kokoro voice model inside the visitor's browser. Text is never sent anywhere.
import { KokoroTTS } from 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';

let ready;
function load() {
  const sizes = {};
  return KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype: 'q8', device: 'wasm',
    progress_callback: p => {
      if (p.status !== 'progress' || !p.total) return;
      sizes[p.file] = [p.loaded, p.total];
      const all = Object.values(sizes);
      postMessage({ loading: all.reduce((n, s) => n + s[0], 0), total: Math.max(92e6, all.reduce((n, s) => n + s[1], 0)) });
    },
  }).then(tts => {
    // The built-in pronouncer gives "welcome" a heavy second vowel ("wel-come").
    const tokenizer = tts.tokenizer;
    tts.tokenizer = (sounds, options) => tokenizer(sounds.replaceAll('wˈɛlkʌm', 'wˈɛlkəm'), options);
    return tts;
  });
}
onmessage = async ({ data: { id, text, voice, speed } }) => {
  try {
    ready ??= load();
    const tts = await ready;
    postMessage({ started: true });
    const { audio } = await tts.generate(text, { voice, speed });
    postMessage({ id, audio }, [audio.buffer]);
  } catch (error) {
    console.error(error);
    ready = undefined;
    postMessage({ id, error: 'The voice could not be loaded or used. Check your connection and try again.' });
  }
};
