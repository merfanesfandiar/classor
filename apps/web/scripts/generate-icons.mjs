import sharp from "sharp";
import { mkdir } from "node:fs/promises";

const out = new URL("../public/icons/", import.meta.url);
await mkdir(out, { recursive: true });

function svg(size, maskable) {
  const r = maskable ? Math.round(size * 0.12) : Math.round(size * 0.22);
  const spineX = Math.round(size * 0.34);
  const ringX = Math.round(size * 0.52);
  const ringR = Math.round(size * 0.055);
  const spineH = size - Math.round(size * 0.36);
  const rings = [0.32, 0.5, 0.68]
    .map((y) => {
      const cy = Math.round(size * y);
      return `<circle cx="${ringX}" cy="${cy}" r="${ringR}" fill="none" stroke="#FFFFFF" stroke-width="${Math.round(size * 0.04)}" />
            <circle cx="${ringX}" cy="${cy}" r="${Math.round(ringR * 0.45)}" fill="#FFFFFF" />`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <rect x="0" y="0" width="${size}" height="${size}" rx="${r}" fill="#A16207" />
    <rect x="${spineX}" y="${Math.round(size * 0.18)}" width="${Math.round(size * 0.05)}" height="${spineH}" rx="${Math.round(size * 0.02)}" fill="#FFFFFF" opacity="0.35" />
    ${rings}
  </svg>`;
}

const targets = [
  { name: "icon-192.png", size: 192, maskable: false },
  { name: "icon-512.png", size: 512, maskable: false },
  { name: "icon-maskable-512.png", size: 512, maskable: true },
  { name: "apple-touch-icon.png", size: 180, maskable: false },
];

for (const target of targets) {
  await sharp(Buffer.from(svg(target.size, target.maskable)))
    .png()
    .toFile(new URL(target.name, out));
}

await sharp(Buffer.from(svg(64, false))).toFile(new URL("favicon.svg", out));
console.log("Icons generated:", targets.map((t) => t.name).join(", "));
