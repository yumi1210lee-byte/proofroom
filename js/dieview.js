// 確認刀模線的視窗裡，旁邊那個小的立體預覽。只在內容或角度變了才畫一次，關掉視窗就整個釋放
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { foldSheet, isBook, lidAtStart, posedAs } from './foldup.js';

// 回傳 { show(dims, open), dispose() }，dims 給 null 就清空；瀏覽器開不了第二個 3D 畫面時回傳 null
export function foldView(host) {
  let R; try { R = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }); } catch { return null; }
  R.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); R.domElement.setAttribute('aria-hidden', 'true'); host.prepend(R.domElement);
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10), sun = new THREE.DirectionalLight(0xffffff, 2.2);
  cam.up.set(0, 0, 1); cam.position.set(0.62, -0.78, 0.7); sun.position.set(-1, -2, 3); scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8a8c, 2.1), sun);
  const mat = (color) => new THREE.MeshLambertMaterial({ color }), mats = { out: mat(0xf1efe9), in: mat(0xc09a6b), edge: mat(0x9a7b55) };
  const ctl = new OrbitControls(cam, R.domElement); ctl.enablePan = false; ctl.enableDamping = false;
  let now = null, due = 0, size = 1, sheet = null;
  const draw = () => { due = 0; const w = R.domElement.clientWidth, h = R.domElement.clientHeight; if (!w || !h || !now) return; R.setSize(w, h, false); const k = size * 0.52, a = w / h; cam.left = -k * Math.max(1, a); cam.right = -cam.left; cam.top = k * Math.max(1, 1 / a); cam.bottom = -cam.top; cam.updateProjectionMatrix(); R.render(scene, cam); };
  const later = () => { due ||= requestAnimationFrame(draw); };
  const drop = () => { if (now) { scene.remove(now); now.traverse((o) => o.geometry?.dispose()); now = null; } };
  ctl.addEventListener('change', later);
  const ro = new ResizeObserver(later); ro.observe(host);
  return {
    // open：0 折好、1 攤平。換了刀模或折法才重新對準；拉滑桿時大小不變，才看得出折的過程
    show(d, open = 0) {
      drop(); R.domElement.hidden = !d;
      if (!d) { sheet = null; return; }
      const lid = lidAtStart(d) || (isBook(d) ? 50 : 0);
      now = foldSheet(d, 0.45, mats, 1 - open, { pose: posedAs(d), turn: d.turn || 0, lid }).group; scene.add(now);
      const b = new THREE.Box3().setFromObject(now), c = b.getCenter(new THREE.Vector3()), r = b.getSize(new THREE.Vector3()).length() || 1;
      if (sheet !== d || r > size) { const dir = cam.position.clone().sub(ctl.target).normalize(); size = r; sheet = d; cam.near = 0.1; cam.far = r * 6; ctl.target.copy(c); cam.position.copy(c).addScaledVector(dir, r * 2); } else { const v = cam.position.clone().sub(ctl.target); ctl.target.copy(c); cam.position.copy(c).add(v); }
      ctl.update(); later();
    },
    dispose() { cancelAnimationFrame(due); ro.disconnect(); drop(); ctl.dispose(); for (const m of Object.values(mats)) m.dispose(); R.dispose(); R.forceContextLoss(); R.domElement.remove(); },
  };
}
