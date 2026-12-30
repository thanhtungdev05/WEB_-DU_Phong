import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const SUPPORTED_MODEL_KEYS = new Set([
  'ax3000hv2',
  'ax3000c',
  'ax3000s',
  'ax3000s_ap',
  'be6500c',
  'ont_be6500c',
  'be12000',
  'be15000',
  'ax3000gz',
  'ax3000gz_v2',
  'ax3000gzv3',
]);
const MODEL_LOADER_PROMISES = new Map();

function isTouchLowPowerDevice() {
  try {
    return Boolean(
      (typeof window !== 'undefined' && window.innerWidth <= 1180) ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
    );
  } catch (_) {
    return false;
  }
}

/**
 * Interactive 3D Hardware Model for FPT ONT AX3000HV2 (Wi-Fi 6).
 * Modeled from physical unit reference photos:
 * - Rounded matte off-white body with 5-rib louvered front/side skirt
 * - Top chevron/grid ventilation louvers, QR code, FPT logo, and 11-icon LED strip
 * - Articulated twin blade antennas in A-frame (^) or upright pose
 * - Rear I/O panel (left-to-right): On/Off push button, 12V Power barrel jack,
 *   and 4 yellow RJ45 ports (STB, LAN3, LAN2, LAN1), plus under-chassis green PON port
 */

const SLOT_VIEWERS = new Map();

function createRoundedBoxGeometry(width, height, depth, radius, smoothness = 6) {
  const shape = new THREE.Shape();
  const eps = 0.0001;
  const r = Math.min(radius, width / 2 - eps, depth / 2 - eps);
  const hw = width / 2;
  const hd = depth / 2;

  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, height - r * 0.45),
    bevelEnabled: true,
    bevelSegments: smoothness,
    steps: 1,
    bevelSize: r * 0.35,
    bevelThickness: r * 0.22,
    curveSegments: smoothness * 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

function createTopPlateTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 682;
  const ctx = canvas.getContext('2d');

  // Warm matte off-white base matching real AX3000HV2 housing
  ctx.fillStyle = '#f3f1eb';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle top molded bevel shadow near perimeter
  const edgeGrad = ctx.createRadialGradient(512, 341, 220, 512, 341, 560);
  edgeGrad.addColorStop(0, 'rgba(255,255,255,0.22)');
  edgeGrad.addColorStop(1, 'rgba(205,200,190,0.22)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Top ventilation louver matrix (angled pill slots across upper 2/3)
  ctx.save();
  const cols = 38;
  const rows = 15;
  const startX = 118;
  const endX = 906;
  const startY = 42;
  const rowPitch = 25;
  for (let r = 0; r < rows; r++) {
    const yBase = startY + r * rowPitch;
    for (let c = 0; c < cols; c++) {
      const t = c / (cols - 1);
      const x = startX + t * (endX - startX);
      // Slight gentle arch along the front-most rows like the molded grille
      const arch = Math.sin(t * Math.PI) * 14;
      const y = yBase + arch;
      if (y > 410) continue;

      // Dark recessed louver slot
      ctx.fillStyle = '#b9b4a8';
      ctx.beginPath();
      ctx.roundRect(x - 4.2, y - 8, 8.4, 16, 3.5);
      ctx.fill();

      // Inner shadow inside slot
      ctx.fillStyle = '#8b867a';
      ctx.beginPath();
      ctx.roundRect(x - 2.6, y - 6, 5.2, 12, 2.5);
      ctx.fill();
    }
  }
  ctx.restore();

  // Left-front QR Code sticker & FPT support block
  ctx.save();
  const qrX = 76;
  const qrY = 468;
  const qrSize = 72;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8);
  ctx.fillStyle = '#1e293b';
  // Deterministic QR-like matrix
  const cells = 11;
  const cellW = qrSize / cells;
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const isFinder =
        (r < 3 && c < 3) ||
        (r < 3 && c >= cells - 3) ||
        (r >= cells - 3 && c < 3);
      const pattern = ((r * 7 + c * 13 + r * c) % 3 === 0) || ((r + c) % 4 === 0);
      if (isFinder || pattern) {
        ctx.fillRect(qrX + c * cellW, qrY + r * cellW, cellW - 0.5, cellW - 0.5);
      }
    }
  }
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(qrX + qrSize * 0.36, qrY + qrSize * 0.36, qrSize * 0.28, qrSize * 0.28);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 9px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Hi', qrX + qrSize * 0.5, qrY + qrSize * 0.54);

  // Support text next to QR
  ctx.textAlign = 'left';
  ctx.fillStyle = '#334155';
  ctx.font = '600 10px sans-serif';
  ctx.fillText('Mở app Hi FPT', qrX + 82, qrY + 11);
  ctx.fillText('để được phục vụ 24/7', qrX + 82, qrY + 23);
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('1900 6600', qrX + 94, qrY + 43);
  ctx.font = '600 11px sans-serif';
  ctx.fillText('www.fpt.vn', qrX + 94, qrY + 59);
  ctx.restore();

  // Right-front metallic FPT logo
  ctx.save();
  ctx.translate(822, 514);
  ctx.fillStyle = '#6b7280';
  ctx.font = 'italic 900 42px Arial, sans-serif';
  ctx.fillText('FPT', 0, 0);
  // Subtle accent bar beneath FPT
  ctx.fillStyle = '#9ca3af';
  ctx.fillRect(2, 6, 78, 3);
  ctx.restore();

  // Front LED strip icons & labels (matching Photo 1 from left to right)
  const indicators = [
    { x: 162, glyph: '⏻', sub: '' },
    { x: 210, glyph: '⧖', sub: '' },
    { x: 258, glyph: '((•))', sub: '' },
    { x: 306, glyph: '🌐', sub: '' },
    { x: 432, glyph: '品', sub: '1' },
    { x: 486, glyph: '品', sub: '2' },
    { x: 540, glyph: '品', sub: '3' },
    { x: 594, glyph: '品', sub: 'STB' },
    { x: 654, glyph: '📶', sub: '2.4GHz' },
    { x: 714, glyph: '📶', sub: '5GHz' },
    { x: 774, glyph: '⇄', sub: '' },
  ];

  ctx.save();
  ctx.textAlign = 'center';
  indicators.forEach((ind) => {
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(ind.glyph, ind.x, 588);
    if (ind.sub) {
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(ind.sub, ind.x, 605);
    }
  });
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createRearPanelTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ebe9e1';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle top lip groove
  ctx.fillStyle = '#d5d2c8';
  ctx.fillRect(0, 0, canvas.width, 10);

  // Silkscreen labels matching Photo 2 (left to right: On/Off, Power, STB, LAN3, LAN2, LAN1)
  ctx.fillStyle = '#1e293b';
  ctx.textAlign = 'center';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('On/Off', 112, 52);
  ctx.fillText('Power', 222, 52);
  ctx.fillText('STB', 356, 52);
  ctx.fillText('LAN3', 468, 52);
  ctx.fillText('LAN2', 580, 52);
  ctx.fillText('LAN1', 692, 52);

  // ON / OFF indicator text below On/Off button
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText('ON', 112, 166);

  // Subtle model serial badge on right rear side
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('AX3000HV2 • GPON ONT', 768, 92);
  ctx.font = '13px monospace';
  ctx.fillText('12V === 1.5A', 768, 118);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createBottomLabelTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 682;
  const ctx = canvas.getContext('2d');

  // Warm off-white underside housing base
  ctx.fillStyle = '#eceae3';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle perimeter molding shade
  ctx.strokeStyle = '#d5d2c8';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, canvas.width - 10, canvas.height - 10);

  // Helper to draw dense bottom ventilation slots
  const drawSlot = (x, y, w, h) => {
    ctx.fillStyle = '#9e998d';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.45);
    ctx.fill();
    ctx.fillStyle = '#5c584f';
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2), Math.min(w, h) * 0.4);
    ctx.fill();
  };

  // Vertical & horizontal cooling slot matrix covering underside perimeter
  for (let gx = 48; gx <= 972; gx += 20) {
    for (let gy = 36; gy <= 646; gy += 28) {
      // Skip 4 corner foot bosses
      const nearCorner =
        (Math.hypot(gx - 132, gy - 122) < 42) ||
        (Math.hypot(gx - 892, gy - 122) < 42) ||
        (Math.hypot(gx - 132, gy - 552) < 42) ||
        (Math.hypot(gx - 892, gy - 552) < 42);
      // Skip central stadium island & groove
      const dxC = Math.max(0, Math.abs(gx - 512) - 186);
      const dyC = gy - 308;
      const inStadium = Math.hypot(dxC, dyC) < 156;
      // Skip vertical fiber exit channel (x in [186..230], y < 560)
      const inFiberChannel = gx >= 180 && gx <= 234 && gy <= 560;
      // Skip lower PON recessed bay border
      const inPonBorder = gx >= 224 && gx <= 556 && gy >= 434 && gy <= 660;
      if (nearCorner || inStadium || inFiberChannel || inPonBorder) continue;

      const isSideBand = gx < 168 || gx > 856;
      if (isSideBand) {
        drawSlot(gx - 3, gy - 10, 6, 20);
      } else {
        drawSlot(gx - 3, gy - 8, 6, 16);
      }
    }
  }

  // Central stadium fiber-routing groove
  ctx.save();
  ctx.fillStyle = '#cfccc2';
  ctx.beginPath();
  ctx.roundRect(178, 160, 668, 296, 148);
  ctx.fill();

  // Raised central stadium island
  ctx.fillStyle = '#f1efe8';
  ctx.strokeStyle = '#dcd9cf';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(194, 176, 636, 264, 132);
  ctx.fill();
  ctx.stroke();

  // Slots on left and right curved wings of central island
  for (let wx = 264; wx <= 318; wx += 18) {
    for (let wy = 208; wy <= 406; wy += 28) {
      if (Math.hypot(wx - 236, wy - 308) < 38) continue;
      drawSlot(wx - 2.5, wy - 7, 5, 14);
    }
  }
  for (let wx = 706; wx <= 760; wx += 18) {
    for (let wy = 208; wy <= 406; wy += 28) {
      if (Math.hypot(wx - 788, wy - 308) < 38) continue;
      drawSlot(wx - 2.5, wy - 7, 5, 14);
    }
  }

  // Two keyhole wall-mount cutouts
  [236, 788].forEach((kx) => {
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(kx, 314, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(kx - 5.5, 286, 11, 26, 5);
    ctx.fill();
    // Subtle recessed bevel around keyhole
    ctx.strokeStyle = '#b9b5aa';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(kx, 314, 16, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Lower-left-center recessed PON fiber bay
  ctx.fillStyle = '#d5d2c8';
  ctx.fillRect(228, 444, 320, 214);
  ctx.fillStyle = '#e7e4dc';
  ctx.strokeStyle = '#c4c0b5';
  ctx.lineWidth = 3;
  ctx.fillRect(236, 450, 304, 202);
  ctx.strokeRect(236, 450, 304, 202);

  // Ventilation slots inside the recessed PON bay
  for (let px = 262; px <= 510; px += 18) {
    for (let py = 468; py <= 632; py += 26) {
      if (px > 486 && py > 516 && py < 596) continue; // space right in front of PON port
      drawSlot(px - 2.5, py - 7, 5, 14);
    }
  }

  // Straight vertical fiber-exit channel from PON bay (y=650) up to rear edge (y=0)
  ctx.fillStyle = '#cfccc2';
  ctx.fillRect(192, 0, 36, 650);
  ctx.fillStyle = '#dfdcd3';
  ctx.fillRect(198, 0, 24, 646);

  // Fiber retention clips (matching photo)
  const drawClip = (cx, cy, vertical = true) => {
    ctx.fillStyle = '#bdb9ae';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    if (vertical) {
      ctx.fillRect(cx - 8, cy - 11, 16, 22);
      ctx.strokeRect(cx - 8, cy - 11, 16, 22);
    } else {
      ctx.fillRect(cx - 11, cy - 8, 22, 16);
      ctx.strokeRect(cx - 11, cy - 8, 22, 16);
    }
  };
  drawClip(388, 174, true);
  drawClip(636, 174, true);
  drawClip(556, 444, true);
  drawClip(186, 308, false);
  drawClip(838, 308, false);
  drawClip(214, 20, false);

  // Real White FPT Spec Sticker in Center Island
  const sx = 338;
  const sy = 194;
  const sw = 348;
  const sh = 228;
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(sx, sy, sw, sh, 8);
  ctx.fill();
  ctx.stroke();

  // FPT logo + Hotline
  ctx.fillStyle = '#1e293b';
  ctx.font = 'italic 900 18px Arial, sans-serif';
  ctx.fillText('FPT', sx + 16, sy + 24);
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText('Hotline: 1900 6600', sx + 66, sy + 23);

  ctx.font = 'bold 11px sans-serif';
  ctx.fillText('Model: Internet Hub AX3000HV2', sx + 16, sy + 45);

  ctx.font = '10px monospace';
  ctx.fillStyle = '#334155';
  ctx.fillText('Date: 2024-11-23', sx + 16, sy + 65);
  ctx.fillText('S/N: FPTH24BBBDE74', sx + 16, sy + 80);

  // Barcode 1 (S/N)
  ctx.fillStyle = '#0f172a';
  for (let b = 0; b < 34; b++) {
    const bw = (b * 5 + 3) % 3 === 0 ? 3 : 1.5;
    ctx.fillRect(sx + 16 + b * 4.4, sy + 86, bw, 22);
  }

  ctx.fillStyle = '#334155';
  ctx.fillText('MAC: 20BEB40C7EAC', sx + 16, sy + 123);

  // Barcode 2 (MAC)
  ctx.fillStyle = '#0f172a';
  for (let b = 0; b < 34; b++) {
    const bw = (b * 7 + 1) % 3 === 0 ? 3 : 1.5;
    ctx.fillRect(sx + 16 + b * 4.4, sy + 129, bw, 22);
  }

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 10.5px sans-serif';
  ctx.fillText('Input: 12V === 1.5A', sx + 16, sy + 174);
  ctx.font = '10px sans-serif';
  ctx.fillText('Made in China', sx + 16, sy + 194);

  // Right column on sticker
  const rx = sx + 184;
  ctx.fillStyle = '#1e293b';
  ctx.font = '10px sans-serif';
  ctx.fillText('SSID: FPT Telecom-7EAC', rx, sy + 65);
  ctx.fillText('Wi-Fi Password: 24BBBDE74', rx, sy + 81);
  ctx.fillText('WEB Link: 192.168.1.1', rx, sy + 97);
  ctx.fillText('WEB user: admin', rx, sy + 113);
  ctx.fillText('WEB Pass: 564370CEA2', rx, sy + 129);

  // CE mark
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('CE', rx, sy + 158);

  // Sticker QR code
  const qx = rx + 54;
  const qy = sy + 140;
  const qs = 58;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(qx - 2, qy - 2, qs + 4, qs + 4);
  ctx.fillStyle = '#0f172a';
  const qCells = 11;
  const cw = qs / qCells;
  for (let r = 0; r < qCells; r++) {
    for (let c = 0; c < qCells; c++) {
      const f = (r < 3 && c < 3) || (r < 3 && c >= qCells - 3) || (r >= qCells - 3 && c < 3);
      if (f || ((r * 5 + c * 11 + r * c) % 3 === 0)) {
        ctx.fillRect(qx + c * cw, qy + r * cw, cw - 0.5, cw - 0.5);
      }
    }
  }
  ctx.fillStyle = '#475569';
  ctx.font = '8.5px sans-serif';
  ctx.fillText('Scan for the e-manual', rx + 36, sy + 212);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = true;
  tex.anisotropy = 8;
  return tex;
}

function createBladeAntenna(bodyMat, metalMat) {
  const pivot = new THREE.Group();

  // Hinge knuckle barrel at rear corner
  const knuckle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.12, 20),
    bodyMat
  );
  knuckle.rotation.z = Math.PI / 2;
  knuckle.castShadow = true;
  pivot.add(knuckle);

  // Inner metallic pin cap
  const pin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.126, 12),
    metalMat
  );
  pin.rotation.z = Math.PI / 2;
  pivot.add(pin);

  // Tapered flat-blade antenna geometry
  const bladeLen = 1.56;
  const bladeShape = new THREE.Shape();
  const baseW = 0.068;
  const tipW = 0.044;
  bladeShape.moveTo(-baseW, 0);
  bladeShape.lineTo(baseW, 0);
  bladeShape.lineTo(tipW, bladeLen - 0.05);
  bladeShape.quadraticCurveTo(0, bladeLen + 0.03, -tipW, bladeLen - 0.05);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.046,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.014,
    bevelThickness: 0.014,
  });
  bladeGeo.translate(0, 0, -0.023);

  const blade = new THREE.Mesh(bladeGeo, bodyMat);
  blade.position.y = 0.01;
  blade.castShadow = true;
  blade.receiveShadow = true;
  pivot.add(blade);

  return pivot;
}

function createRj45PlugMesh(colorHex = 0x2563eb) {
  const grp = new THREE.Group();
  const plugMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.1, transparent: true, opacity: 0.9 });
  const bootMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.45, metalness: 0.1 });
  const cableMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.55, metalness: 0.05 });

  // Transparent RJ45 head
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.082, 0.12), plugMat);
  head.position.z = -0.02;
  grp.add(head);

  // Strain-relief boot
  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.08, 0.15), bootMat);
  boot.position.z = -0.14;
  boot.castShadow = true;
  grp.add(boot);

  // Curved Cat6 cable tail curving outward/down
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.21),
    new THREE.Vector3(0, -0.02, -0.36),
    new THREE.Vector3(0, -0.12, -0.52),
  ]);
  const cableGeo = new THREE.TubeGeometry(curve, 14, 0.024, 10, false);
  const cable = new THREE.Mesh(cableGeo, cableMat);
  cable.castShadow = true;
  grp.add(cable);

  return grp;
}

function createScApcFiberPlugMesh() {
  const grp = new THREE.Group();
  const greenBootMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.35, metalness: 0.1 });
  const fiberMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.05 });

  // Green SC/APC connector body inserted toward -X into the bay wall, tail exits toward +X (screen left)
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.054, 0.064), greenBootMat);
  body.position.x = 0.065;
  grp.add(body);

  // Yellow fiber cable routes into the recessed bay (+X), turns into vertical exit channel (x ~ +0.59), and exits out rear (-Z)
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.13, -0.005, 0.0),
    new THREE.Vector3(0.42, -0.008, 0.0),
    new THREE.Vector3(0.59, -0.008, -0.10),
    new THREE.Vector3(0.59, -0.008, -0.65),
    new THREE.Vector3(0.59, -0.008, -1.16),
    new THREE.Vector3(0.62, 0.02, -1.42),
  ]);
  const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.015, 8, false), fiberMat);
  grp.add(cable);

  return grp;
}

function createPowerCordPlugMesh() {
  const grp = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.16, 16), darkMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = -0.08;
  grp.add(barrel);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.15),
    new THREE.Vector3(0, -0.03, -0.30),
    new THREE.Vector3(0, -0.12, -0.46),
  ]);
  const cord = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.018, 8, false), darkMat);
  grp.add(cord);
  return grp;
}

function buildAx3000hv2Assembly() {
  const root = new THREE.Group();

  // Materials
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf3f1eb,
    roughness: 0.42,
    metalness: 0.04,
  });
  const ribGrooveMat = new THREE.MeshStandardMaterial({
    color: 0xd6d2c8,
    roughness: 0.65,
    metalness: 0.02,
  });
  const darkPlasticMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.5,
    metalness: 0.15,
  });
  const yellowPortMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    roughness: 0.38,
    metalness: 0.1,
  });
  const goldPinMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.25,
    metalness: 0.85,
  });
  const greenPonMat = new THREE.MeshStandardMaterial({
    color: 0x15803d,
    roughness: 0.38,
    metalness: 0.12,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.3,
    metalness: 0.75,
  });

  // 1. Main lower & upper contoured shell (width: 2.20, height: 0.34, depth: 1.44)
  const lowerHull = new THREE.Mesh(createRoundedBoxGeometry(2.18, 0.25, 1.42, 0.16, 6), bodyMat);
  lowerHull.position.y = 0.14;
  lowerHull.castShadow = true;
  lowerHull.receiveShadow = true;
  root.add(lowerHull);

  // Upper gently domed top shell
  const upperHull = new THREE.Mesh(createRoundedBoxGeometry(2.12, 0.11, 1.36, 0.15, 6), bodyMat);
  upperHull.position.y = 0.295;
  upperHull.castShadow = true;
  upperHull.receiveShadow = true;
  root.add(upperHull);

  // Top face graphic decal plane (flush on top of upperHull)
  const topTex = createTopPlateTexture();
  const topPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.94, 1.24),
    new THREE.MeshStandardMaterial({
      map: topTex,
      roughness: 0.45,
      metalness: 0.03,
    })
  );
  topPlane.rotation.x = -Math.PI / 2;
  topPlane.position.y = 0.369;
  topPlane.receiveShadow = true;
  root.add(topPlane);

  // Bottom face label & 4 corner grey rubber feet (flush on underside of lowerHull)
  const bottomGeo = new THREE.PlaneGeometry(1.94, 1.24);
  bottomGeo.rotateX(Math.PI / 2);
  bottomGeo.rotateY(Math.PI);
  const bottomPlane = new THREE.Mesh(
    bottomGeo,
    new THREE.MeshStandardMaterial({
      map: createBottomLabelTexture(),
      roughness: 0.65,
    })
  );
  bottomPlane.position.y = 0.013;
  root.add(bottomPlane);

  const footBossGeo = new THREE.CylinderGeometry(0.068, 0.072, 0.012, 20);
  const footGeo = new THREE.CylinderGeometry(0.050, 0.052, 0.022, 20);
  const footMat = new THREE.MeshStandardMaterial({ color: 0xb6bbc4, roughness: 0.85 });
  [
    [-0.72, -0.40],
    [0.72, -0.40],
    [-0.72, 0.38],
    [0.72, 0.38],
  ].forEach(([fx, fz]) => {
    const boss = new THREE.Mesh(footBossGeo, bodyMat);
    boss.position.set(fx, 0.008, fz);
    root.add(boss);
    const foot = new THREE.Mesh(footGeo, footMat);
    foot.position.set(fx, -0.002, fz);
    root.add(foot);
  });

  // 2. Five horizontal recessed ribs around front (+Z = 0.766) and left/right flanks (±X = 1.146)
  for (let i = 0; i < 5; i++) {
    const y = 0.058 + i * 0.040;
    const frontRib = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.013, 0.016), ribGrooveMat);
    frontRib.position.set(0, y, 0.763);
    root.add(frontRib);

    const leftRib = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.013, 1.16), ribGrooveMat);
    leftRib.position.set(-1.143, y, 0.03);
    root.add(leftRib);

    const rightRib = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.013, 1.16), ribGrooveMat);
    rightRib.position.set(1.143, y, 0.03);
    root.add(rightRib);
  }

  // 3. Front-panel Live Status LEDs aligned above each icon on topPlane
  // Top plane spans X in [-0.97, +0.97], Z in [-0.62, +0.62]; icon x in [0..1024] -> X = (px/1024 - 0.5)*1.94
  const ledSpec = [
    { key: 'power', px: 162 },
    { key: 'pon', px: 210 },
    { key: 'los', px: 258 },
    { key: 'inet', px: 306 },
    { key: 'LAN1_1GE', px: 432 },
    { key: 'LAN2_1GE', px: 486 },
    { key: 'LAN3_1GE', px: 540 },
    { key: 'LAN4_STB', px: 594 },
    { key: 'wifi24', px: 654 },
    { key: 'wifi5', px: 714 },
    { key: 'wps', px: 774 },
  ];
  const leds = {};
  const ledGeo = new THREE.BoxGeometry(0.028, 0.008, 0.014);
  ledSpec.forEach((spec) => {
    const xPos = ((spec.px / 1024) - 0.5) * 1.94;
    const mat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.25,
    });
    const mesh = new THREE.Mesh(ledGeo, mat);
    mesh.position.set(xPos, 0.373, 0.452);
    root.add(mesh);
    leds[spec.key] = mesh;
  });

  // 4. Side / Rear-Right WPS micro button hitbox
  const wpsBtnMat = new THREE.MeshStandardMaterial({ color: 0xd6d3cb, roughness: 0.45 });
  const wpsBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.022, 16), wpsBtnMat);
  wpsBtn.rotation.z = Math.PI / 2;
  wpsBtn.position.set(1.148, 0.21, -0.34);
  wpsBtn.userData = { interactiveType: 'wps', label: 'Nút WPS / Mesh — Nhấn để ghép cặp' };
  root.add(wpsBtn);

  // 5. Rear I/O Panel (-Z outer face at Z = -0.768)
  // Photo 2 shows (left-to-right when facing rear): On/Off -> Power -> STB -> LAN3 -> LAN2 -> LAN1.
  const rearW = 1.78;
  const rearH = 0.24;
  const rearPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(rearW, rearH),
    new THREE.MeshStandardMaterial({
      map: createRearPanelTexture(),
      roughness: 0.5,
      metalness: 0.04,
    })
  );
  rearPanel.rotation.y = Math.PI;
  rearPanel.position.set(0, 0.165, -0.768);
  root.add(rearPanel);

  const cxToRearX = (cx) => 0.89 - (cx / 1024) * rearW;

  // 5a. On/Off button (canvas x = 112)
  const onOffX = cxToRearX(112);
  const onOffCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.056, 0.022, 24),
    ribGrooveMat
  );
  onOffCollar.rotation.x = Math.PI / 2;
  onOffCollar.position.set(onOffX, 0.145, -0.774);
  root.add(onOffCollar);

  const onOffPlunger = new THREE.Mesh(
    new THREE.CylinderGeometry(0.040, 0.040, 0.055, 24),
    bodyMat
  );
  onOffPlunger.rotation.x = Math.PI / 2;
  onOffPlunger.position.set(onOffX, 0.145, -0.794);
  onOffPlunger.castShadow = true;
  onOffPlunger.userData = { interactiveType: 'power_switch', label: 'Công tắc nguồn On/Off — Nhấn để Bật/Tắt' };
  root.add(onOffPlunger);

  // 5b. 12V Power Barrel Jack (canvas x = 222)
  const pwrJackX = cxToRearX(222);
  const pwrHousing = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.115, 0.028), darkPlasticMat);
  pwrHousing.position.set(pwrJackX, 0.145, -0.766);
  pwrHousing.userData = { interactiveType: 'power_jack', label: 'Cổng nguồn 12V DC' };
  root.add(pwrHousing);

  const pwrHole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.036, 0.032, 20),
    new THREE.MeshStandardMaterial({ color: 0x05070c, roughness: 0.9 })
  );
  pwrHole.rotation.x = Math.PI / 2;
  pwrHole.position.set(pwrJackX, 0.145, -0.768);
  root.add(pwrHole);

  const pwrPin = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.036, 12), metalMat);
  pwrPin.rotation.x = Math.PI / 2;
  pwrPin.position.set(pwrJackX, 0.145, -0.769);
  root.add(pwrPin);

  const powerCordPlug = createPowerCordPlugMesh();
  powerCordPlug.position.set(pwrJackX, 0.145, -0.779);
  root.add(powerCordPlug);

  // 5c. Yellow 4-port RJ45 Bank: STB (356), LAN3 (468), LAN2 (580), LAN1 (692)
  const bankLeftX = cxToRearX(300);
  const bankRightX = cxToRearX(748);
  const bankCenterX = (bankLeftX + bankRightX) / 2;
  const bankWidth = Math.abs(bankLeftX - bankRightX);
  const rj45Bank = new THREE.Mesh(new THREE.BoxGeometry(bankWidth, 0.128, 0.034), yellowPortMat);
  rj45Bank.position.set(bankCenterX, 0.145, -0.767);
  rj45Bank.castShadow = true;
  root.add(rj45Bank);

  const portDefs = [
    { portId: 'LAN4_STB', label: 'Cổng STB / LAN4 (1GE)', cx: 356, color: 0x0ea5e9 },
    { portId: 'LAN3_1GE', label: 'Cổng LAN3 (1GE)', cx: 468, color: 0x38bdf8 },
    { portId: 'LAN2_1GE', label: 'Cổng LAN2 (1GE)', cx: 580, color: 0x2563eb },
    { portId: 'LAN1_1GE', label: 'Cổng LAN1 (1GE)', cx: 692, color: 0x10b981 },
  ];

  const portPlugs = {};
  const portHitboxes = {};
  const portRearLeds = {};

  portDefs.forEach((pd) => {
    const px = cxToRearX(pd.cx);
    // Recessed dark RJ45 cavity
    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.118, 0.088, 0.038),
      new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.85 })
    );
    cavity.position.set(px, 0.142, -0.770);
    cavity.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    root.add(cavity);
    portHitboxes[pd.portId] = cavity;

    // Gold contacts inside socket
    for (let pinIdx = -3; pinIdx <= 3; pinIdx++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.018, 0.022), goldPinMat);
      pin.position.set(px + pinIdx * 0.012, 0.172, -0.767);
      root.add(pin);
    }

    // Tiny status LED on yellow rim
    const rLedMat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const rLed = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.010, 0.012), rLedMat);
    rLed.position.set(px + 0.046, 0.194, -0.784);
    root.add(rLed);
    portRearLeds[pd.portId] = rLed;

    // Cable plug mesh (toggled visible when linked)
    const plug = createRj45PlugMesh(pd.color);
    plug.position.set(px, 0.142, -0.781);
    plug.visible = false;
    plug.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    plug.traverse((ch) => {
      ch.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    });
    root.add(plug);
    portPlugs[pd.portId] = plug;
  });

  // 5d. Under-chassis Green/Black SC/APC PON Optical Port inside lower-left-center recessed bay
  // Bay spans X in [-0.05, +0.52], Z in [+0.18, +0.56]; PON port sits on inner wall (X = -0.03) facing +X (screen left)
  const ponHousing = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.048, 0.118), darkPlasticMat);
  ponHousing.position.set(-0.026, -0.005, 0.375);
  ponHousing.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC — Khoang đáy)' };
  root.add(ponHousing);

  const ponSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.036, 0.088), greenPonMat);
  ponSleeve.position.set(-0.022, -0.005, 0.375);
  ponSleeve.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC — Khoang đáy)' };
  root.add(ponSleeve);

  const ponCavity = new THREE.Mesh(
    new THREE.BoxGeometry(0.078, 0.024, 0.062),
    new THREE.MeshStandardMaterial({ color: 0x022c22, roughness: 0.85 })
  );
  ponCavity.position.set(-0.018, -0.005, 0.375);
  ponCavity.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC — Khoang đáy)' };
  root.add(ponCavity);
  portHitboxes.PON_GPON = ponCavity;

  const ponPlug = createScApcFiberPlugMesh();
  ponPlug.position.set(-0.005, -0.005, 0.375);
  ponPlug.visible = false;
  ponPlug.traverse((ch) => {
    ch.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC — Đã cắm quang)' };
  });
  root.add(ponPlug);
  portPlugs.PON_GPON = ponPlug;

  // 6. Twin Rear Blade Antennas (matching Photo 1 & 2 A-frame pose)
  const antLeft = createBladeAntenna(bodyMat, metalMat);
  antLeft.position.set(-0.78, 0.25, -0.71);
  // Leaning inward so tips nearly meet at center like the real photo
  antLeft.rotation.set(-0.14, 0, -0.49);
  root.add(antLeft);

  const antRight = createBladeAntenna(bodyMat, metalMat);
  antRight.position.set(0.78, 0.25, -0.71);
  antRight.rotation.set(-0.14, 0, 0.49);
  root.add(antRight);

  return {
    root,
    leds,
    onOffPlunger,
    powerCordPlug,
    portPlugs,
    portHitboxes,
    portRearLeds,
    antLeft,
    antRight,
  };
}

function getCameraPreset(presetName) {
  switch (presetName) {
    case 'front':
      return { pos: [0.0, 1.55, 3.85], target: [0, 0.78, -0.15] };
    case 'rear':
      return { pos: [0.0, 1.35, -3.75], target: [0, 0.74, -0.20] };
    case 'bottom':
      return { pos: [0.0, -3.10, -0.85], target: [0, 0.06, -0.05] };
    case 'iso':
    default:
      return { pos: [2.35, 1.85, 2.95], target: [0, 0.74, -0.15] };
  }
}

const AX3000HV2_PRESET_BUTTONS = [
  { cam: 'iso', icon: '🧊', label: '3D', title: 'Góc nghiêng 3D' },
  { cam: 'front', icon: '👁️', label: 'Mặt Trước', title: 'Mặt trước (FPT & Đèn LED)' },
  { cam: 'rear', icon: '🔌', label: 'Mặt Sau', title: 'Mặt sau (Nút nguồn & Cổng LAN)' },
  { cam: 'bottom', icon: '🔆', label: 'Đáy PON', title: 'Mặt đáy (Cổng quang PON)' },
  { action: 'antennas', icon: '📡', label: 'Ăng-ten', title: 'Đổi góc mở ăng-ten' },
];

function syncAx3000hv2State(assembly, node, links, elapsedSec = 0) {
  if (!assembly || !node) return;
  const isPwr = Boolean(node.power);
  const { leds, onOffPlunger, powerCordPlug, portPlugs, portRearLeds } = assembly;

  if (onOffPlunger) {
    onOffPlunger.position.z = isPwr ? -0.783 : -0.798;
  }
  if (powerCordPlug) {
    powerCordPlug.visible = isPwr;
  }

  const connectedPorts = new Set();
  (links || []).forEach((l) => {
    if (l.srcId === node.id) connectedPorts.add(l.srcPort);
    if (l.tgtId === node.id) connectedPorts.add(l.tgtPort);
  });

  Object.entries(portPlugs || {}).forEach(([portId, plug]) => {
    const isPlugged = connectedPorts.has(portId);
    plug.visible = isPlugged;
    setLedGlow(leds[portId], isPwr && isPlugged, 0x22c55e, 1.5);
    setLedGlow(portRearLeds[portId], isPwr && isPlugged, 0x22c55e, 1.8);
  });

  const ponPlugged = connectedPorts.has('PON_GPON');
  setLedGlow(leds.power, isPwr, 0x22c55e, 1.7);
  setLedGlow(leds.pon, isPwr && ponPlugged, 0x22c55e, 1.5);
  setLedGlow(leds.los, isPwr && !ponPlugged, 0xef4444, 1.4);
  setLedGlow(leds.inet, isPwr && ponPlugged, 0x22c55e, 1.5);
  setLedGlow(leds.wifi24, isPwr, 0x22c55e, 1.4);
  setLedGlow(leds.wifi5, isPwr, 0x22c55e, 1.4);
  if (leds.wps) {
    if (isPwr && node.wpsActive) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 10);
      leds.wps.material.color.setHex(0x38bdf8);
      leds.wps.material.emissive.setHex(0x0ea5e9);
      leds.wps.material.emissiveIntensity = 0.8 + pulse * 1.4;
    } else {
      setLedGlow(leds.wps, false);
    }
  }
}

const DEVICE_3D_SPECS = {
  ax3000hv2: {
    build: buildAx3000hv2Assembly,
    getCameraPreset,
    presets: AX3000HV2_PRESET_BUTTONS,
    thumbCamera: { pos: [2.05, 1.55, 2.55], target: [0, 0.62, -0.10] },
    sync: syncAx3000hv2State,
    hasAntennas: true,
  },
};

function ensureDeviceSpec(catalogKey) {
  const key = String(catalogKey || '');
  if (!SUPPORTED_MODEL_KEYS.has(key)) return Promise.resolve(null);
  if (DEVICE_3D_SPECS[key]) return Promise.resolve(DEVICE_3D_SPECS[key]);
  if (MODEL_LOADER_PROMISES.has(key)) return MODEL_LOADER_PROMISES.get(key);

  let p;
  if (key === 'ax3000c') {
    p = import('./device-3d-ax3000cv2.js').then((m) => {
      DEVICE_3D_SPECS.ax3000c = {
        build: m.buildAx3000cv2Assembly,
        getCameraPreset: m.getAx3000cv2CameraPreset,
        presets: m.AX3000CV2_PRESET_BUTTONS,
        thumbCamera: m.AX3000CV2_THUMB_CAMERA,
        sync: m.syncAx3000cv2State,
        hasAntennas: false,
      };
      return DEVICE_3D_SPECS.ax3000c;
    });
  } else if (key === 'ax3000s' || key === 'ax3000s_ap') {
    p = import('./device-3d-ax3000s.js').then((m) => {
      DEVICE_3D_SPECS.ax3000s = {
        build: m.buildAx3000sOntAssembly,
        getCameraPreset: m.getAx3000sCameraPreset,
        presets: m.AX3000S_PRESET_BUTTONS,
        thumbCamera: m.AX3000S_THUMB_CAMERA,
        sync: m.syncAx3000sState,
        hasAntennas: true,
        antennaModes: ['upright', 'folded'],
        animateAntennas: m.animateAx3000sAntennas,
      };
      DEVICE_3D_SPECS.ax3000s_ap = {
        build: m.buildAx3000sApAssembly,
        getCameraPreset: m.getAx3000sCameraPreset,
        presets: m.AX3000S_PRESET_BUTTONS,
        thumbCamera: m.AX3000S_THUMB_CAMERA,
        sync: m.syncAx3000sState,
        hasAntennas: true,
        antennaModes: ['upright', 'folded'],
        animateAntennas: m.animateAx3000sAntennas,
      };
      return DEVICE_3D_SPECS[key];
    });
  } else if (key === 'be6500c' || key === 'ont_be6500c') {
    p = import('./device-3d-be6500c.js').then((m) => {
      DEVICE_3D_SPECS.be6500c = {
        build: m.buildBe6500cAssembly,
        getCameraPreset: m.getBe6500cCameraPreset,
        presets: m.BE6500C_PRESET_BUTTONS,
        thumbCamera: m.BE6500C_THUMB_CAMERA,
        sync: m.syncBe6500cState,
        hasAntennas: false,
      };
      DEVICE_3D_SPECS.ont_be6500c = {
        build: m.buildOntBe6500cAssembly,
        getCameraPreset: m.getBe6500cCameraPreset,
        presets: m.ONT_BE6500C_PRESET_BUTTONS,
        thumbCamera: m.BE6500C_THUMB_CAMERA,
        sync: m.syncBe6500cState,
        hasAntennas: false,
      };
      return DEVICE_3D_SPECS[key];
    });
  } else if (key === 'be12000') {
    p = import('./device-3d-be12000z.js').then((m) => {
      DEVICE_3D_SPECS.be12000 = {
        build: m.buildBe12000zAssembly,
        getCameraPreset: m.getBe12000zCameraPreset,
        presets: m.BE12000Z_PRESET_BUTTONS,
        thumbCamera: m.BE12000Z_THUMB_CAMERA,
        sync: m.syncBe12000zState,
        hasAntennas: false,
      };
      return DEVICE_3D_SPECS.be12000;
    });
  } else if (key === 'be15000') {
    p = import('./device-3d-be15000z.js').then((m) => {
      DEVICE_3D_SPECS.be15000 = {
        build: m.buildBe15000zAssembly,
        getCameraPreset: m.getBe15000zCameraPreset,
        presets: m.BE15000Z_PRESET_BUTTONS,
        thumbCamera: m.BE15000Z_THUMB_CAMERA,
        sync: m.syncBe15000zState,
        hasAntennas: false,
      };
      return DEVICE_3D_SPECS.be15000;
    });
  } else if (key === 'ax3000gz') {
    p = import('./device-3d-ax3000gz.js').then((m) => {
      DEVICE_3D_SPECS.ax3000gz = {
        build: m.buildAx3000gzAssembly,
        getCameraPreset: m.getAx3000gzCameraPreset,
        presets: m.AX3000GZ_PRESET_BUTTONS,
        thumbCamera: m.AX3000GZ_THUMB_CAMERA,
        sync: m.syncAx3000gzState,
        hasAntennas: true,
        antennaModes: ['upright', 'open'],
        animateAntennas: m.animateAx3000gzAntennas,
      };
      return DEVICE_3D_SPECS.ax3000gz;
    });
  } else if (key === 'ax3000gz_v2') {
    p = import('./device-3d-ax3000gzv2.js').then((m) => {
      DEVICE_3D_SPECS.ax3000gz_v2 = {
        build: m.buildAx3000gzV2Assembly,
        getCameraPreset: m.getAx3000gzV2CameraPreset,
        presets: m.AX3000GZV2_PRESET_BUTTONS,
        thumbCamera: m.AX3000GZV2_THUMB_CAMERA,
        sync: m.syncAx3000gzV2State,
        hasAntennas: true,
        antennaModes: ['vframe', 'upright'],
        animateAntennas: m.animateAx3000gzV2Antennas,
      };
      return DEVICE_3D_SPECS.ax3000gz_v2;
    });
  } else if (key === 'ax3000gzv3') {
    p = import('./device-3d-ax3000gzv3.js').then((m) => {
      DEVICE_3D_SPECS.ax3000gzv3 = {
        build: m.buildAx3000gzV3Assembly,
        getCameraPreset: m.getAx3000gzV3CameraPreset,
        presets: m.AX3000GZV3_PRESET_BUTTONS,
        thumbCamera: m.AX3000GZV3_THUMB_CAMERA,
        sync: m.syncAx3000gzV3State,
        hasAntennas: true,
        antennaModes: ['vframe', 'upright'],
        animateAntennas: m.animateAx3000gzV3Antennas,
      };
      return DEVICE_3D_SPECS.ax3000gzv3;
    });
  } else {
    return Promise.resolve(null);
  }

  const wrapped = p.catch((err) => {
    MODEL_LOADER_PROMISES.delete(key);
    console.warn(`[FtcMesh3D] Failed to lazy-load 3D model ${key}:`, err);
    return null;
  });
  MODEL_LOADER_PROMISES.set(key, wrapped);
  return wrapped;
}

function ensureDevicesLoaded(keys = []) {
  const unique = Array.from(new Set((keys || []).filter((k) => SUPPORTED_MODEL_KEYS.has(String(k || '')))));
  if (!unique.length) return Promise.resolve([]);
  return Promise.all(unique.map((k) => ensureDeviceSpec(k)));
}

function createSlotViewer(containerEl, node, dev, slot) {
  const catalogKey = (dev && dev.key) || (node && node.catalogKey);
  const spec = DEVICE_3D_SPECS[catalogKey];
  if (!spec) throw new Error(`Unsupported 3D device: ${catalogKey}`);

  const host = document.createElement('div');
  host.className = 'hv2-3d-host';
  host.style.cssText = 'position:relative;width:100%;height:100%;min-height:320px;border-radius:8px;overflow:hidden;background:radial-gradient(circle at 50% 48%, #1a2842 0%, #0d1526 62%, #070b14 100%);';

  const touchLowPower = isTouchLowPowerDevice();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touchLowPower ? 1.25 : 1.5));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;outline:none;touch-action:none;';
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  const width = Math.max(320, containerEl.clientWidth || 720);
  const height = Math.max(320, containerEl.clientHeight || 360);
  renderer.setSize(width, height, false);

  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 40);
  const preset = spec.getCameraPreset('iso');
  camera.position.set(...preset.pos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 1.45;
  controls.maxDistance = 5.4;
  controls.maxPolarAngle = Math.PI;
  controls.target.set(...preset.target);
  controls.update();

  // Studio 3-point + bottom fill lighting so all faces are clear
  const hemi = new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.15);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.65);
  keyLight.position.set(2.8, 4.2, 2.6);
  keyLight.castShadow = false;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xbae6fd, 0.72);
  fillLight.position.set(-2.8, 2.0, -2.5);
  scene.add(fillLight);

  const rearRimLight = new THREE.DirectionalLight(0xffffff, 0.65);
  rearRimLight.position.set(0.2, 1.4, -3.5);
  scene.add(rearRimLight);

  const bottomLight = new THREE.DirectionalLight(0xf1f5f9, 0.9);
  bottomLight.position.set(0.3, -3.5, -1.6);
  scene.add(bottomLight);

  const assembly = spec.build();
  scene.add(assembly.root);

  // Floating HUD overlay (compact camera preset bar)
  const hud = document.createElement('div');
  hud.className = 'hv2-3d-hud';
  hud.style.cssText = 'position:absolute;top:10px;left:10px;right:10px;display:flex;align-items:center;justify-content:center;gap:6px;pointer-events:none;flex-wrap:wrap;';
  const buttonsHtml = spec.presets
    .map((b) => {
      const attr = b.cam ? `data-cam="${b.cam}"` : `data-action="${b.action}"`;
      return `<button type="button" class="hv2-cam-btn" ${attr} title="${b.title}">${b.icon} ${b.label}</button>`;
    })
    .join('');
  hud.innerHTML = `
    <div style="display:flex;gap:5px;flex-wrap:wrap;pointer-events:auto;background:rgba(9,14,26,0.82);padding:4px 6px;border-radius:8px;border:1px solid rgba(148,163,184,0.24);">
      ${buttonsHtml}
    </div>
  `;
  host.appendChild(hud);

  const tooltipEl = document.createElement('div');
  tooltipEl.style.cssText = 'position:absolute;bottom:10px;left:10px;background:rgba(15,23,42,0.92);color:#e2e8f0;border:1px solid rgba(56,189,248,0.4);padding:4px 9px;border-radius:6px;font-size:11px;font-weight:700;pointer-events:none;display:none;z-index:5;';
  host.appendChild(tooltipEl);

  const stylePresetButtons = (activeCam) => {
    hud.querySelectorAll('.hv2-cam-btn').forEach((btn) => {
      const isAct = btn.dataset.cam && btn.dataset.cam === activeCam;
      btn.style.cssText = `
        background:${isAct ? 'rgba(14,165,233,0.34)' : 'rgba(15,23,42,0.88)'};
        color:${isAct ? '#7dd3fc' : '#cbd5e1'};
        border:1px solid ${isAct ? '#38bdf8' : 'rgba(148,163,184,0.32)'};
        border-radius:5px;padding:3px 7px;font-size:10px;font-weight:700;cursor:pointer;
      `;
    });
  };
  stylePresetButtons('iso');

  const state = {
    slot,
    catalogKey,
    spec,
    host,
    renderer,
    scene,
    camera,
    controls,
    assembly,
    node,
    dev,
    antennaMode: (spec.antennaModes && spec.antennaModes[0]) || 'aframe',
    targetCamPos: null,
    targetLookAt: null,
    rafId: 0,
    disposed: false,
    resizeObserver: null,
  };

  const animateToPreset = (camKey) => {
    const p = spec.getCameraPreset(camKey);
    state.targetCamPos = new THREE.Vector3(...p.pos);
    state.targetLookAt = new THREE.Vector3(...p.target);
    stylePresetButtons(camKey);
    if (typeof state.requestRender === 'function') state.requestRender(36);
  };

  hud.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.cam) {
      animateToPreset(btn.dataset.cam);
    } else if (btn.dataset.action === 'antennas') {
      const modes = spec.antennaModes || ['aframe', 'upright'];
      state.antennaMode = state.antennaMode === modes[0] ? modes[1] : modes[0];
      if (typeof state.requestRender === 'function') state.requestRender(40);
    }
  });

  // Cache ONLY interactive meshes (Power, WPS/Mesh, Ports) once so raycasting never traverses decorative geometry
  const interactiveMeshes = [];
  assembly.root.traverse((obj) => {
    if (obj && obj.isMesh && obj.userData && obj.userData.interactiveType) {
      interactiveMeshes.push(obj);
    }
  });

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downXY = null;
  let isPointerDragging = false;
  let lastHoverCheckMs = 0;

  const getInteractiveHit = (clientX, clientY) => {
    if (!interactiveMeshes.length) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(interactiveMeshes, false);
    for (const h of hits) {
      if (h.object && h.object.userData && h.object.userData.interactiveType) {
        return h.object.userData;
      }
    }
    return null;
  };

  renderer.domElement.addEventListener('pointerdown', (e) => {
    downXY = { x: e.clientX, y: e.clientY };
    isPointerDragging = true;
    tooltipEl.style.display = 'none';
    state.targetCamPos = null;
    state.targetLookAt = null;
    if (typeof state.ensureRunning === 'function') state.ensureRunning();
  });

  renderer.domElement.addEventListener('pointermove', (e) => {
    if (isPointerDragging || e.buttons !== 0) return;
    const now = performance.now();
    if (now - lastHoverCheckMs < 40) return;
    lastHoverCheckMs = now;
    const hit = getInteractiveHit(e.clientX, e.clientY);
    if (hit) {
      renderer.domElement.style.cursor = 'pointer';
      let label = hit.label || '';
      if (hit.interactiveType === 'port' && state.node && window.studioState) {
        const linked = (window.studioState.links || []).some(
          (l) =>
            (l.srcId === state.node.id && l.srcPort === hit.portId) ||
            (l.tgtId === state.node.id && l.tgtPort === hit.portId)
        );
        label += linked ? ' • ĐÃ CẮM CÁP (Click để rút)' : ' • Chưa cắm cáp';
      }
      tooltipEl.textContent = label;
      tooltipEl.style.display = 'block';
    } else {
      renderer.domElement.style.cursor = 'grab';
      tooltipEl.style.display = 'none';
    }
  });

  renderer.domElement.addEventListener('pointerleave', () => {
    isPointerDragging = false;
    tooltipEl.style.display = 'none';
  });

  renderer.domElement.addEventListener('pointercancel', () => {
    isPointerDragging = false;
  });

  renderer.domElement.addEventListener('pointerup', (e) => {
    isPointerDragging = false;
    if (!downXY) return;
    const dist = Math.hypot(e.clientX - downXY.x, e.clientY - downXY.y);
    downXY = null;
    if (dist > 6) return;

    const hit = getInteractiveHit(e.clientX, e.clientY);
    if (!hit) return;

    if (hit.interactiveType === 'power_switch' && typeof window.toggleDevicePowerAction === 'function') {
      window.toggleDevicePowerAction(state.slot);
    } else if (hit.interactiveType === 'wps' && typeof window.triggerDeviceWpsAction === 'function') {
      window.triggerDeviceWpsAction(state.slot);
    } else if (hit.interactiveType === 'port' && state.node && typeof window.openDevicePortQuickAction === 'function') {
      window.openDevicePortQuickAction(state.node.id, hit.portId, state.slot);
    }
  });

  const resize = () => {
    if (state.disposed) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (w > 20 && h > 20) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }
  };
  state.resize = resize;

  if (typeof ResizeObserver !== 'undefined') {
    state.resizeObserver = new ResizeObserver(() => resize());
    state.resizeObserver.observe(host);
  }

  const clock = new THREE.Clock();
  state.paused = false;

  const renderLoop = () => {
    state.rafId = 0;
    if (state.disposed || state.paused || document.hidden || host.offsetParent === null) return;

    const dt = Math.min(0.05, clock.getDelta());
    const t = clock.elapsedTime;

    if (state.targetCamPos && state.targetLookAt) {
      camera.position.lerp(state.targetCamPos, Math.min(1, dt * 7));
      controls.target.lerp(state.targetLookAt, Math.min(1, dt * 7));
      if (camera.position.distanceTo(state.targetCamPos) < 0.015) {
        camera.position.copy(state.targetCamPos);
        controls.target.copy(state.targetLookAt);
        state.targetCamPos = null;
        state.targetLookAt = null;
      }
    }

    if (typeof spec.animateAntennas === 'function') {
      spec.animateAntennas(assembly, state.antennaMode, dt);
    } else if (spec.hasAntennas && assembly.antLeft && assembly.antRight) {
      const targetZ = state.antennaMode === 'aframe' ? 0.49 : 0.03;
      const targetX = state.antennaMode === 'aframe' ? -0.14 : -0.04;
      assembly.antLeft.rotation.z += (-targetZ - assembly.antLeft.rotation.z) * Math.min(1, dt * 8);
      assembly.antRight.rotation.z += (targetZ - assembly.antRight.rotation.z) * Math.min(1, dt * 8);
      assembly.antLeft.rotation.x += (targetX - assembly.antLeft.rotation.x) * Math.min(1, dt * 8);
      assembly.antRight.rotation.x += (targetX - assembly.antRight.rotation.x) * Math.min(1, dt * 8);
    }

    if (state.node && state.node.wpsActive) {
      const links = (window.studioState && Array.isArray(window.studioState.links)) ? window.studioState.links : [];
      spec.sync(assembly, state.node, links, t);
    }

    controls.update();
    renderer.render(scene, camera);
    state.rafId = requestAnimationFrame(renderLoop);
  };

  const ensureRunning = () => {
    if (state.disposed || state.paused || document.hidden || host.offsetParent === null) return;
    if (!state.rafId) {
      clock.getDelta();
      state.rafId = requestAnimationFrame(renderLoop);
    }
  };
  state.ensureRunning = ensureRunning;
  state.requestRender = ensureRunning;
  state.setPaused = (paused) => {
    state.paused = Boolean(paused);
    if (state.paused) {
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = 0;
      }
    } else {
      ensureRunning();
    }
  };

  const onVisChange = () => {
    if (!document.hidden && !state.paused && !state.disposed) ensureRunning();
  };
  document.addEventListener('visibilitychange', onVisChange);
  state._onVisChange = onVisChange;

  const origResize = resize;
  state.resize = () => {
    origResize();
    ensureRunning();
  };

  containerEl.innerHTML = '';
  containerEl.appendChild(host);
  syncViewerHardwareState(state, node, dev);
  state.resize();
  ensureRunning();

  return state;
}

function setLedGlow(mesh, active, hexColor = 0x22c55e, intensity = 1.6) {
  if (!mesh || !mesh.material) return;
  if (active) {
    mesh.material.color.setHex(hexColor);
    mesh.material.emissive.setHex(hexColor);
    mesh.material.emissiveIntensity = intensity;
  } else {
    mesh.material.color.setHex(0x334155);
    mesh.material.emissive.setHex(0x000000);
    mesh.material.emissiveIntensity = 0;
  }
}

function syncViewerHardwareState(state, node, dev) {
  if (!state || !node) return;
  state.node = node;
  state.dev = dev;
  const spec = state.spec || DEVICE_3D_SPECS[state.catalogKey || node.catalogKey];
  if (!spec) return;
  const links = (window.studioState && Array.isArray(window.studioState.links)) ? window.studioState.links : [];
  spec.sync(state.assembly, node, links, 0);
  if (typeof state.requestRender === 'function') state.requestRender(2);
}

function unmountSlot(slot = 1) {
  const s = Number(slot) === 2 ? 2 : 1;
  const existing = SLOT_VIEWERS.get(s);
  if (!existing) return;
  existing.disposed = true;
  if (existing.rafId) cancelAnimationFrame(existing.rafId);
  if (existing.resizeObserver) existing.resizeObserver.disconnect();
  if (existing._onVisChange) document.removeEventListener('visibilitychange', existing._onVisChange);
  try {
    existing.controls.dispose();
    existing.renderer.dispose();
  } catch (_) {}
  if (existing.host && existing.host.parentNode) {
    existing.host.parentNode.removeChild(existing.host);
  }
  SLOT_VIEWERS.delete(s);
}

let sharedThumbState = null;
const PALETTE_THUMB_CACHE = new Map();

function ensureSharedThumbRenderer() {
  if (sharedThumbState) return sharedThumbState;
  const width = 240;
  const height = 168;
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 30);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.25));
  const key = new THREE.DirectionalLight(0xfffbeb, 1.65);
  key.position.set(2.6, 4.2, 2.8);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xbae6fd, 0.78);
  fill.position.set(-2.8, 1.8, -2.2);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffffff, 0.55);
  rim.position.set(0.0, 1.6, -3.2);
  scene.add(rim);

  const assemblies = {};
  sharedThumbState = { width, height, renderer, scene, camera, assemblies };
  return sharedThumbState;
}

function renderThumbnailSnapshot(node, yawRad = 0, pitchRad = 0) {
  const st = ensureSharedThumbRenderer();
  const catalogKey = (node && node.catalogKey && DEVICE_3D_SPECS[node.catalogKey]) ? node.catalogKey : 'ax3000hv2';
  const spec = DEVICE_3D_SPECS[catalogKey];
  if (!spec) return null;
  let asm = st.assemblies[catalogKey];
  if (!asm) {
    asm = spec.build();
    asm.root.visible = false;
    st.scene.add(asm.root);
    st.assemblies[catalogKey] = asm;
  }

  Object.entries(st.assemblies).forEach(([k, a]) => {
    a.root.visible = k === catalogKey;
  });

  st.camera.position.set(...spec.thumbCamera.pos);
  st.camera.lookAt(...spec.thumbCamera.target);
  const links = (window.studioState && Array.isArray(window.studioState.links)) ? window.studioState.links : [];
  spec.sync(asm, node || { id: '', catalogKey, power: true }, links, 0);
  asm.root.rotation.y = yawRad;
  asm.root.rotation.x = pitchRad;
  st.renderer.render(st.scene, st.camera);
  return st.renderer.domElement;
}

function mountCanvasNodeThumb() {
  // Keep lightweight real-device <img> on 2D canvas nodes to avoid per-node WebGL redraws during drag/hover.
  return false;
}

function applyPaletteThumbs() {
  // Keep crisp real hardware <img> thumbnails on the bottom device shelf without eager 3D compilation.
}

function refreshCanvasNodes3D() {}

const VERTICAL_RJ45_MODELS = new Set(['ax3000c', 'be6500c', 'ont_be6500c', 'be12000', 'be15000']);

function resolveHardwarePortKey(catalogKey, portPlugs, portId) {
  if (!portPlugs || !portId) return null;
  if (portPlugs[portId]) return portId;
  const pid = String(portId);
  if (portPlugs[`${pid}_1GE`]) return `${pid}_1GE`;
  if (portPlugs[`${pid}_25GE`]) return `${pid}_25GE`;
  if (portPlugs[`${pid}_10GE`]) return `${pid}_10GE`;
  if (portPlugs[`${pid}_GPON`]) return `${pid}_GPON`;
  if (pid === 'LAN4_1GE' && portPlugs.LAN4_STB) return 'LAN4_STB';
  if (pid === 'STB' && portPlugs.LAN4_STB) return 'LAN4_STB';
  if (pid === 'WAN_25GE' && portPlugs.WAN_1GE) return 'WAN_1GE';
  if (pid === 'WAN_1GE' && portPlugs.WAN_25GE) return 'WAN_25GE';
  if (pid === 'WAN' && (portPlugs.WAN_25GE || portPlugs.WAN_1GE)) {
    return portPlugs.WAN_25GE ? 'WAN_25GE' : 'WAN_1GE';
  }
  if (pid === 'LAN1_25GE' && portPlugs.LAN1_1GE) return 'LAN1_1GE';
  if (pid === 'LAN1_1GE' && portPlugs.LAN1_25GE) return 'LAN1_25GE';
  if (pid === 'LAN1_10GE' && portPlugs.LAN1_25GE) return 'LAN1_25GE';
  if ((pid === 'LAN1' || pid === 'LAN1_1GE') && catalogKey === 'be15000' && portPlugs.LAN_1GE) {
    return 'LAN_1GE';
  }
  if ((pid === 'PON_GPON' || pid === 'PON_10G' || pid === 'PON') && (portPlugs.PON_10G || portPlugs.PON_GPON)) {
    return portPlugs.PON_10G ? 'PON_10G' : 'PON_GPON';
  }
  return null;
}

window.FtcMesh3D = {
  __real: true,
  supportsDevice(catalogKey) {
    return SUPPORTED_MODEL_KEYS.has(String(catalogKey || ''));
  },
  isDeviceLoaded(catalogKey) {
    return Boolean(DEVICE_3D_SPECS[String(catalogKey || '')]);
  },
  ensureDeviceSpec,
  ensureDevicesLoaded,
  createAssembly(catalogKey) {
    const spec = DEVICE_3D_SPECS[catalogKey];
    if (!spec) return null;
    return { assembly: spec.build(), spec };
  },
  syncAssembly(catalogKey, assembly, node, links = [], elapsedSec = 0, opts = null) {
    const spec = DEVICE_3D_SPECS[catalogKey];
    if (!spec || !assembly) return;
    spec.sync(assembly, node, links, elapsedSec);
    if (opts && opts.stageMode) {
      // In full 3D workbench mode, Stage 3D draws live animated RJ45/SC plugs & full grounded cables
      Object.values(assembly.portPlugs || {}).forEach((plug) => {
        if (plug) plug.visible = false;
      });
      // Hide built-in dipping DC cord tail so tabletop never gets pierced (keep barrel socket plug visible)
      if (assembly.powerCordPlug) {
        assembly.powerCordPlug.traverse((ch) => {
          if (ch.isMesh && ch.geometry && ch.geometry.type === 'TubeGeometry') {
            ch.visible = false;
          }
        });
      }
    }
  },
  getPortDescriptors(catalogKey, assembly, catalogPorts = []) {
    const out = { ports: {}, dcPower: null };
    if (!assembly || !assembly.portPlugs) return out;
    const isVertSlot = VERTICAL_RJ45_MODELS.has(catalogKey);

    if (assembly.powerCordPlug) {
      out.dcPower = {
        localPos: assembly.powerCordPlug.position.clone(),
        normal: new THREE.Vector3(0, 0, -1),
      };
    }

    const keysToMap = Array.isArray(catalogPorts) && catalogPorts.length
      ? catalogPorts.map((p) => p.id)
      : Object.keys(assembly.portPlugs);

    const mappedHwKeys = new Set();
    const addEntry = (id, hwKey) => {
      const plug = assembly.portPlugs[hwKey];
      if (!plug) return;
      mappedHwKeys.add(hwKey);
      const isFiber = id.includes('PON') || hwKey.includes('PON');
      const isHv2Pon = catalogKey === 'ax3000hv2' && hwKey === 'PON_GPON';
      const isGzPon = (catalogKey === 'ax3000gz' || catalogKey === 'ax3000gz_v2' || catalogKey === 'ax3000gzv3') && hwKey === 'PON_GPON';
      let channelExit = null;
      if (isHv2Pon) {
        channelExit = [
          new THREE.Vector3(0.45, 0.014, 0.375),
          new THREE.Vector3(0.59, 0.014, -0.15),
          new THREE.Vector3(0.59, 0.018, -0.78),
        ];
      } else if (isGzPon) {
        channelExit = [
          new THREE.Vector3(plug.position.x, 0.016, catalogKey === 'ax3000gz_v2' ? -0.74 : -0.70),
        ];
      }
      out.ports[id] = {
        portId: id,
        hwKey,
        localPos: plug.position.clone(),
        normal: isHv2Pon ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, -1),
        roll: (!isFiber && isVertSlot) ? Math.PI / 2 : 0,
        kind: isFiber ? 'fiber' : 'eth',
        channelExit,
      };
    };

    keysToMap.forEach((pid) => {
      if (String(pid).toUpperCase().includes('WIFI')) return;
      const hwKey = resolveHardwarePortKey(catalogKey, assembly.portPlugs, pid);
      if (hwKey) addEntry(pid, hwKey);
    });

    Object.keys(assembly.portPlugs).forEach((hwKey) => {
      if (!mappedHwKeys.has(hwKey) && !out.ports[hwKey]) {
        addEntry(hwKey, hwKey);
      }
    });

    return out;
  },
  render(containerEl, node, dev, slot = 1) {
    const catalogKey = (dev && dev.key) || (node && node.catalogKey);
    if (!containerEl || !node || !dev || !SUPPORTED_MODEL_KEYS.has(catalogKey)) return false;
    const s = Number(slot) === 2 ? 2 : 1;
    if (!DEVICE_3D_SPECS[catalogKey]) {
      containerEl.innerHTML =
        '<div class="hv2-3d-host" style="position:relative;width:100%;height:100%;min-height:320px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 48%,#1a2842 0%,#0d1526 62%,#070b14 100%);color:#94a3b8;font-size:12px;font-weight:700;">⏳ Đang nạp mô hình 3D...</div>';
      ensureDeviceSpec(catalogKey).then((spec) => {
        if (!spec || !containerEl.isConnected) return;
        window.FtcMesh3D.render(containerEl, node, dev, s);
      });
      return true;
    }
    const existing = SLOT_VIEWERS.get(s);
    if (existing && existing.catalogKey === catalogKey && existing.host && existing.host.parentNode === containerEl) {
      syncViewerHardwareState(existing, node, dev);
      existing.resize();
      return true;
    }
    unmountSlot(s);
    try {
      const created = createSlotViewer(containerEl, node, dev, s);
      SLOT_VIEWERS.set(s, created);
      return true;
    } catch (err) {
      console.warn('[FtcMesh3D] WebGL init failed, falling back to 2D SVG:', err);
      return false;
    }
  },
  mountCanvasNodeThumb,
  refreshCanvasNodes3D,
  applyPaletteThumbs,
  sync(node, dev, slot = 1) {
    const s = Number(slot) === 2 ? 2 : 1;
    const existing = SLOT_VIEWERS.get(s);
    if (existing) syncViewerHardwareState(existing, node, dev);
  },
  resize(slot = 1) {
    const s = Number(slot) === 2 ? 2 : 1;
    const existing = SLOT_VIEWERS.get(s);
    if (existing) existing.resize();
  },
  pause(slot = 1, paused = true) {
    if (slot === 'all') {
      SLOT_VIEWERS.forEach((v) => v && typeof v.setPaused === 'function' && v.setPaused(paused));
      return;
    }
    const s = Number(slot) === 2 ? 2 : 1;
    const existing = SLOT_VIEWERS.get(s);
    if (existing && typeof existing.setPaused === 'function') {
      existing.setPaused(paused);
    }
  },
  zoom(delta, slot = 1) {
    const s = Number(slot) === 2 ? 2 : 1;
    const existing = SLOT_VIEWERS.get(s);
    if (!existing) return false;
    const dir = new THREE.Vector3().subVectors(existing.camera.position, existing.controls.target);
    const dist = dir.length();
    const nextDist = Math.max(1.45, Math.min(5.4, dist * (delta > 0 ? 0.85 : 1.18)));
    dir.setLength(nextDist);
    existing.camera.position.copy(existing.controls.target).add(dir);
    existing.controls.update();
    if (typeof existing.requestRender === 'function') existing.requestRender(4);
    return true;
  },
  unmount(slot = 1) {
    if (slot === 'all') {
      unmountSlot(1);
      unmountSlot(2);
      return;
    }
    unmountSlot(slot);
  },
};
