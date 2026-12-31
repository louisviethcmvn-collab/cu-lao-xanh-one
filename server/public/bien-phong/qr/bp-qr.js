/* CLX ONE biên phòng QR bridge: sends frames to the decoder worker. */
(function () {
  'use strict';
  var worker = null, failed = false, seq = 0;
  var pending = {};
  function base() {
    var b = document.querySelector('base');
    return new URL(b ? b.getAttribute('href') : './', location.href).href;
  }
  function getWorker() {
    if (worker || failed) return worker;
    try {
      worker = new Worker('/bien-phong/qr/clx-qr-worker.js');
      worker.onmessage = function (e) {
        var p = pending[e.data.id];
        if (p) { delete pending[e.data.id]; p(e.data); }
      };
      worker.onerror = function () { failed = true; worker = null; };
    } catch (e) { failed = true; worker = null; }
    return worker;
  }
  function call(msg, transfer) {
    var w = getWorker();
    if (!w) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var id = ++seq;
      pending[id] = resolve;
      msg.id = id;
      try { w.postMessage(msg, transfer || []); } catch (e) { delete pending[id]; resolve(null); }
      setTimeout(function () { if (pending[id]) { delete pending[id]; resolve(null); } }, 8000);
    });
  }
  var canvas = null;
  function grab(source, sx, sy, sw, sh) {
    if (!canvas) canvas = document.createElement('canvas');
    var maxEdge = 2600;
    var k = Math.min(1, maxEdge / Math.max(sw, sh));
    var w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
    var img = ctx.getImageData(0, 0, w, h);
    return { img: img, k: k };
  }
  window.clxQr = {
    available: function () { return !!getWorker(); },
    warmUp: function () { call({ type: 'init' }); },
    // Decodes the video frame. roi is [x, y, w, h] in video pixels or null.
    scanVideo: function (video, roi) {
      try {
        var vw = video.videoWidth, vh = video.videoHeight;
        if (!vw || !vh) return Promise.resolve(null);
        var g = grab(video, 0, 0, vw, vh);
        var r = roi ? { x: roi[0] * g.k, y: roi[1] * g.k, w: roi[2] * g.k, h: roi[3] * g.k } : null;
        var buf = g.img.data.buffer;
        return call({ type: 'decode', buffer: buf, width: g.img.width, height: g.img.height, mode: 'live', roi: r }, [buf])
          .then(function (res) { return res && res.text ? res.text : null; });
      } catch (e) { return Promise.resolve(null); }
    },
    // Decodes an encoded image (full resolution) given as bytes.
    decodeImage: function (bytes) {
      try {
        var blob = new Blob([bytes]);
        return createImageBitmap(blob).then(function (bmp) {
          var g = grab(bmp, 0, 0, bmp.width, bmp.height);
          bmp.close && bmp.close();
          var buf = g.img.data.buffer;
          return call({ type: 'decode', buffer: buf, width: g.img.width, height: g.img.height, mode: 'photo', roi: null }, [buf]);
        }).then(function (res) { return res && res.text ? res.text : null; }).catch(function () { return null; });
      } catch (e) { return Promise.resolve(null); }
    }
  };
})();
