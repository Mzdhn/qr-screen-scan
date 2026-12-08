// App icon: a scan viewfinder over a QR code, in the company's blue.
// The artwork lives in icons/icon.svg (large) and icons/icon-small.svg (bolder, for tray sizes);
// icons/icon-*.png are those drawn at fixed sizes.
const path = require('path');

const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256, 512];
const file = (px) => path.join(__dirname, 'icons', `icon-${SIZES.find((s) => s >= px) || 512}.png`);

// One image with a crisp picture for each common Windows display scale.
function makeIcon(size = 32) {
  const { nativeImage } = require('electron');
  const img = nativeImage.createEmpty();
  for (const scaleFactor of [1, 1.25, 1.5, 2]) {
    const px = Math.round(size * scaleFactor);
    let pic = nativeImage.createFromPath(file(px));
    if (pic.getSize().width !== px) pic = pic.resize({ width: px, height: px, quality: 'best' });
    img.addRepresentation({ scaleFactor, buffer: pic.toPNG() });
  }
  return img;
}

module.exports = { makeIcon };
