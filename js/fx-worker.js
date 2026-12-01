// عامل الترجمة العصبية (المحرك الثاني): fxtranslate — تنفيذ Rust/WASM لنفس نماذج Firefox Translations
// © منصة أبو إياد الرقمية — المحرك برخصة MPL-2.0
importScripts('../lib/fxtranslate/fxtranslate_wasm.js');
let ready = null;
const engines = {};
self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    ready ||= self.FX.init(new URL('../lib/fxtranslate/fxtranslate_wasm_bg.wasm', self.location).href);
    await ready;
    if (type === 'load') {
      if (!engines[data.dir]) {
        const v = new Uint8Array(data.vocab);
        engines[data.dir] = new self.FX.Translator(new Uint8Array(data.model), v, v, null);
      }
      self.postMessage({ id, out: self.FX.Translator ? 'ok' : '' });
    } else if (type === 'translate') {
      const e = engines[data.dir];
      if (!e) throw new Error('not loaded');
      const out = data.text.split('\n').map(line => line.trim() ? e.translate_long(line) : '').join('\n');
      self.postMessage({ id, out });
    } else if (type === 'ping') {
      self.postMessage({ id, out: JSON.parse(self.FX.segmentSentences(data.text)) });
    }
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
