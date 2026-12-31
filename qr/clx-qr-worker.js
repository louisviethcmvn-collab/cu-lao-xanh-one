/* CLX ONE QR decoder worker: zxing-cpp WebAssembly + multi-pass preprocessing. */
'use strict';
var ready = null;
function loadZxing() {
  if (ready) return ready;
  ready = new Promise(function (resolve, reject) {
    try {
      importScripts('zxing-reader.js');
      var z = self.ZXingWASM;
      if (!z) return reject(new Error('zxing missing'));
      z.prepareZXingModule({
        overrides: {
          locateFile: function (path, prefix) {
            if (path.endsWith('.wasm')) return new URL('zxing_reader.wasm', self.location.href).href;
            return prefix + path;
          }
        },
        fireImmediately: true
      }).then(function () { resolve(z); }, reject);
    } catch (e) { reject(e); }
  });
  return ready;
}

var OPTS = { formats: ['QRCode'], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 1 };

function readZxing(z, img, extra) {
  var opts = Object.assign({}, OPTS, extra || {});
  return z.readBarcodes(img, opts).then(function (res) {
    for (var i = 0; i < res.length; i++) {
      if (res[i].isValid !== false && res[i].text) return res[i].text;
    }
    return null;
  }).catch(function () { return null; });
}

function readNative(img) {
  if (typeof BarcodeDetector === 'undefined') return Promise.resolve(null);
  try {
    var det = new BarcodeDetector({ formats: ['qr_code'] });
    return det.detect(img).then(function (codes) {
      return codes && codes.length ? codes[0].rawValue : null;
    }).catch(function () { return null; });
  } catch (e) { return Promise.resolve(null); }
}

// Grayscale, optional contrast stretch, optional unsharp mask.
function gray(src, contrast, sharp) {
  var w = src.width, h = src.height, d = src.data;
  var g = new Float32Array(w * h);
  var hist = contrast ? new Uint32Array(256) : null;
  for (var i = 0, p = 0; i < g.length; i++, p += 4) {
    var v = (d[p] * 299 + d[p + 1] * 587 + d[p + 2] * 114) / 1000;
    g[i] = v;
    if (hist) hist[v | 0]++;
  }
  if (hist) {
    var total = w * h, lo = 0, hi = 255, acc = 0;
    for (var k = 0; k < 256; k++) { acc += hist[k]; if (acc >= total * 0.02) { lo = k; break; } }
    acc = 0;
    for (var k2 = 255; k2 >= 0; k2--) { acc += hist[k2]; if (acc >= total * 0.02) { hi = k2; break; } }
    var range = Math.max(1, hi - lo);
    for (var j = 0; j < g.length; j++) g[j] = Math.max(0, Math.min(255, (g[j] - lo) * 255 / range));
  }
  if (sharp) {
    // 3x3 box blur, then unsharp: out = g + amount * (g - blur)
    var out = new Float32Array(w * h);
    var amount = sharp;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var sum = 0, n = 0;
        for (var dy = -1; dy <= 1; dy++) {
          var yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (var dx = -1; dx <= 1; dx++) {
            var xx = x + dx; if (xx < 0 || xx >= w) continue;
            sum += g[yy * w + xx]; n++;
          }
        }
        var idx = y * w + x;
        out[idx] = Math.max(0, Math.min(255, g[idx] + amount * (g[idx] - sum / n)));
      }
    }
    g = out;
  }
  var rgba = new Uint8ClampedArray(w * h * 4);
  for (var q = 0, o = 0; q < g.length; q++, o += 4) {
    var c = g[q];
    rgba[o] = c; rgba[o + 1] = c; rgba[o + 2] = c; rgba[o + 3] = 255;
  }
  return { data: rgba, width: w, height: h };
}

function scale(src, factor) {
  if (factor === 1) return src;
  var w = Math.round(src.width * factor), h = Math.round(src.height * factor);
  var c = new OffscreenCanvas(w, h);
  var ctx = c.getContext('2d');
  var s = new OffscreenCanvas(src.width, src.height);
  s.getContext('2d').putImageData(new ImageData(src.data, src.width, src.height), 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(s, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

function invert(src) {
  var d = new Uint8ClampedArray(src.data);
  for (var i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; }
  return { data: d, width: src.width, height: src.height };
}

function crop(src, r) {
  var x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
  var x1 = Math.min(src.width, Math.ceil(r.x + r.w)), y1 = Math.min(src.height, Math.ceil(r.y + r.h));
  var w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  var out = new Uint8ClampedArray(w * h * 4);
  for (var y = 0; y < h; y++) {
    var so = ((y + y0) * src.width + x0) * 4;
    out.set(src.data.subarray(so, so + w * 4), y * w * 4);
  }
  return { data: out, width: w, height: h };
}

function fit(src, maxEdge) {
  var longest = Math.max(src.width, src.height);
  if (longest <= maxEdge) return src;
  return scale(src, maxEdge / longest);
}

// Pass lists. Live passes rotate so each attempt stays short (~8-15 attempts/s).
var liveTick = 0;
var liveAvgMs = 0;
async function decode(z, src, mode, roi) {
  var passes = [];
  var region = roi ? crop(src, roi) : src;
  if (mode === 'photo') {
    var full = fit(src, 2600);
    passes.push(function () { return full; });
    passes.push(function () { return gray(full, true, 1.2); });
    // Sliding windows at native resolution, upscaled, so a small QR anywhere
    // in a large photo gets enough pixels per module.
    var wins = [Math.round(Math.min(src.width, src.height) * 0.5), Math.round(Math.min(src.width, src.height) * 0.35), Math.round(Math.min(src.width, src.height) * 0.7)];
    wins.forEach(function (win) {
      var step = Math.max(40, Math.round(win * 0.55));
      for (var y = 0; y < src.height - win * 0.45; y += step) {
        for (var x = 0; x < src.width - win * 0.45; x += step) {
          (function (x, y, win) {
            passes.push(function () {
              var c = crop(src, { x: x, y: y, w: Math.min(win, src.width - x), h: Math.min(win, src.height - y) });
              var k = Math.max(1, Math.min(4, Math.round(1200 / Math.max(c.width, c.height))));
              return k > 1 ? scale(c, k) : c;
            });
          })(x, y, win);
        }
      }
    });
    passes.push(function () { return invert(gray(full, true, 0)); });
  } else {
    var tick = liveTick++;
    var small = Math.max(region.width, region.height) < 700;
    // On a slow device, skip the extra passes so attempts stay frequent.
    var slow = false;
    passes.push(function () { return region; });
    if (small) passes.push(function () { return scale(region, 2); });
    var variant = tick % 3;
    if (slow) {
      if (variant === 1) passes.push(function () { return gray(scale(region, small ? 2 : 1), true, 2.5); });
    } else if (variant === 0) {
      passes.push(function () { return gray(scale(region, small ? 3 : 1.5), true, 1.5); });
    } else if (variant === 1) {
      passes.push(function () { return gray(scale(region, small ? 2 : 1), true, 2.5); });
      passes.push(function () { return fit(src, 1280); });
    } else {
      passes.push(function () { return invert(gray(region, true, 0)); });
      passes.push(function () { return scale(region, small ? 4 : 2); });
    }
  }
  var t0 = Date.now();
  for (var i = 0; i < passes.length; i++) {
    var img = passes[i]();
    var text = await readZxing(z, img, i > 0 && mode === 'photo' ? { binarizer: i % 2 ? 'GlobalHistogram' : 'LocalAverage' } : null);
    if (text) return { text: text, pass: i, ms: Date.now() - t0 };
    if (i === 0) {
      var native = await readNative(img);
      if (native) return { text: native, pass: 'native', ms: Date.now() - t0 };
    }
  }
  var ms = Date.now() - t0;
  if (mode !== 'photo') liveAvgMs = liveAvgMs ? liveAvgMs * 0.6 + ms * 0.4 : ms;
  return { text: null, ms: ms };
}

self.onmessage = async function (e) {
  var msg = e.data;
  if (msg.type === 'init') {
    try { await loadZxing(); self.postMessage({ id: msg.id, ok: true }); }
    catch (err) { self.postMessage({ id: msg.id, ok: false, error: String(err) }); }
    return;
  }
  if (msg.type === 'decode') {
    try {
      var z = await loadZxing();
      var src = { data: new Uint8ClampedArray(msg.buffer), width: msg.width, height: msg.height };
      var result = await decode(z, src, msg.mode || 'live', msg.roi || null);
      self.postMessage({ id: msg.id, text: result.text, pass: result.pass, ms: result.ms });
    } catch (err) {
      self.postMessage({ id: msg.id, text: null, error: String(err) });
    }
  }
};
