import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Cockpit } from '../src/aircraft/cockpit.js';
import { LIVERIES } from '../src/aircraft/livery.js';
import { QUALITY } from '../src/gfx/pipeline.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { Autopilot } from '../src/sim/autopilot.js';
import { Wind } from '../src/sim/wind.js';

function createMockCtx() {
  const noop = () => {};
  return {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineJoin: 'miter',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    setTransform: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    arcTo: noop,
    rect: noop,
    roundRect: noop,
    clip: noop,
    fill: noop,
    stroke: noop,
    fillRect: noop,
    strokeRect: noop,
    fillText: noop,
    setLineDash: noop,
    measureText: (t) => ({ width: String(t).length * 8 }),
  };
}

function withMockDocument(fn) {
  const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: {
      createElement(tag) {
        if (tag !== 'canvas') return {};
        const ctx = createMockCtx();
        return {
          width: 300,
          height: 150,
          getContext: () => ctx,
        };
      },
    },
  });
  try {
    return fn();
  } finally {
    if (prevDesc) Object.defineProperty(globalThis, 'document', prevDesc);
    else delete globalThis.document;
  }
}

function makeState() {
  const wind = new Wind();
  wind.set(240, 8, 0);
  const ac = new Aircraft({ wind, paved: () => true, obstacle: () => 0, wet: 0 });
  const ap = new Autopilot();
  ac.ap = ap;
  ac.place({ x: 0, z: 0, agl: 500, hdg: 250, ias: 200, gear: false });
  return {
    ac,
    ap,
    wind,
    msgs: { left: [['SEAT BELTS', 'green']], right: [] },
    ndRange: 10,
    master: 0,
    livery: LIVERIES.hcmut,
  };
}

test('buồng lái chỉ còn 1 lớp vỏ alphaTest, gộp lưới tĩnh và giữ nguyên tương tác', () => {
  withMockDocument(() => {
    const ckpt = new Cockpit();
    let meshCount = 0;
    let shadowCasterCount = 0;
    let alphaShellCount = 0;
    let opaqueJambCount = 0;

    ckpt.scene.traverse((o) => {
      if (!o.isMesh) return;
      meshCount++;
      if (o.castShadow) shadowCasterCount++;
      const m = o.material;
      if (m?.alphaTest > 0) alphaShellCount++;
      if (!m?.alphaMap && !m?.alphaTest && m?.color?.getHex?.() === 0x4a535a) opaqueJambCount++;

      for (const attrName of ['position', 'normal']) {
        const attr = o.geometry.attributes[attrName];
        if (!attr) continue;
        for (let i = 0; i < attr.array.length; i++) {
          assert.ok(Number.isFinite(attr.array[i]), `NaN/Inf ở ${attrName}`);
        }
      }
    });

    assert.ok(meshCount <= 80, `meshCount quá cao: ${meshCount}`);
    assert.ok(shadowCasterCount <= 30, `shadowCasterCount quá cao: ${shadowCasterCount}`);
    assert.equal(alphaShellCount, 1);
    assert.equal(opaqueJambCount, 1);

    assert.equal(ckpt.hits.length, 19);
    assert.equal(ckpt.hits.filter((h) => h.userData.hit.act === 'terr').length, 1, 'có nút TERR ON ND');
    for (const h of ckpt.hits) {
      for (const v of h.matrixWorld.elements) assert.ok(Number.isFinite(v));
    }

    const dynamicRoots = [
      ckpt.gearLever,
      ...ckpt.levers,
      ckpt.flapL,
      ckpt.spdL,
      ckpt.park,
      ...ckpt.trim,
      ...ckpt.stick,
    ];
    const dynamicSet = new Set();
    for (const root of dynamicRoots) {
      assert.equal(root.matrixAutoUpdate, true);
      root.traverse((c) => dynamicSet.add(c));
    }
    ckpt.scene.traverse((o) => {
      if (o.isMesh && !dynamicSet.has(o) && !ckpt.hits.includes(o) && !o.material?.map) {
        assert.equal(o.matrixAutoUpdate, false);
      }
    });
  });
});

test('updateSun bỏ qua cập nhật shadow map khi hướng nắng đổi nhỏ hoặc chưa qua minGap', () => {
  withMockDocument(() => {
    const ckpt = new Cockpit();
    const col = new THREE.Color(1, 1, 1);
    const dir = new THREE.Vector3(0.4, 0.8, 0.44).normalize();

    assert.equal(ckpt.sun.shadow.autoUpdate, false);
    assert.equal(ckpt.updateSun(dir, col, { frame: 1 }), true);
    assert.equal(ckpt.sun.shadow.needsUpdate, true);

    ckpt.sun.shadow.needsUpdate = false;
    assert.equal(ckpt.updateSun(dir, col, { frame: 5 }), false);
    assert.equal(ckpt.sun.shadow.needsUpdate, false);

    // lệch góc nhỏ hơn ngưỡng 0.015
    const tiny = dir.clone().add(new THREE.Vector3(0.004, 0, 0)).normalize();
    assert.equal(ckpt.updateSun(tiny, col, { frame: 10 }), false);

    // lệch góc > 0.015 nhưng chưa qua minGap (frame 2 - frame 1 < 2)
    const big = dir.clone().add(new THREE.Vector3(0.1, 0, 0)).normalize();
    assert.equal(ckpt.updateSun(big, col, { frame: 2, minGap: 2 }), false);

    // qua minGap thì cập nhật
    assert.equal(ckpt.updateSun(big, col, { frame: 3, minGap: 2 }), true);
    assert.equal(ckpt.sun.shadow.needsUpdate, true);

    // force hoặc invalidateShadow cập nhật ngay
    ckpt.sun.shadow.needsUpdate = false;
    assert.equal(ckpt.updateSun(big, col, { frame: 3, force: true }), true);
    assert.equal(ckpt.sun.shadow.needsUpdate, true);

    ckpt.sun.shadow.needsUpdate = false;
    ckpt.invalidateShadow();
    assert.equal(ckpt.sun.shadow.needsUpdate, true);
    assert.equal(ckpt.updateSun(big, col, { frame: 3 }), true);
  });
});

test('Cockpit.update rải nhịp vẽ màn hình và bỏ qua FCU/MCDU khi dữ liệu không đổi', () => {
  withMockDocument(() => {
    const ckpt = new Cockpit();
    const st = makeState();
    const versions = () => ckpt.screens.map((s) => s.t.version);
    const diffCount = (a, b) => a.reduce((n, v, i) => n + (b[i] > v ? 1 : 0), 0);

    // Khi ở ngoài: không vẽ bất kỳ màn hình nào
    const v0 = versions();
    ckpt.update(st, 0.016, 1, 1, 0, false);
    assert.deepEqual(versions(), v0);

    // Khung hình đầu tiên trong buồng lái: vẽ đủ 7 màn hình
    ckpt.update(st, 0.016, 1, 1, 0, true);
    const v1 = versions();
    assert.equal(ckpt.screens.length, 7);
    assert.equal(diffCount(v0, v1), 7);

    // Sau khởi tạo, dù nhiều màn hình đến hạn cùng lúc (nhảy +1.0s), tối đa chỉ vẽ lại 1 màn hình/frame
    ckpt.update(st, 0.016, 2.0, 1, 0, true);
    const v2 = versions();
    assert.equal(diffCount(v1, v2), 1);

    // Sau khi qua hết chu kỳ nhưng dữ liệu FCU & MCDU không đổi, FCU (index 0) và MCDU (index 6) không vẽ lại
    const vBeforeIdle = versions();
    let t = 2.0;
    for (let i = 0; i < 12; i++) {
      t += 0.25;
      ckpt.update(st, 0.016, t, 1, 0, true);
    }
    const vAfterIdle = versions();
    assert.equal(vAfterIdle[0], vBeforeIdle[0], 'FCU không đổi thì không được vẽ lại');
    assert.equal(vAfterIdle[6], vBeforeIdle[6], 'MCDU không đổi thì không được vẽ lại');

    // Khi đổi thông số FCU và đăng bạ máy bay, FCU và MCDU mới vẽ lại
    st.ap.sel.alt = 6000;
    st.livery = LIVERIES.main;
    for (let i = 0; i < 10; i++) {
      t += 0.25;
      ckpt.update(st, 0.016, t, 1, 0, true);
    }
    const vChanged = versions();
    assert.ok(vChanged[0] > vAfterIdle[0], 'FCU phải vẽ lại khi đổi độ cao chọn');
    assert.ok(vChanged[6] > vAfterIdle[6], 'MCDU phải vẽ lại khi đổi màu sơn/đăng bạ');

    // invalidateScreens ép vẽ lại toàn bộ ở khung hình hiển thị tiếp theo
    const vPreInv = versions();
    ckpt.invalidateScreens();
    ckpt.update(st, 0.016, t + 0.016, 1, 0, true);
    assert.equal(diffCount(vPreInv, versions()), 7);
  });
});

test('QUALITY.ultra dùng ckptScale 1.5 và giới hạn anisotropy cho màn hình động', () => {
  assert.equal(QUALITY.ultra.ckptScale, 1.5);
  withMockDocument(() => {
    const ckpt = new Cockpit();
    ckpt.setQuality(QUALITY.ultra, 16);
    assert.equal(ckpt.tex.pfd.c.width, 768);
    assert.equal(ckpt.tex.pfd.c.height, 768);
    for (const s of ckpt.screens) {
      assert.ok(Number.isInteger(s.c.width) && Number.isInteger(s.c.height));
      assert.ok(s.t.anisotropy <= 4);
    }
  });
});
