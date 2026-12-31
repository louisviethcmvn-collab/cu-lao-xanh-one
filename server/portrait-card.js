'use strict';
// Composite an uploaded portrait into the approved household card front using Node only.
// Only pixels inside the portrait frame interior (mask) are replaced.
const sharp = require('sharp');
sharp.cache(false);
sharp.concurrency(1);

async function renderPortrait(cardPath, maskPath, photoBytes) {
  const card = await sharp(cardPath).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const mask = await sharp(maskPath).removeAlpha().extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  const width = card.info.width;
  const height = card.info.height;
  if (mask.info.width !== width || mask.info.height !== height) throw new Error('mask-size');

  let x0 = width, x1 = -1, y0 = height, y1 = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (mask.data[y * width + x] > 127) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) throw new Error('mask-empty');
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;

  let oriented;
  try {
    oriented = await sharp(photoBytes, { limitInputPixels: 50000000, failOn: 'error' })
      .rotate()
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch (_) {
    throw new Error('bad-image');
  }
  const pw = oriented.info.width;
  const ph = oriented.info.height;
  if (pw < 16 || ph < 16) throw new Error('bad-image');

  const scale = Math.max(bw / pw, bh / ph);
  const nw = Math.max(bw, Math.round(pw * scale));
  const nh = Math.max(bh, Math.round(ph * scale));
  const left = Math.floor((nw - bw) / 2);
  const top = Math.floor((nh - bh) * 0.25);
  let patch;
  try {
    // Resize directly into the crop so extreme aspect ratios cannot produce huge images.
    const cropW = Math.min(pw, bw / scale);
    const cropH = Math.min(ph, bh / scale);
    const cropX = Math.max(0, Math.min(pw - Math.max(1, Math.round(cropW)), Math.round(left / scale)));
    const cropY = Math.max(0, Math.min(ph - Math.max(1, Math.round(cropH)), Math.round(top / scale)));
    patch = await sharp(oriented.data, { raw: { width: pw, height: ph, channels: oriented.info.channels } })
      .extract({
        left: cropX,
        top: cropY,
        width: Math.max(1, Math.min(pw - cropX, Math.round(cropW))),
        height: Math.max(1, Math.min(ph - cropY, Math.round(cropH))),
      })
      .resize(bw, bh, { fit: 'fill', kernel: 'lanczos3' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch (_) {
    throw new Error('bad-image');
  }

  const base = Buffer.from(card.data);
  const bc = card.info.channels;
  const pc = patch.info.channels;
  for (let y = 0; y < bh; y += 1) {
    for (let x = 0; x < bw; x += 1) {
      const index = (y0 + y) * width + x0 + x;
      if (mask.data[index] > 127) {
        const src = (y * bw + x) * pc;
        base[index * bc] = patch.data[src];
        base[index * bc + 1] = patch.data[src + 1];
        base[index * bc + 2] = patch.data[src + 2];
      }
    }
  }
  // Lossless: every pixel outside the portrait mask stays identical to the approved card.
  return sharp(base, { raw: { width, height, channels: bc } })
    .webp({ lossless: true, quality: 100, effort: 4, exact: true })
    .toBuffer();
}

module.exports = { renderPortrait };
