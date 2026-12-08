const fs = require('fs');
const path = require('path');
const { prepareZXingModule, readBarcodes } = require('zxing-wasm/reader');

// ZXing (compiled to WebAssembly) finds several codes in one image, including
// small ones and ones next to busy content, in a few tens of milliseconds.
// The .wasm file ships inside the app, so scanning works offline.
let ready = null;
function init() {
  if (!ready) {
    const wasm = path.join(__dirname, 'node_modules', 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm');
    ready = prepareZXingModule({ overrides: { wasmBinary: fs.readFileSync(wasm) }, fireImmediately: true });
  }
  return ready;
}

// 2D codes plus product barcodes that carry a check digit (so random stripes
// on screen are not mistaken for a barcode).
const FORMATS = ['QRCode', 'MicroQRCode', 'DataMatrix', 'Aztec', 'EAN-13', 'EAN-8', 'UPC-A', 'UPC-E', 'Code128'];
const MATRIX = new Set(['QRCode', 'MicroQRCode', 'rMQRCode', 'DataMatrix', 'Aztec']);

// Find every code in a BGRA bitmap (what Electron screenshots give on Windows).
// Returns [{ data, format, barcode, box: { x0, y0, x1, y1 } }] with the box in bitmap pixels.
async function decodeAll(bgra, width, height) {
  await init();
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = bgra[i + 2];
    rgba[i + 1] = bgra[i + 1];
    rgba[i + 2] = bgra[i];
    rgba[i + 3] = 255;
  }
  const results = await readBarcodes({ data: rgba, width, height }, {
    formats: FORMATS,
    tryHarder: true,
    maxNumberOfSymbols: 255,
  });

  const found = [];
  const seen = new Set();
  for (const r of results) {
    if (!r.isValid || !r.text || seen.has(r.text)) continue;
    seen.add(r.text);
    const p = r.position;
    const xs = [p.topLeft.x, p.topRight.x, p.bottomLeft.x, p.bottomRight.x];
    const ys = [p.topLeft.y, p.topRight.y, p.bottomLeft.y, p.bottomRight.y];
    let box = {
      x0: Math.max(0, Math.floor(Math.min(...xs))), y0: Math.max(0, Math.floor(Math.min(...ys))),
      x1: Math.min(width - 1, Math.ceil(Math.max(...xs))), y1: Math.min(height - 1, Math.ceil(Math.max(...ys))),
    };
    // Linear barcodes come back as a thin line through the bars; give the box some height.
    if (box.y1 - box.y0 < 20) {
      const grow = Math.max(20, Math.round((box.x1 - box.x0) * 0.25));
      const cy = (box.y0 + box.y1) / 2;
      box = { ...box, y0: Math.max(0, Math.round(cy - grow)), y1: Math.min(height - 1, Math.round(cy + grow)) };
    }
    found.push({ data: r.text, format: r.format, barcode: !MATRIX.has(r.format), box });
  }
  return found;
}

module.exports = { decodeAll };
