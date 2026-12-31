// Speech to text on the person's own device: Whisper (MIT) via Transformers.js (Apache 2.0) + ONNX Runtime Web (MIT)
import { pipeline, env } from '/vendor/transformers/transformers.min.js';
env.allowLocalModels = false;
// Model files come through this site (/models/...), which fetches them from Hugging Face
env.remoteHost = self.location.origin + '/models/';
env.backends.onnx.wasm.wasmPaths = '/vendor/transformers/';
const MODELS = { fast: 'Xenova/whisper-tiny', good: 'Xenova/whisper-base' };
let asr = null, loaded = '';
self.onmessage = async ({ data }) => {
  const { audio, quality, language } = data;
  try {
    const model = MODELS[quality] || MODELS.fast;
    if (loaded !== model) {
      asr = null;
      const files = {};
      asr = await pipeline('automatic-speech-recognition', model, {
        dtype: 'q8', device: 'wasm',
        progress_callback: p => {
          if (p.status === 'progress' && p.total) { files[p.file] = [p.loaded, p.total]; let a = 0, b = 0; for (const [x, y] of Object.values(files)) { a += x; b += y } self.postMessage({ type: 'download', loaded: a, total: b }) }
        }
      });
      loaded = model;
    }
    self.postMessage({ type: 'working' });
    const secs = audio.length / 16000;
    const out = await asr(audio, {
      chunk_length_s: 30, stride_length_s: 5, return_timestamps: true, task: 'transcribe',
      language: language || 'english',
      chunk_callback: () => self.postMessage({ type: 'chunk' })
    });
    self.postMessage({ type: 'done', text: out.text, chunks: out.chunks || [], secs });
  } catch (e) {
    self.postMessage({ type: 'error', message: String(e && e.message || e) });
  }
};
