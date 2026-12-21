// 把大尺寸的 HDRI（Radiance .hdr）縮成網頁用的小檔
//   node tools/downsample-hdr.mjs <input.hdr> <output.hdr> [寬度=1024]
// 需要 three：npm i three
import fs from 'node:fs';
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const [, , input, output, widthArg] = process.argv;
if (!input || !output) {
  console.error('用法：node tools/downsample-hdr.mjs <input.hdr> <output.hdr> [寬度]');
  process.exit(1);
}
const buf = fs.readFileSync(input);
const loader = new RGBELoader();
loader.setDataType(THREE.FloatType);
const src = loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
const { width: sw, height: sh, data } = src; // RGBA float
const W = +(widthArg || 1024), H = W / 2;
const fx = sw / W, fy = sh / H;

// 區域平均縮圖（亮點能量不會因取樣而消失）
const out = new Float32Array(W * H * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let yy = Math.floor(y * fy); yy < Math.floor((y + 1) * fy); yy++) {
    for (let xx = Math.floor(x * fx); xx < Math.floor((x + 1) * fx); xx++) {
      const i = (yy * sw + xx) * 4;
      r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
    }
  }
  const o = (y * W + x) * 3;
  out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
}

// 寫成未壓縮的 RGBE
const header = Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${H} +X ${W}\n`, 'ascii');
const px = Buffer.alloc(W * H * 4);
for (let i = 0; i < W * H; i++) {
  const r = out[i * 3], g = out[i * 3 + 1], b = out[i * 3 + 2];
  const m = Math.max(r, g, b);
  if (m < 1e-32) continue;
  const e = Math.ceil(Math.log2(m) + 1e-9);
  const s = 256 / Math.pow(2, e);
  px[i * 4] = Math.min(255, r * s); px[i * 4 + 1] = Math.min(255, g * s); px[i * 4 + 2] = Math.min(255, b * s);
  px[i * 4 + 3] = e + 128;
}
fs.writeFileSync(output, Buffer.concat([header, px]));
console.log(`${sw}×${sh} → ${W}×${H}  ${(fs.statSync(output).size / 1024).toFixed(0)} KB`);
