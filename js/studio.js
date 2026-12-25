// 攝影棚的環境反射：工作台與材質室共用，兩邊看到的光澤才會一樣
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

// 攝影棚環境：頂部大柔光箱 + 左側長條燈 + 右側補光 + 後方輪廓光，提供燙金與亮面的反射
export function studioEnvironment() {
  const env = new THREE.Scene();
  const geo = new THREE.SphereGeometry(20, 48, 24);
  const colors = [];
  const pos = geo.attributes.position;
  const top = new THREE.Color(0x8a8d92), bottom = new THREE.Color(0x2c2d30), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.smoothstep(pos.getY(i) / 20, -0.3, 0.9);
    c.copy(bottom).lerp(top, t);
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  env.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true })));
  const panel = (w, h, power, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power * 0.98), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  panel(15, 11, 2.4, -3.6, 9, 4.8); // 主柔光箱（與主光同方位）：面積大、亮度低，反光較柔
  panel(3, 9, 1.5, -11, 3.5, -1); // 左側長條燈
  panel(2.2, 6, 1.4, 11, 3, 2); // 右側補光
  panel(10, 1.4, 1.8, 0, 5, -11); // 後方輪廓光
  return env;
}

// 真實攝影棚 HDRI（Poly Haven「studio_kontrast_04」，CC0），縮成 1024×512 以減少載入量
export async function studioHDRI(pmrem) {
  let buf;
  const embedded = document.getElementById('asset-studio-env');
  if (embedded) {
    const bin = atob(embedded.textContent.trim());
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    buf = u8.buffer;
  } else {
    const res = await fetch('models/studio-env.hdr');
    if (!res.ok) throw new Error('找不到 HDRI');
    buf = await res.arrayBuffer();
  }
  const loader = new RGBELoader();
  const d = loader.parse(buf);
  const tex = new THREE.DataTexture(d.data, d.width, d.height, THREE.RGBAFormat, d.type);
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.flipY = true;
  tex.needsUpdate = true;
  const out = pmrem.fromEquirectangular(tex).texture;
  tex.dispose();
  return out;
}
