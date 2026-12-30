import * as THREE from 'three';

/**
 * Interactive 3D Hardware Model for FPT ONT AX3000GZ (Wi-Fi 6 GPON ONT).
 * Modeled from physical unit reference photos:
 * - Smooth matte bright-white beveled desktop body with dark lower thermal vent rim
 * - Top face (front): tricolor FPT logo + "hotline 1900 6600" + 12 status LEDs
 *   (Power, PON, LOS, Internet, LAN1, LAN2, LAN3, STB | 2.4G, 5G, WPS, USB)
 * - 4 articulated flat-blade tapered antennas (2 side-flank + 2 rear-corner) supporting
 *   upright pose (Photo 1) and spread tabletop pose (Photo 2)
 * - Rear I/O panel (left-to-right facing rear): USB, Reset pinhole,
 *   4-port yellow RJ45 block (STB, LAN3, LAN2, LAN1), 12V Power jack, red On/Off push button,
 *   plus bottom "PON" optical exit notch leading to under-chassis green SC/APC port.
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

function drawRoundedPill(ctx, x, y, w, h, r, skew = 0) {
  ctx.save();
  ctx.translate(x, y);
  if (skew) ctx.transform(1, 0, skew, 1, 0, 0);
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, r);
  ctx.fill();
  ctx.restore();
}

function createAx3000gzTopTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 680;
  const ctx = canvas.getContext('2d');

  // Clean smooth matte white top shell (matching Photo 2)
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 1024, 680);

  const subtleGrad = ctx.createRadialGradient(512, 320, 120, 512, 340, 580);
  subtleGrad.addColorStop(0, 'rgba(255,255,255,0.45)');
  subtleGrad.addColorStop(1, 'rgba(226,232,240,0.35)');
  ctx.fillStyle = subtleGrad;
  ctx.fillRect(0, 0, 1024, 680);

  // Faint molded front bevel seam line near LED strip
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(42, 540);
  ctx.lineTo(982, 540);
  ctx.stroke();

  // Front-left Iconic Tricolor FPT Logo (Orange, Green, Cobalt Blue blocks with white letters)
  const drawFptTriColorLogo = (lx, ly) => {
    ctx.fillStyle = '#f97316';
    drawRoundedPill(ctx, lx, ly, 42, 36, 6, -0.18);
    ctx.fillStyle = '#16a34a';
    drawRoundedPill(ctx, lx + 46, ly, 42, 36, 6, -0.18);
    ctx.fillStyle = '#1d4ed8';
    drawRoundedPill(ctx, lx + 92, ly, 42, 36, 6, -0.18);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 900 24px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('F', lx + 18, ly + 19);
    ctx.fillText('P', lx + 64, ly + 19);
    ctx.fillText('T', lx + 110, ly + 19);

    ctx.fillStyle = '#f97316';
    ctx.font = '700 13px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Telecom', lx + 42, ly + 47);
  };
  drawFptTriColorLogo(82, 510);

  // Front-right "hotline 1900 6600" emblem (matching Photo 2)
  ctx.save();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(686, 542, 17, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#64748b';
  ctx.font = '700 15px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('📞', 686, 548);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 14px "Segoe UI", Arial, sans-serif';
  ctx.fillText('hotline', 712, 532);
  ctx.fillStyle = '#64748b';
  ctx.font = '800 23px "Segoe UI", Arial, sans-serif';
  ctx.fillText('1900 6600', 710, 556);
  ctx.restore();

  // 12 Front Status LED Silkscreen Labels (Left 8: Power..STB | Right 4: 2.4G..USB)
  const ledLabels = [
    { x: 100, name: 'Power' },
    { x: 146, name: 'PON' },
    { x: 192, name: 'LOS' },
    { x: 242, name: 'Internet' },
    { x: 294, name: 'LAN1' },
    { x: 342, name: 'LAN2' },
    { x: 390, name: 'LAN3' },
    { x: 438, name: 'STB' },
    { x: 658, name: '2.4G' },
    { x: 706, name: '5G' },
    { x: 754, name: 'WPS' },
    { x: 802, name: 'USB' },
  ];

  ctx.textAlign = 'center';
  ledLabels.forEach((it) => {
    ctx.fillStyle = '#475569';
    ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
    ctx.fillText(it.name, it.x, 608);

    // Subtle dark micro pinhole bezel
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(it.x - 7, 620, 14, 6, 2);
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createAx3000gzRearTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 180;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 1024, 180);

  // Subtle top bevel shadow line
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 0, 1024, 8);

  // Silkscreen port labels matching Photo 1 left-to-right: USB | Reset | STB LAN3 LAN2 LAN1 | Power | On/Off / PON
  ctx.fillStyle = '#334155';
  ctx.font = '700 18px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('USB', 168, 42);
  ctx.fillText('Reset', 230, 42);
  ctx.fillText('STB', 406, 42);
  ctx.fillText('LAN3', 468, 42);
  ctx.fillText('LAN2', 530, 42);
  ctx.fillText('LAN1', 592, 42);
  ctx.fillText('Power', 794, 42);
  ctx.fillText('On/Off', 862, 42);

  // Bottom "PON" silkscreen label under red On/Off button
  ctx.fillStyle = '#1e293b';
  ctx.font = '800 17px "Segoe UI", Arial, sans-serif';
  ctx.fillText('PON', 862, 166);

  // Reset micro recess graphic
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(230, 100, 6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createAx3000gzBottomTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 680;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, 1024, 680);

  // Louver cooling vent grid along lower/left sections
  ctx.fillStyle = '#475569';
  for (let gx = 90; gx <= 620; gx += 26) {
    for (let gy = 85; gy <= 560; gy += 36) {
      if (gx >= 240 && gx <= 610 && gy >= 170 && gy <= 460) continue; // Sticker zone
      ctx.beginPath();
      ctx.roundRect(gx, gy, 14, 24, 3);
      ctx.fill();
    }
  }

  // Right recessed GPON optical channel (aligns near On/Off PON notch on rear edge!)
  // Remember rear plane maps worldX = -0.72 -> on bottom plane (+Z = down, -Z = up, -X = left, +X = right when viewed upside down)
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.roundRect(685, 18, 175, 360, 16);
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Fiber exit groove leading straight toward rear edge PON notch (y=0 in bottom canvas = rear edge -Z)
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(790, 0, 36, 260);

  // Center White Spec Sticker (AX3000GZ) — rotated 180 deg so text reads upright on bottom camera
  ctx.save();
  ctx.translate(425, 312);
  ctx.rotate(Math.PI);
  ctx.translate(-425, -312);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(245, 175, 360, 275, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f97316';
  ctx.font = 'italic 900 22px "Segoe UI", Arial, sans-serif';
  ctx.fillText('FPT Telecom', 268, 212);

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 18px "Segoe UI", Arial, sans-serif';
  ctx.fillText('Model: AX3000GZ (GPON ONT)', 268, 246);
  ctx.fillStyle = '#475569';
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillText('Input: 12V === 1.5A', 268, 274);
  ctx.fillText('Default Access: 192.168.1.1', 268, 298);
  ctx.fillText('SSID: FPT Telecom-AX3000GZ', 268, 322);
  ctx.fillText('Wi-Fi 6 (AX3000) • CE CERTIFIED', 268, 346);

  // Mock barcode bars
  ctx.fillStyle = '#0f172a';
  for (let bx = 268; bx < 490; bx += 7) {
    const bw = ((bx * 13) % 4) + 1.5;
    ctx.fillRect(bx, 368, bw, 44);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createAx3000gzBladeAntenna(bodyMat, metalMat, length = 1.18) {
  const pivot = new THREE.Group();

  // Swivel cylindrical hinge pin
  const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.088, 16), bodyMat);
  knuckle.rotation.z = Math.PI / 2;
  pivot.add(knuckle);

  const jointCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.094, 12), metalMat);
  jointCollar.rotation.z = Math.PI / 2;
  pivot.add(jointCollar);

  // Sleek tapered paddle silhouette matching Photo 1 & 2 (wide base tapering to angled chisel tip)
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.044, 0.02);
  bladeShape.lineTo(0.044, 0.02);
  bladeShape.lineTo(0.028, length - 0.04);
  bladeShape.lineTo(-0.012, length);
  bladeShape.lineTo(-0.028, length - 0.03);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.036,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.006,
    bevelThickness: 0.006,
  });
  bladeGeo.translate(0, 0, -0.018);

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
    new THREE.Vector3(0, -0.008, -0.25),
    new THREE.Vector3(0, -0.008, -0.52),
    new THREE.Vector3(-0.04, 0.01, -0.78),
  ]);
  const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.013, 8, false), fiberMat);
  grp.add(cable);
  return grp;
}

function createDcPowerCord() {
  const grp = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.14, 16), darkMat);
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

export function buildAx3000gzAssembly() {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.40, metalness: 0.04 });
  const lowerTrimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.58, metalness: 0.03 });
  const darkPlasticMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.50, metalness: 0.15 });
  const yellowPortMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.36, metalness: 0.08 });
  const goldPinMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.25, metalness: 0.85 });
  const redBtnMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.36, metalness: 0.12 });
  const greenPonMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.38, metalness: 0.12 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.30, metalness: 0.72 });

  // 1. Main Beveled Desktop Body (width: 2.04, height: 0.24, depth: 1.30)
  const hull = new THREE.Mesh(createRoundedBoxGeometry(2.04, 0.165, 1.30, 0.13, 6), bodyMat);
  hull.position.y = 0.155;
  hull.castShadow = true;
  hull.receiveShadow = true;
  root.add(hull);

  // Subtle recessed lower skirt raised slightly above y=0.025 so underside decal & PON pocket remain visible
  const lowerSkirt = new THREE.Mesh(createRoundedBoxGeometry(1.94, 0.042, 1.20, 0.12, 4), lowerTrimMat);
  lowerSkirt.position.y = 0.068;
  lowerSkirt.castShadow = true;
  lowerSkirt.receiveShadow = true;
  root.add(lowerSkirt);

  // Four molded corner feet
  const footGeo = new THREE.CylinderGeometry(0.045, 0.048, 0.022, 16);
  const footMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85 });
  [
    [-0.86, 0.50],
    [0.86, 0.50],
    [-0.86, -0.50],
    [0.86, -0.50],
  ].forEach(([fx, fz]) => {
    const foot = new THREE.Mesh(footGeo, footMat);
    foot.position.set(fx, 0.011, fz);
    root.add(foot);
  });

  // 2. Top Face Decal Plane (FPT logo + hotline + 12-LED legend)
  const topW = 1.94;
  const topD = 1.22;
  const topPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(topW, topD),
    new THREE.MeshStandardMaterial({ map: createAx3000gzTopTexture(), roughness: 0.42, metalness: 0.02 })
  );
  topPlane.rotation.x = -Math.PI / 2;
  topPlane.position.y = 0.268;
  topPlane.receiveShadow = true;
  root.add(topPlane);

  // Bottom face plate + sticker & vents (mounted cleanly below lowerSkirt)
  const botPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(topW, topD),
    new THREE.MeshStandardMaterial({ map: createAx3000gzBottomTexture(), roughness: 0.65, metalness: 0.02 })
  );
  botPlane.rotation.x = Math.PI / 2;
  botPlane.position.y = 0.011;
  root.add(botPlane);

  // 3. Top Front Live Pinpoint Status LEDs
  const ledMapSpec = [
    { key: 'power', cx: 100 },
    { key: 'pon', cx: 146 },
    { key: 'los', cx: 192 },
    { key: 'inet', cx: 242 },
    { key: 'LAN1_1GE', cx: 294 },
    { key: 'LAN2_1GE', cx: 342 },
    { key: 'LAN3_1GE', cx: 390 },
    { key: 'LAN4_STB', cx: 438 },
    { key: 'wifi24', cx: 658 },
    { key: 'wifi5', cx: 706 },
    { key: 'wps', cx: 754 },
    { key: 'usb', cx: 802 },
  ];
  const leds = {};
  const ledGeo = new THREE.BoxGeometry(0.024, 0.008, 0.012);
  const ledZ = (623 / 680 - 0.5) * topD;
  ledMapSpec.forEach((ls) => {
    const lx = (ls.cx / 1024 - 0.5) * topW;
    const mat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const dot = new THREE.Mesh(ledGeo, mat);
    dot.position.set(lx, 0.271, ledZ);
    root.add(dot);
    leds[ls.key] = dot;
  });

  // 4. Rear I/O Panel (matching Photo 1 left-to-right: USB, Reset, STB..LAN1, Power, On/Off, bottom PON)
  const rearW = 1.98;
  const rearH = 0.19;
  const rearZ = -0.688;
  const cxToWorldX = (cx) => (0.5 - cx / 1024) * rearW;

  const rearPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(rearW, rearH),
    new THREE.MeshStandardMaterial({ map: createAx3000gzRearTexture(), roughness: 0.45 })
  );
  rearPlane.rotation.y = Math.PI;
  rearPlane.position.set(0, 0.132, rearZ);
  root.add(rearPlane);

  // 4a. Vertical Black USB Type-A Port (cx = 168)
  const usbX = cxToWorldX(168);
  const usbShell = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.095, 0.024), metalMat);
  usbShell.position.set(usbX, 0.125, rearZ - 0.006);
  root.add(usbShell);
  const usbCavity = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.078, 0.028), darkPlasticMat);
  usbCavity.position.set(usbX, 0.125, rearZ - 0.008);
  root.add(usbCavity);
  const usbTongue = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.064, 0.022), bodyMat);
  usbTongue.position.set(usbX + 0.007, 0.125, rearZ - 0.009);
  root.add(usbTongue);

  // 4b. Yellow 4-Port RJ45 Block: STB (406), LAN3 (468), LAN2 (530), LAN1 (592)
  const bankLeftX = cxToWorldX(370);
  const bankRightX = cxToWorldX(628);
  const bankCenterX = (bankLeftX + bankRightX) / 2;
  const bankWidth = Math.abs(bankLeftX - bankRightX);

  const rj45Bank = new THREE.Mesh(new THREE.BoxGeometry(bankWidth, 0.112, 0.030), yellowPortMat);
  rj45Bank.position.set(bankCenterX, 0.126, rearZ - 0.004);
  rj45Bank.castShadow = true;
  root.add(rj45Bank);

  const portDefs = [
    { portId: 'LAN4_STB', label: 'Cổng STB / LAN 4 (1GE)', cx: 406, color: 0x0ea5e9 },
    { portId: 'LAN3_1GE', label: 'Cổng LAN 3 (1GE)', cx: 468, color: 0x38bdf8 },
    { portId: 'LAN2_1GE', label: 'Cổng LAN 2 (1GE)', cx: 530, color: 0x2563eb },
    { portId: 'LAN1_1GE', label: 'Cổng LAN 1 (1GE)', cx: 592, color: 0x10b981 },
  ];

  const portPlugs = {};
  const portRearLeds = {};

  portDefs.forEach((pd) => {
    const px = cxToWorldX(pd.cx);
    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.092, 0.076, 0.034),
      new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.85 })
    );
    cavity.position.set(px, 0.124, rearZ - 0.008);
    cavity.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    root.add(cavity);

    for (let pinIdx = -3; pinIdx <= 3; pinIdx++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.015, 0.020), goldPinMat);
      pin.position.set(px + pinIdx * 0.010, 0.150, rearZ - 0.004);
      root.add(pin);
    }

    const rLedMat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const rLed = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.009, 0.012), rLedMat);
    rLed.position.set(px + 0.036, 0.168, rearZ - 0.018);
    root.add(rLed);
    portRearLeds[pd.portId] = rLed;

    const plug = createRj45PlugMesh(pd.color);
    plug.position.set(px, 0.124, rearZ - 0.016);
    plug.visible = false;
    plug.traverse((ch) => {
      ch.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    });
    root.add(plug);
    portPlugs[pd.portId] = plug;
  });

  // 4c. 12V DC Power Barrel Jack (cx = 794)
  const pwrX = cxToWorldX(794);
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

  // 4d. Round Crimson On/Off Push Button (cx = 862) + PON notch below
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

  // 4e. Underside Recessed Green SC/APC GPON Optical Port (aligned with right "PON" rear notch at onOffX)
  const ponY = 0.008;
  const ponZ = -0.34;
  const ponHousing = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.030, 0.112), darkPlasticMat);
  ponHousing.position.set(onOffX, ponY, ponZ);
  ponHousing.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC — Khoang đáy)' };
  root.add(ponHousing);

  const ponSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.070, 0.024, 0.116), greenPonMat);
  ponSleeve.position.set(onOffX, ponY, ponZ - 0.006);
  ponSleeve.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC — Khoang đáy)' };
  root.add(ponSleeve);

  const ponCavity = new THREE.Mesh(
    new THREE.BoxGeometry(0.048, 0.018, 0.120),
    new THREE.MeshStandardMaterial({ color: 0x022c22, roughness: 0.85 })
  );
  ponCavity.position.set(onOffX, ponY, ponZ - 0.010);
  ponCavity.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC — Khoang đáy)' };
  root.add(ponCavity);

  const ponPlug = createScApcFiberPlugMesh();
  ponPlug.position.set(onOffX, ponY, ponZ - 0.044);
  ponPlug.visible = false;
  ponPlug.traverse((ch) => {
    ch.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC)' };
  });
  root.add(ponPlug);
  portPlugs.PON_GPON = ponPlug;

  // 5. Four Articulated Flat-Blade Antennas (Photo 1 Upright + Photo 2 Spread)
  const stubRearGeo = new THREE.CylinderGeometry(0.020, 0.022, 0.070, 14);
  stubRearGeo.rotateX(Math.PI / 2);

  const stubSideGeo = new THREE.CylinderGeometry(0.020, 0.022, 0.070, 14);
  stubSideGeo.rotateZ(Math.PI / 2);

  // Rear left & rear right antennas
  const makeRearAnt = (rx, rzSplay) => {
    const stub = new THREE.Mesh(stubRearGeo, metalMat);
    stub.position.set(rx, 0.145, -0.665);
    root.add(stub);

    const ant = createAx3000gzBladeAntenna(bodyMat, metalMat, 1.22);
    ant.position.set(rx, 0.145, -0.715);
    ant.rotation.set(-0.08, 0, rzSplay);
    root.add(ant);
    return ant;
  };
  const antLeftRear = makeRearAnt(-0.88, 0.075);
  const antRightRear = makeRearAnt(0.88, -0.075);

  // Left & Right Side-Flank Antennas (Photo 1 raised upright; Photo 2 spread straight outward horizontally!)
  const sideLeftStub = new THREE.Mesh(stubSideGeo, metalMat);
  sideLeftStub.position.set(-1.045, 0.145, 0.18);
  root.add(sideLeftStub);

  const antLeftSide = new THREE.Group();
  antLeftSide.position.set(-1.095, 0.145, 0.18);
  const antLeftBladeInner = createAx3000gzBladeAntenna(bodyMat, metalMat, 1.18);
  antLeftBladeInner.rotation.y = Math.PI / 2;
  antLeftSide.add(antLeftBladeInner);
  antLeftSide.rotation.set(0.05, 0, 0.07);
  root.add(antLeftSide);

  const sideRightStub = new THREE.Mesh(stubSideGeo, metalMat);
  sideRightStub.position.set(1.045, 0.145, 0.18);
  root.add(sideRightStub);

  const antRightSide = new THREE.Group();
  antRightSide.position.set(1.095, 0.145, 0.18);
  const antRightBladeInner = createAx3000gzBladeAntenna(bodyMat, metalMat, 1.18);
  antRightBladeInner.rotation.y = -Math.PI / 2;
  antRightSide.add(antRightBladeInner);
  antRightSide.rotation.set(0.05, 0, -0.07);
  root.add(antRightSide);

  return {
    root,
    leds,
    onOffPlunger,
    powerCordPlug,
    portPlugs,
    portRearLeds,
    antLeftRear,
    antRightRear,
    antLeftSide,
    antRightSide,
  };
}

export function getAx3000gzCameraPreset(presetName) {
  switch (presetName) {
    case 'front':
      return { pos: [0.0, 1.12, 3.70], target: [0, 0.62, -0.06] };
    case 'rear':
      return { pos: [0.0, 0.85, -3.55], target: [0, 0.56, -0.08] };
    case 'top':
      return { pos: [0.0, 4.45, 0.25], target: [0, 0.20, -0.15] };
    case 'bottom':
      return { pos: [0.0, -3.15, -0.35], target: [0, 0.05, -0.10] };
    case 'iso':
    default:
      return { pos: [2.25, 1.68, 2.95], target: [0, 0.62, -0.06] };
  }
}

export const AX3000GZ_PRESET_BUTTONS = [
  { cam: 'iso', icon: '🧊', label: '3D', title: 'Góc nghiêng 3D' },
  { cam: 'front', icon: '👁️', label: 'Mặt Trước', title: 'Mặt trước (Logo FPT, Hotline 1900 6600 & LED)' },
  { cam: 'rear', icon: '🔌', label: 'Mặt Sau', title: 'Mặt sau (USB, Reset, STB, LAN1-3, Power & On/Off)' },
  { cam: 'bottom', icon: '🔆', label: 'Đáy PON', title: 'Mặt đáy (Cổng quang PON GPON & Tem AX3000GZ)' },
  { cam: 'top', icon: '📐', label: 'Nhìn Trên', title: 'Nhìn từ trên xuống' },
  { action: 'antennas', icon: '📡', label: 'Ăng-ten', title: 'Dựng đứng / Mở ngang 4 ăng-ten' },
];

export const AX3000GZ_THUMB_CAMERA = {
  pos: [2.00, 1.50, 2.60],
  target: [0, 0.56, -0.06],
};

export function animateAx3000gzAntennas(assembly, antennaMode, dt) {
  if (!assembly || !assembly.antLeftSide || !assembly.antLeftRear) return;
  const k = Math.min(1, dt * 8);
  const spread = antennaMode === 'open' || antennaMode === 'folded';

  // Photo 1 ('upright'): side antennas upright slight outward/forward lean; Photo 2 ('open'): spread flat horizontally!
  const targetSideZLeft = spread ? 1.48 : 0.07;
  const targetSideZRight = spread ? -1.48 : -0.07;
  const targetRearX = spread ? -0.45 : -0.08;
  const targetRearZLeft = spread ? 0.36 : 0.075;
  const targetRearZRight = spread ? -0.36 : -0.075;

  assembly.antLeftSide.rotation.z += (targetSideZLeft - assembly.antLeftSide.rotation.z) * k;
  assembly.antRightSide.rotation.z += (targetSideZRight - assembly.antRightSide.rotation.z) * k;
  assembly.antLeftRear.rotation.x += (targetRearX - assembly.antLeftRear.rotation.x) * k;
  assembly.antRightRear.rotation.x += (targetRearX - assembly.antRightRear.rotation.x) * k;
  assembly.antLeftRear.rotation.z += (targetRearZLeft - assembly.antLeftRear.rotation.z) * k;
  assembly.antRightRear.rotation.z += (targetRearZRight - assembly.antRightRear.rotation.z) * k;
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

export function syncAx3000gzState(assembly, node, links, elapsedSec = 0) {
  if (!assembly || !node) return;
  const isPwr = Boolean(node.power);
  const { leds, onOffPlunger, powerCordPlug, portPlugs, portRearLeds } = assembly;

  if (onOffPlunger) {
    onOffPlunger.position.z = isPwr ? -0.698 : -0.710;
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
    if (portId === 'LAN4_STB') return rawConnected.has('STB') || rawConnected.has('LAN4_1GE') || rawConnected.has('LAN4');
    const base = portId.replace(/_1GE$/, '').replace(/_GPON$/, '');
    return rawConnected.has(base);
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
  setLedColor(leds.wifi24, isPwr, 0x22c55e, 1.4);
  setLedColor(leds.wifi5, isPwr, 0x22c55e, 1.4);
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
