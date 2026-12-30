import * as THREE from 'three';

/**
 * Interactive 3D Hardware Model for FPT ONT AX3000GZ V3 (Wi-Fi 6 GPON ONT).
 * Modeled from 4 multi-angle physical reference photos:
 * - Matte bright-white rounded desktop chassis with front wrap-around 5-rib skirt
 *   and distinctive diagonal side-flank louver vents + upper perimeter micro-vents
 * - Top dome: centered gray italic "FPT" mark, rear-right Hi FPT QR + 1900 6600 legend,
 *   and front 8+2 status LED bar (Power, PON, LOS, Internet, LAN1, LAN2, LAN3, STB | Wi-Fi, WPS)
 * - Twin stepped-cylinder side-mounted flat-blade antennas with pivot pin recess
 * - Rear I/O left-to-right: PON bottom notch, Reset pinhole, 4 yellow RJ45 ports
 *   (STB, LAN3, LAN2, LAN1), 12V Power barrel jack, red On/Off push button,
 *   plus under-chassis green SC/APC GPON optical pocket.
 */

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
    depth: height,
    bevelEnabled: true,
    bevelSegments: smoothness,
    steps: 1,
    bevelSize: 0.036,
    bevelThickness: 0.036,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

function drawQrMatrix(ctx, x, y, size) {
  ctx.fillStyle = '#0f172a';
  const cells = 11;
  const cs = size / cells;
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const inFinderTL = r < 3 && c < 3;
      const inFinderTR = r < 3 && c >= cells - 3;
      const inFinderBL = r >= cells - 3 && c < 3;
      const hash = ((r * 17 + c * 31 + 7) % 5) < 2;
      if (inFinderTL || inFinderTR || inFinderBL || hash) {
        ctx.fillRect(x + c * cs, y + r * cs, cs * 0.88, cs * 0.88);
      }
    }
  }
}

function createAx3000gzV3TopTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');

  // Matte pure white top plate
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 1024, 720);

  const grad = ctx.createRadialGradient(512, 340, 100, 512, 360, 580);
  grad.addColorStop(0, 'rgba(255,255,255,0.48)');
  grad.addColorStop(1, 'rgba(226,232,240,0.34)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 720);

  // Front molded seam crease across width (matching Photos 1, 3, 4)
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.65)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(42, 608);
  ctx.lineTo(982, 608);
  ctx.stroke();

  // Centered italic bold dark-gray "FPT" mark (matching Photos 1, 3, 4)
  ctx.save();
  ctx.fillStyle = '#475569';
  ctx.font = 'italic 900 44px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FPT', 512, 336);
  ctx.restore();

  // Rear-right Hi FPT QR + 1900 6600 support block (matching Photos 1 & 4!)
  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = '#334155';
  ctx.font = '600 13px "Segoe UI", Arial, sans-serif';
  ctx.fillText('Quét mã QR tải Hi FPT', 844, 118);
  ctx.fillText('để được phục vụ 24/7', 844, 136);
  ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText('📞 1900 6600    🌐 www.fpt.vn', 844, 158);
  drawQrMatrix(ctx, 858, 100, 68);
  ctx.restore();

  // 8+2 Front LED Legend Row (matching Photos 1 & 4 spacing!)
  const ledLabels = [
    { cx: 112, label: 'Power' },
    { cx: 178, label: 'PON' },
    { cx: 244, label: 'LOS' },
    { cx: 314, label: 'Internet' },
    { cx: 386, label: 'LAN1' },
    { cx: 454, label: 'LAN2' },
    { cx: 522, label: 'LAN3' },
    { cx: 590, label: 'STB' },
    { cx: 742, label: 'Wi-Fi' },
    { cx: 818, label: 'WPS' },
  ];

  ctx.textAlign = 'center';
  ledLabels.forEach((it) => {
    ctx.fillStyle = '#334155';
    ctx.font = '600 16px "Segoe UI", Arial, sans-serif';
    ctx.fillText(it.label, it.cx, 586);

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(it.cx, 628, 5, 0, Math.PI * 2);
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createAx3000gzV3RearTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 200;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 1024, 200);

  // Upper rear horizontal row of vertical thermal louvers (Photo 2)
  ctx.fillStyle = '#1e293b';
  for (let vx = 82; vx <= 942; vx += 23) {
    ctx.beginPath();
    ctx.roundRect(vx - 5, 16, 10, 22, 3);
    ctx.fill();
  }

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(36, 46, 952, 2);

  // Silkscreen port labels matching Photo 2 left-to-right:
  // PON (bottom left) | Reset | STB LAN3 LAN2 LAN1 | Power | On/Off
  ctx.fillStyle = '#334155';
  ctx.font = '700 18px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Reset', 214, 78);
  ctx.fillText('STB', 320, 74);
  ctx.fillText('LAN3', 410, 74);
  ctx.fillText('LAN2', 500, 74);
  ctx.fillText('LAN1', 590, 74);
  ctx.fillText('Power', 782, 74);
  ctx.fillText('On/Off', 862, 74);

  // Bottom-left "PON" optical exit notch & text (Photo 2 left bottom corner!)
  ctx.fillStyle = '#1e293b';
  ctx.font = '800 16px "Segoe UI", Arial, sans-serif';
  ctx.fillText('PON', 112, 174);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(94, 182, 36, 18);

  // Reset pinhole recess
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(214, 122, 6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createAx3000gzV3SideTexture(mirrorX = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 180;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 768, 180);

  if (mirrorX) {
    ctx.translate(768, 0);
    ctx.scale(-1, 1);
  }

  // Upper perimeter vertical vent slots (Photo 3 top side bevel)
  ctx.fillStyle = '#1e293b';
  for (let vx = 42; vx <= 726; vx += 24) {
    ctx.beginPath();
    ctx.roundRect(vx - 5, 14, 10, 18, 2);
    ctx.fill();
  }

  // Diagonal slanted louver gills along rear side half (Photo 3 center-left!)
  ctx.save();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const sx = 92 + i * 38;
    ctx.beginPath();
    ctx.moveTo(sx, 146);
    ctx.lineTo(sx + 32, 66);
    ctx.stroke();
  }
  ctx.restore();

  // Horizontal front cooling ribs along front corner transition (Photo 3 right half!)
  ctx.fillStyle = '#d1d5db';
  for (let r = 0; r < 5; r++) {
    ctx.fillRect(465, 76 + r * 17, 275, 7);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createAx3000gzV3BottomTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, 1024, 720);

  // Louver cooling slots
  ctx.fillStyle = '#475569';
  for (let gx = 80; gx <= 920; gx += 28) {
    for (let gy = 85; gy <= 610; gy += 38) {
      if (gx >= 310 && gx <= 720 && gy >= 205 && gy <= 515) continue;
      if (gx >= 55 && gx <= 215 && gy <= 360) continue; // PON pocket left rear
      ctx.beginPath();
      ctx.roundRect(gx, gy, 14, 24, 3);
      ctx.fill();
    }
  }

  // Left-rear recessed GPON optical channel (aligns with rear PON notch at cx=112!)
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.roundRect(62, 16, 145, 330, 16);
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(94, 0, 36, 220);

  // Spec Sticker rotated 180 deg so text reads upright on Bottom Camera preset
  ctx.save();
  ctx.translate(512, 360);
  ctx.rotate(Math.PI);
  ctx.translate(-512, -360);

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(310, 210, 410, 298, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f97316';
  ctx.font = 'italic 900 24px "Segoe UI", Arial, sans-serif';
  ctx.fillText('FPT Telecom', 336, 250);

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 20px "Segoe UI", Arial, sans-serif';
  ctx.fillText('Model: AX3000GZ V3 (Wi-Fi 6 ONT)', 336, 286);
  ctx.fillStyle = '#475569';
  ctx.font = '600 15px "JetBrains Mono", monospace';
  ctx.fillText('GPON ONT • EasyMesh Ready', 336, 316);
  ctx.fillText('Input: 12V === 1.5A', 336, 342);
  ctx.fillText('WebGUI: http://192.168.1.1', 336, 368);
  ctx.fillText('SSID: FPT Telecom-AX3000GZV3', 336, 394);

  ctx.fillStyle = '#0f172a';
  for (let bx = 336; bx < 595; bx += 7) {
    const bw = ((bx * 19) % 4) + 1.5;
    ctx.fillRect(bx, 422, bw, 48);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createV3BladeAntenna(bodyMat, grooveMat, length = 1.28) {
  const pivot = new THREE.Group();

  // Swivel knuckle boss with small recessed pin detail (matching Photo 1, 2, 3, 4)
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.052, 16), bodyMat);
  collar.rotation.x = Math.PI / 2;
  pivot.add(collar);

  const pinRecess = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.058, 12), grooveMat);
  pinRecess.rotation.x = Math.PI / 2;
  pivot.add(pinRecess);

  // Tapered paddle with slightly rounded bottom hinge lobe + chiseled tip
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.048, -0.02);
  bladeShape.lineTo(0.048, -0.02);
  bladeShape.lineTo(0.038, length - 0.04);
  bladeShape.lineTo(-0.018, length);
  bladeShape.lineTo(-0.040, length - 0.025);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.007,
    bevelThickness: 0.007,
  });
  bladeGeo.translate(0, 0, -0.021);

  const blade = new THREE.Mesh(bladeGeo, bodyMat);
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

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.068, 0.105), plugMat);
  head.position.z = -0.02;
  grp.add(head);

  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.064, 0.125), bootMat);
  boot.position.z = -0.125;
  boot.castShadow = true;
  grp.add(boot);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.18),
    new THREE.Vector3(0, -0.02, -0.32),
    new THREE.Vector3(0, -0.10, -0.46),
  ]);
  const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.020, 8, false), cableMat);
  cable.castShadow = true;
  grp.add(cable);
  return grp;
}

function createScApcFiberPlugMesh() {
  const grp = new THREE.Group();
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.35, metalness: 0.1 });
  const fiberMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.044, 0.12), greenMat);
  body.position.z = 0.04;
  grp.add(body);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.004, -0.02),
    new THREE.Vector3(0, -0.008, -0.24),
    new THREE.Vector3(0, -0.008, -0.52),
    new THREE.Vector3(0.04, 0.01, -0.78),
  ]);
  const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.013, 8, false), fiberMat);
  grp.add(cable);
  return grp;
}

function createDcPowerCord() {
  const grp = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.14, 16), darkMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = -0.07;
  grp.add(barrel);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.14),
    new THREE.Vector3(0, -0.02, -0.28),
    new THREE.Vector3(0, -0.09, -0.42),
  ]);
  const cord = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.016, 8, false), darkMat);
  grp.add(cord);
  return grp;
}

export function buildAx3000gzV3Assembly() {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.40, metalness: 0.04 });
  const lowerTrimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.58, metalness: 0.03 });
  const ribGrooveMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.65, metalness: 0.02 });
  const darkPlasticMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.50, metalness: 0.15 });
  const yellowPortMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.36, metalness: 0.08 });
  const goldPinMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.25, metalness: 0.85 });
  const redBtnMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.34, metalness: 0.12 });
  const greenPonMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.38, metalness: 0.12 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.30, metalness: 0.72 });

  // 1. Wide Desktop Chassis Body (width: 1.96, height: 0.27, depth: 1.34)
  const hull = new THREE.Mesh(createRoundedBoxGeometry(1.88, 0.18, 1.26, 0.14, 6), bodyMat);
  hull.position.y = 0.168;
  hull.castShadow = true;
  hull.receiveShadow = true;
  root.add(hull);

  // Lower skirt raised neatly above y=0.025 so underside baseplate & PON pocket remain unobstructed
  const lowerSkirt = new THREE.Mesh(createRoundedBoxGeometry(1.80, 0.042, 1.18, 0.12, 4), lowerTrimMat);
  lowerSkirt.position.y = 0.070;
  lowerSkirt.castShadow = true;
  lowerSkirt.receiveShadow = true;
  root.add(lowerSkirt);

  // 5 Horizontal Front Cooling Ribs along front bevel face (matching Photos 1 & 3)
  for (let rIdx = 0; rIdx < 5; rIdx++) {
    const ry = 0.075 + rIdx * 0.024;
    const frontRib = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.011, 0.014), ribGrooveMat);
    frontRib.position.set(0, ry, 0.666);
    root.add(frontRib);
  }

  // Signature Side Louver Panels (+X right side and -X left side matching Photo 3 diagonal vents!)
  const sideH = 0.20;
  const sideD = 1.06;
  const rightSidePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(sideD, sideH),
    new THREE.MeshStandardMaterial({ map: createAx3000gzV3SideTexture(false), roughness: 0.45 })
  );
  rightSidePlane.rotation.y = Math.PI / 2;
  rightSidePlane.position.set(0.978, 0.145, 0);
  root.add(rightSidePlane);

  const leftSidePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(sideD, sideH),
    new THREE.MeshStandardMaterial({ map: createAx3000gzV3SideTexture(true), roughness: 0.45 })
  );
  leftSidePlane.rotation.y = -Math.PI / 2;
  leftSidePlane.position.set(-0.978, 0.145, 0);
  root.add(leftSidePlane);

  // Corner rubber feet
  const footGeo = new THREE.CylinderGeometry(0.045, 0.048, 0.022, 16);
  const footMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85 });
  [
    [-0.78, 0.48],
    [0.78, 0.48],
    [-0.78, -0.48],
    [0.78, -0.48],
  ].forEach(([fx, fz]) => {
    const foot = new THREE.Mesh(footGeo, footMat);
    foot.position.set(fx, 0.011, fz);
    root.add(foot);
  });

  // 2. Top & Bottom Plates
  const topW = 1.80;
  const topD = 1.18;
  const topPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(topW, topD),
    new THREE.MeshStandardMaterial({ map: createAx3000gzV3TopTexture(), roughness: 0.42, metalness: 0.02 })
  );
  topPlane.rotation.x = -Math.PI / 2;
  topPlane.position.y = 0.296;
  topPlane.receiveShadow = true;
  root.add(topPlane);

  const botPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(topW, topD),
    new THREE.MeshStandardMaterial({ map: createAx3000gzV3BottomTexture(), roughness: 0.65, metalness: 0.02 })
  );
  botPlane.rotation.x = Math.PI / 2;
  botPlane.position.y = 0.011;
  root.add(botPlane);

  // 3. Top Front Live Pinpoint Status LEDs (8+2 grouping matching Photo 1 & 4)
  const ledSpec = [
    { key: 'power', cx: 112 },
    { key: 'pon', cx: 178 },
    { key: 'los', cx: 244 },
    { key: 'inet', cx: 314 },
    { key: 'LAN1', cx: 386 },
    { key: 'LAN2', cx: 454 },
    { key: 'LAN3', cx: 522 },
    { key: 'LAN4', cx: 590 },
    { key: 'wifi', cx: 742 },
    { key: 'wps', cx: 818 },
  ];
  const leds = {};
  const ledGeo = new THREE.CylinderGeometry(0.010, 0.010, 0.008, 12);
  const ledZ = (628 / 720 - 0.5) * topD;
  ledSpec.forEach((ls) => {
    const lx = (ls.cx / 1024 - 0.5) * topW;
    const mat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const dot = new THREE.Mesh(ledGeo, mat);
    dot.position.set(lx, 0.298, ledZ);
    root.add(dot);
    leds[ls.key] = dot;
  });

  // 4. Rear I/O Panel (Photo 2 left-to-right: PON bottom left, Reset, STB LAN3 LAN2 LAN1, Power, On/Off)
  const rearW = 1.84;
  const rearH = 0.21;
  const rearZ = -0.668;
  const cxToWorldX = (cx) => (0.5 - cx / 1024) * rearW;

  const rearPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(rearW, rearH),
    new THREE.MeshStandardMaterial({ map: createAx3000gzV3RearTexture(), roughness: 0.45 })
  );
  rearPlane.rotation.y = Math.PI;
  rearPlane.position.set(0, 0.145, rearZ);
  root.add(rearPlane);

  // 4a. Yellow 4-Port RJ45 Block: STB (320), LAN3 (410), LAN2 (500), LAN1 (590)
  const bankLeftX = cxToWorldX(276);
  const bankRightX = cxToWorldX(634);
  const bankCenterX = (bankLeftX + bankRightX) / 2;
  const bankWidth = Math.abs(bankLeftX - bankRightX);

  const rj45Bank = new THREE.Mesh(new THREE.BoxGeometry(bankWidth, 0.114, 0.030), yellowPortMat);
  rj45Bank.position.set(bankCenterX, 0.125, rearZ - 0.004);
  rj45Bank.castShadow = true;
  root.add(rj45Bank);

  const portDefs = [
    { portId: 'LAN4', label: 'Cổng STB / LAN 4 (1GE)', cx: 320, color: 0x0ea5e9 },
    { portId: 'LAN3', label: 'Cổng LAN 3 (1GE)', cx: 410, color: 0x38bdf8 },
    { portId: 'LAN2', label: 'Cổng LAN 2 (1GE)', cx: 500, color: 0x2563eb },
    { portId: 'LAN1', label: 'Cổng LAN 1 (1GE)', cx: 590, color: 0x10b981 },
  ];

  const portPlugs = {};
  const portRearLeds = {};

  portDefs.forEach((pd) => {
    const px = cxToWorldX(pd.cx);
    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.094, 0.078, 0.034),
      new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.85 })
    );
    cavity.position.set(px, 0.123, rearZ - 0.008);
    cavity.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    root.add(cavity);

    for (let pinIdx = -3; pinIdx <= 3; pinIdx++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.015, 0.020), goldPinMat);
      pin.position.set(px + pinIdx * 0.010, 0.149, rearZ - 0.004);
      root.add(pin);
    }

    const rLedMat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const rLed = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.009, 0.012), rLedMat);
    rLed.position.set(px + 0.036, 0.168, rearZ - 0.018);
    root.add(rLed);
    portRearLeds[pd.portId] = rLed;

    const plug = createRj45PlugMesh(pd.color);
    plug.position.set(px, 0.123, rearZ - 0.016);
    plug.visible = false;
    plug.traverse((ch) => {
      ch.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    });
    root.add(plug);
    portPlugs[pd.portId] = plug;
  });

  // 4b. 12V DC Power Jack (cx = 782)
  const pwrX = cxToWorldX(782);
  const pwrHousing = new THREE.Mesh(new THREE.BoxGeometry(0.096, 0.096, 0.024), darkPlasticMat);
  pwrHousing.position.set(pwrX, 0.126, rearZ - 0.004);
  pwrHousing.userData = { interactiveType: 'power_switch', label: 'Nguồn DC 12V — Click để Bật/Tắt' };
  root.add(pwrHousing);

  const pwrHole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 0.028, 16),
    new THREE.MeshStandardMaterial({ color: 0x04060a, roughness: 0.9 })
  );
  pwrHole.rotation.x = Math.PI / 2;
  pwrHole.position.set(pwrX, 0.126, rearZ - 0.007);
  root.add(pwrHole);

  const pwrPin = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.030, 12), metalMat);
  pwrPin.rotation.x = Math.PI / 2;
  pwrPin.position.set(pwrX, 0.126, rearZ - 0.008);
  root.add(pwrPin);

  const powerCordPlug = createDcPowerCord();
  powerCordPlug.position.set(pwrX, 0.126, rearZ - 0.014);
  root.add(powerCordPlug);

  // 4c. Crimson On/Off Push Button (cx = 862)
  const onOffX = cxToWorldX(862);
  const onOffCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.016, 18), lowerTrimMat);
  onOffCollar.rotation.x = Math.PI / 2;
  onOffCollar.position.set(onOffX, 0.126, rearZ - 0.004);
  root.add(onOffCollar);

  const onOffPlunger = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.040, 18), redBtnMat);
  onOffPlunger.rotation.x = Math.PI / 2;
  onOffPlunger.position.set(onOffX, 0.126, rearZ - 0.018);
  onOffPlunger.castShadow = true;
  onOffPlunger.userData = { interactiveType: 'power_switch', label: 'Nút nguồn On/Off (Đỏ) — Click để Bật/Tắt' };
  root.add(onOffPlunger);

  // 4d. Underside Recessed Green SC/APC GPON Port aligned with far-left PON notch (cx = 112)
  const ponX = cxToWorldX(112);
  const ponY = 0.009;
  const ponZ = -0.34;
  const ponHousing = new THREE.Mesh(new THREE.BoxGeometry(0.090, 0.030, 0.112), darkPlasticMat);
  ponHousing.position.set(ponX, ponY, ponZ);
  ponHousing.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC — Khoang đáy)' };
  root.add(ponHousing);

  const ponSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.024, 0.116), greenPonMat);
  ponSleeve.position.set(ponX, ponY, ponZ - 0.006);
  ponSleeve.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC — Khoang đáy)' };
  root.add(ponSleeve);

  const ponCavity = new THREE.Mesh(
    new THREE.BoxGeometry(0.048, 0.018, 0.120),
    new THREE.MeshStandardMaterial({ color: 0x022c22, roughness: 0.85 })
  );
  ponCavity.position.set(ponX, ponY, ponZ - 0.010);
  ponCavity.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC — Khoang đáy)' };
  root.add(ponCavity);

  const ponPlug = createScApcFiberPlugMesh();
  ponPlug.position.set(ponX, ponY, ponZ - 0.044);
  ponPlug.visible = false;
  ponPlug.traverse((ch) => {
    ch.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC)' };
  });
  root.add(ponPlug);
  portPlugs.PON_GPON = ponPlug;

  // 5. Twin Stepped-Cylinder Side-Mounted Blade Antennas (matching Photos 1, 2, 3, 4)
  const makeSideAnt = (sideSign) => {
    const mount = new THREE.Group();
    mount.position.set(sideSign * 0.99, 0.155, -0.34);

    // Inner wide flange ring + narrow neck bushing sticking cleanly out of side chassis
    const innerRing = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.046, 0.030, 16), bodyMat);
    innerRing.rotation.z = Math.PI / 2;
    innerRing.position.x = -sideSign * 0.008;
    mount.add(innerRing);

    const neckBushing = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.030, 0.068, 14), bodyMat);
    neckBushing.rotation.z = Math.PI / 2;
    neckBushing.position.x = sideSign * 0.022;
    mount.add(neckBushing);

    const bladePivot = new THREE.Group();
    bladePivot.position.x = sideSign * 0.065;
    const innerBlade = createV3BladeAntenna(bodyMat, ribGrooveMat, 1.28);
    innerBlade.rotation.y = sideSign > 0 ? -Math.PI / 2 : Math.PI / 2;
    bladePivot.add(innerBlade);
    // Default V-pose matching Photo 1!
    bladePivot.rotation.z = -sideSign * 0.22;
    bladePivot.rotation.x = -0.05;
    mount.add(bladePivot);

    root.add(mount);
    return bladePivot;
  };

  const antLeft = makeSideAnt(-1);
  const antRight = makeSideAnt(1);

  return {
    root,
    leds,
    onOffPlunger,
    powerCordPlug,
    portPlugs,
    portRearLeds,
    antLeft,
    antRight,
  };
}

export function getAx3000gzV3CameraPreset(presetName) {
  switch (presetName) {
    case 'front':
      return { pos: [0.0, 1.15, 3.55], target: [0, 0.64, -0.06] };
    case 'rear':
      return { pos: [0.0, 0.85, -3.50], target: [0, 0.58, -0.08] };
    case 'side':
      return { pos: [3.65, 0.95, 0.15], target: [0, 0.62, -0.10] };
    case 'bottom':
      return { pos: [0.0, -3.10, -0.35], target: [0, 0.05, -0.08] };
    case 'iso':
    default:
      return { pos: [2.10, 1.58, 2.85], target: [0, 0.64, -0.06] };
  }
}

export const AX3000GZV3_PRESET_BUTTONS = [
  { cam: 'iso', icon: '🧊', label: '3D', title: 'Góc nghiêng 3D' },
  { cam: 'front', icon: '👁️', label: 'Mặt Trước', title: 'Mặt trước (FPT, Mã QR Hi FPT & 10 LED)' },
  { cam: 'rear', icon: '🔌', label: 'Mặt Sau', title: 'Mặt sau (PON, Reset, STB, LAN1-3, Power & On/Off)' },
  { cam: 'side', icon: '🌬️', label: 'Mặt Hông', title: 'Mặt hông (Khe tản nhiệt xéo & Khớp ăng-ten)' },
  { cam: 'bottom', icon: '🔆', label: 'Đáy PON', title: 'Mặt đáy (Cổng quang PON GPON & Tem AX3000GZ V3)' },
  { action: 'antennas', icon: '📡', label: 'Ăng-ten', title: 'Đổi góc chữ V / Dựng thẳng 2 ăng-ten' },
];

export const AX3000GZV3_THUMB_CAMERA = {
  pos: [1.90, 1.44, 2.50],
  target: [0, 0.60, -0.06],
};

export function animateAx3000gzV3Antennas(assembly, antennaMode, dt) {
  if (!assembly || !assembly.antLeft || !assembly.antRight) return;
  const k = Math.min(1, dt * 8);
  const upright = antennaMode === 'upright' || antennaMode === 'folded';

  const targetLeftZ = upright ? 0.03 : 0.22;
  const targetRightZ = upright ? -0.03 : -0.22;

  assembly.antLeft.rotation.z += (targetLeftZ - assembly.antLeft.rotation.z) * k;
  assembly.antRight.rotation.z += (targetRightZ - assembly.antRight.rotation.z) * k;
}

function setLedColor(mesh, active, hexColor = 0x22c55e, intensity = 1.6) {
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

export function syncAx3000gzV3State(assembly, node, links, elapsedSec = 0) {
  if (!assembly || !node) return;
  const isPwr = Boolean(node.power);
  const { leds, onOffPlunger, powerCordPlug, portPlugs, portRearLeds } = assembly;

  if (onOffPlunger) {
    onOffPlunger.position.z = isPwr ? -0.678 : -0.690;
  }
  if (powerCordPlug) {
    powerCordPlug.visible = isPwr;
  }

  const rawConnected = new Set();
  (links || []).forEach((l) => {
    if (l.srcId === node.id && l.srcPort) rawConnected.add(l.srcPort);
    if (l.tgtId === node.id && l.tgtPort) rawConnected.add(l.tgtPort);
  });

  const isPortPlugged = (portId) => {
    if (rawConnected.has(portId)) return true;
    if (portId === 'LAN4') return rawConnected.has('STB') || rawConnected.has('LAN4_STB') || rawConnected.has('LAN4_1GE');
    if (portId === 'PON_GPON') return rawConnected.has('PON');
    return rawConnected.has(`${portId}_1GE`);
  };

  Object.entries(portPlugs || {}).forEach(([portId, plug]) => {
    const isPlugged = isPortPlugged(portId);
    plug.visible = isPlugged;
    setLedColor(leds[portId], isPwr && isPlugged, 0x22c55e, 1.5);
    setLedColor(portRearLeds[portId], isPwr && isPlugged, 0x22c55e, 1.8);
  });

  const ponPlugged = isPortPlugged('PON_GPON');
  setLedColor(leds.power, isPwr, 0x22c55e, 1.7);
  setLedColor(leds.pon, isPwr && ponPlugged, 0x22c55e, 1.5);
  setLedColor(leds.los, isPwr && !ponPlugged, 0xef4444, 1.4);
  setLedColor(leds.inet, isPwr && ponPlugged, 0x22c55e, 1.5);
  setLedColor(leds.wifi, isPwr, 0x22c55e, 1.4);
  if (leds.wps) {
    if (isPwr && node.wpsActive) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 10);
      leds.wps.material.color.setHex(0x38bdf8);
      leds.wps.material.emissive.setHex(0x0ea5e9);
      leds.wps.material.emissiveIntensity = 0.8 + pulse * 1.4;
    } else {
      setLedColor(leds.wps, false);
    }
  }
}
