import fs from 'node:fs/promises';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const sourcePath = new URL('../public/icons/icon.svg', import.meta.url);
const iconDir = new URL('../public/icons/', import.meta.url);
const svg = await fs.readFile(sourcePath, 'utf8');

for (const size of [180, 192, 512]) {
  await sharp(Buffer.from(svg)).resize(size, size).png()
    .toFile(fileURLToPath(new URL(`icon-${size}.png`, iconDir)));
}

// Maskable icons require a full-bleed background and a safe central motif.
const maskableSvg = svg
  .replace('viewBox="0 0 512 512"', 'viewBox="-64 -64 640 640"')
  .replace(
    '<rect x="0" y="0" width="512" height="512" rx="112" fill="url(#bg)"/>',
    '<rect x="-64" y="-64" width="640" height="640" fill="url(#bg)"/>'
  );
await sharp(Buffer.from(maskableSvg)).resize(512, 512).png()
  .toFile(fileURLToPath(new URL('icon-maskable-512.png', iconDir)));

for (const file of ['icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) {
  const data = await fs.readFile(new URL(file, iconDir));
  if (data.length < 1000) throw new Error(`PWA icon unexpectedly small: ${file}`);
}
console.log('PWA icon PNGs generated: 180, 192, 512, maskable 512');
