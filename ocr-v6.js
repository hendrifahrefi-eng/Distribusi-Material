/*
 * Catatan Tiket Timbangan — PP-OCRv6 Small (browser)
 * Integrasi memakai SDK resmi PaddleOCR.js. Nama file dan API global
 * dipertahankan agar index.html tidak perlu dirombak.
 * Model: PP-OCRv6_small_det + PP-OCRv6_small_rec.
 */
(() => {
  'use strict';

  const SDK_URL = 'https://esm.sh/@paddleocr/paddleocr-js@0.4.2?bundle&target=es2022&deps=onnxruntime-web@1.22.0,@techstark/opencv-js@4.10.0-release.1';
  const WASM_PATH = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
  let engine = null;
  let initPromise = null;
  let lastMetrics = null;

  const LABELS = [
    ['g', /GROSS|GR[O0Q]S|BRUT(?:O)?/],
    ['t', /TARE|TAR[EF]|TARA/],
    ['n', /NETTO|NETT?O|NETT|NET(?:O)?/]
  ];

  function normalizeText(s) {
    return String(s || '').toUpperCase().replace(/[\s:：]/g, '');
  }

  function parseWeight(s) {
    s = String(s || '')
      .replace(/(?<=[\d.,])[Oo]|[Oo](?=[\d.,])/g, '0')
      .replace(/(?<=\d)[Il|]|[Il|](?=\d)/g, '1');
    const m = s.match(/(?<![\d:\/.,])(\d{1,2}\s*[., ]\s*\d{3}|\d{4,5})(?![\d:\/]|[.,]\d)/);
    if (!m) return null;
    const v = Number(m[1].replace(/\D/g, ''));
    return v >= 1000 && v <= 99999 ? v : null;
  }

  function pointsOf(item) {
    let p = item?.poly || item?.points || item?.box || item?.bbox;
    if (!Array.isArray(p)) return null;
    if (p.length && typeof p[0] === 'object' && !Array.isArray(p[0])) {
      p = p.map(q => [Number(q.x), Number(q.y)]);
    } else if (p.length && !Array.isArray(p[0])) {
      const flat = p.map(Number);
      p = [];
      for (let i = 0; i + 1 < flat.length; i += 2) p.push([flat[i], flat[i + 1]]);
    }
    const pts = p.filter(q => Array.isArray(q) && q.length >= 2).map(q => [Number(q[0]), Number(q[1])]).filter(q => Number.isFinite(q[0]) && Number.isFinite(q[1]));
    return pts.length >= 2 ? pts : null;
  }

  function adaptItems(result, imageWidth, imageHeight) {
    return (result?.items || []).map((it, index) => {
      const pts = pointsOf(it);
      if (!pts) return null;
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const text = String(it.text || '').trim();
      return {
        id: index, x: (x0 + x1) / 2, y: (y0 + y1) / 2,
        w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0), a: 0,
        text, score: Number(it.score ?? 0), v: parseWeight(text), alts: [],
        poly: pts, imageWidth, imageHeight
      };
    }).filter(Boolean);
  }

  function solve(items) {
    const by = {}, chosen = {};
    for (const [key, re] of LABELS) {
      const line = items.find(i => re.test(normalizeText(i.text)));
      if (!line) continue;
      let value = parseWeight(line.text);
      let source = line;
      if (value === null) {
        const nearby = items
          .filter(i => i !== line && i.v !== null && i.x > line.x && i.x - line.x < Math.max(120, line.w * 2.2) && Math.abs(i.y - line.y) < Math.max(line.h * 1.2, 18))
          .sort((a, b) => (a.x - line.x) - (b.x - line.x))[0];
        if (nearby) { value = nearby.v; source = nearby; }
      }
      if (value !== null) { by[key] = value; chosen[key] = source; }
    }

    let { g, t, n } = by;
    let cek = 'periksa';
    if (g != null && t != null && n != null && g - t === n) cek = 'cocok';
    else if (g != null && t != null && g > t && n == null) { n = g - t; cek = 'dihitung'; }
    else if (g != null && n != null && g > n && t == null) { t = g - n; cek = 'dihitung'; }
    else if (t != null && n != null && g == null) { g = t + n; cek = 'dihitung'; }

    // Cadangan untuk tiket yang hanya menampilkan tiga angka tersusun vertikal.
    if (g == null || t == null || n == null) {
      const vals = items.filter(i => i.v !== null).sort((a, b) => a.y - b.y);
      for (let i = 0; i < vals.length; i++) {
        for (let j = i + 1; j < vals.length; j++) {
          const diff = vals[i].v - vals[j].v;
          if (diff < 1000 || diff > 99999) continue;
          const k = vals.findIndex((v, z) => z > j && v.v === diff);
          if (k >= 0) {
            g = vals[i].v; t = vals[j].v; n = diff;
            chosen.g = vals[i]; chosen.t = vals[j]; chosen.n = vals[k]; cek = 'cocok';
            break;
          }
        }
        if (cek === 'cocok') break;
      }
    }

    if (g == null || t == null || n == null) return null;
    const kotak = ['g', 't', 'n'].map(k => chosen[k]).filter(Boolean);
    return { g, t, n, cek, yakin: cek === 'cocok' && ['g', 't', 'n'].every(k => chosen[k]), kotak };
  }

  async function getEngine() {
    if (engine) return engine;
    if (!initPromise) {
      initPromise = (async () => {
        const { PaddleOCR } = await import(SDK_URL);
        const instance = await PaddleOCR.create({
          lang: 'en',
          ocrVersion: 'PP-OCRv6',
          textDetectionBatchSize: 1,
          textRecognitionBatchSize: 4,
          ortOptions: {
            backend: 'wasm',
            wasmPaths: WASM_PATH,
            numThreads: 1
          }
        });
        engine = instance;
        window.__OCR_V6_READY__ = true;
        window.__OCR_V6_MODEL__ = 'PP-OCRv6 Small';
        return instance;
      })().catch(err => {
        initPromise = null;
        window.__OCR_V6_READY__ = false;
        throw new Error('Gagal menginisialisasi PP-OCRv6 Small: ' + (err?.message || err));
      });
    }
    return initPromise;
  }

  async function recognize(image) {
    const ocr = await getEngine();
    const live = !!window.V6_LIVE;
    const [result] = await ocr.predict(image, live
      ? { textDetLimitSideLen: 960, textDetLimitType: 'max' }
      : { textDetLimitSideLen: 1280, textDetLimitType: 'max' });
    lastMetrics = result?.metrics || null;
    const items = adaptItems(result, result?.image?.width || image.width || 0, result?.image?.height || image.height || 0);
    const solved = solve(items);
    if (solved) {
      solved.tahap = 'PP-OCRv6 Small' + (lastMetrics?.totalMs ? ' • ' + Math.round(lastMetrics.totalMs) + ' ms' : '');
      return solved;
    }
    window.v6Calon = items.filter(i => LABELS.some(([, re]) => re.test(normalizeText(i.text))));
    return null;
  }

  async function loadUrl(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Tidak dapat membaca foto (' + response.status + ')');
    return response.blob();
  }

  window.bacaBerat = async function (daftar) {
    const mulai = performance.now();
    let cadangan = null, galat = null;
    for (const source of (Array.isArray(daftar) ? daftar : [daftar])) {
      try {
        const blob = typeof source === 'string' ? await loadUrl(source) : source;
        const hasil = await recognize(blob);
        if (hasil) {
          hasil.yakin = hasil.cek === 'cocok' && hasil.yakin;
          if (hasil.yakin) return hasil;
          if (!cadangan || hasil.cek === 'cocok') cadangan = hasil;
        }
      } catch (e) { galat = e; }
      if (performance.now() - mulai > 15000) break;
    }
    if (!cadangan && galat) throw galat;
    return cadangan;
  };

  // Kompatibilitas dengan mode Scan Kamera yang sudah ada di index.html.
  window.v6Lacak = async function (image) {
    window.v6Calon = null;
    return recognize(image);
  };
  window.v6Baca = async function (image, _previousBoxes) {
    return recognize(image);
  };
  window.__solve = solve;
  window.__parse = parseWeight;
  window.__OCR_V6_INFO__ = {
    name: 'PP-OCRv6 Small', sdk: '@paddleocr/paddleocr-js 0.4.2',
    detector: 'PP-OCRv6_small_det', recognizer: 'PP-OCRv6_small_rec'
  };
})();
