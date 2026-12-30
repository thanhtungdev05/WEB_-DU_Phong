import * as THREE from 'three';

/**
 * Interactive 3D Hardware Model for FPT ONT AX3000GZ V2 (ZXHN F6201B, Wi-Fi 6).
 * Modeled from physical unit reference photos:
 * - Compact square-rounded matte white chassis with 6-ribbed front/side lower skirt
 * - Top dome with centered gray "FPT" mark and 10 front status LEDs
 *   (Power, PON, LOS, Internet, LAN1, LAN2, LAN3, STB, WIFI, WPS)
 * - Twin side-mounted articulated blade antennas (V-stance & vertical pose)
 * - Upper rear thermal vent grille row + rear I/O left-to-right: Reset pinhole & bottom PON slot,
 *   4 yellow RJ45 ports (STB, LAN3, LAN2, LAN1), Power 12V jack, and red On/Off push button,
 *   plus under-chassis green SC/APC GPON optical port.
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

function createAx3000gzV2TopTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 840;
  const ctx = canvas.getContext('2d');

  // Crisp smooth matte bright-white top face (matching Photo 1)
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 1024, 840);

  const grad = ctx.createRadialGradient(512, 400, 120, 512, 420, 620);
  grad.addColorStop(0, 'rgba(255,255,255,0.48)');
  grad.addColorStop(1, 'rgba(226,232,240,0.34)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 840);

  // Subtle front edge bevel crease above LED labels
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(48, 690);
  ctx.lineTo(976, 690);
  ctx.stroke();

  // Centered iconic sleek gray "FPT" wordmark (matching Photo 1 center dome)
  ctx.save();
  ctx.fillStyle = '#64748b';
  ctx.font = 'italic 900 44px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FPT', 512, 402);
  ctx.restore();

  // 10 Front Edge LEDs (evenly spaced across front strip matching Photo 1:
  // Power, PON, LOS, Internet, LAN1, LAN2, LAN3, STB, WIFI, WPS)
  const leds = [
    { cx: 112, label: 'Power' },
    { cx: 200, label: 'PON' },
    { cx: 288, label: 'LOS' },
    { cx: 376, label: 'Internet' },
    { cx: 464, label: 'LAN1' },
    { cx: 552, label: 'LAN2' },
    { cx: 640, label: 'LAN3' },
    { cx: 728, label: 'STB' },
    { cx: 816, label: 'WIFI' },
    { cx: 904, label: 'WPS' },
  ];

  ctx.textAlign = 'center';
  leds.forEach((it) => {
    ctx.fillStyle = '#475569';
    ctx.font = '700 17px "Segoe UI", Arial, sans-serif';
    ctx.fillText(it.label, it.cx, 728);

    // Pinhole LED bezel aperture below label
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(it.cx - 4, 748, 8, 13, 2);
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createAx3000gzV2RearTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 200;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 1024, 200);

  // Upper rear thermal louver slot row (matching Photo 2 top rim vents!)
  ctx.fillStyle = '#1e293b';
  for (let vx = 104; vx <= 920; vx += 24) {
    ctx.beginPath();
    ctx.roundRect(vx - 5, 16, 10, 26, 3);
    ctx.fill();
  }

  // Subtle shoulder ridge line below vents
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(36, 48, 952, 2);

  // Silkscreen port labels matching Photo 2 left-to-right:
  // Reset (PON below) | STB LAN3 LAN2 LAN1 | Power | On/Off
  ctx.fillStyle = '#334155';
  ctx.font = '700 18px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Reset', 178, 76);
  ctx.fillText('STB', 350, 72);
  ctx.fillText('LAN3', 434, 72);
  ctx.fillText('LAN2', 518, 72);
  ctx.fillText('LAN1', 602, 72);
  ctx.fillText('Power', 768, 72);
  ctx.fillText('On/Off', 846, 72);

  // Bottom-left "PON" optical exit notch graphic below Reset (Photo 2 left bottom!)
  ctx.fillStyle = '#1e293b';
  ctx.font = '800 16px "Segoe UI", Arial, sans-serif';
  ctx.fillText('PON', 178, 178);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(160, 184, 36, 16);

  // Reset micro recess
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(178, 118, 6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createAx3000gzV2BottomTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 840;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, 1024, 840);

  // Louver cooling vents along outer wings
  ctx.fillStyle = '#475569';
  for (let gx = 90; gx <= 920; gx += 28) {
    for (let gy = 95; gy <= 720; gy += 38) {
      if (gx >= 295 && gx <= 730 && gy >= 250 && gy <= 590) continue; // Sticker zone
      if (gx >= 110 && gx <= 265 && gy <= 410) continue; // Left-rear recessed PON fiber pocket
      ctx.beginPath();
      ctx.roundRect(gx, gy, 14, 24, 3);
      ctx.fill();
    }
  }

  // Left-rear recessed GPON fiber pocket (x=178 aligns directly with Reset/PON notch on rear edge!)
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.roundRect(110, 16, 150, 380, 16);
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Fiber guide groove up toward rear PON notch (y = 0)
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(160, 0, 36, 250);

  // Spec Sticker rotated 180 deg so text reads upright on Bottom Camera preset
  ctx.save();
  ctx.translate(512, 420);
  ctx.rotate(Math.PI);
  ctx.translate(-512, -420);

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(305, 255, 415, 325, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f97316';
  ctx.font = 'italic 900 24px "Segoe UI", Arial, sans-serif';
  ctx.fillText('FPT Telecom', 332, 298);

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 20px "Segoe UI", Arial, sans-serif';
  ctx.fillText('Model: AX3000GZ V2 (ZXHN F6201B)', 332, 336);
  ctx.fillStyle = '#475569';
  ctx.font = '600 15px "JetBrains Mono", monospace';
  ctx.fillText('XGS/GPON ONT • Wi-Fi 6 Dual-Band', 332, 368);
  ctx.fillText('Input: 12V === 1.5A', 332, 396);
  ctx.fillText('WebGUI: http://192.168.1.1', 332, 424);
  ctx.fillText('SSID: FPT Telecom-AX3000GZV2', 332, 452);

  // Barcode
  ctx.fillStyle = '#0f172a';
  for (let bx = 332; bx < 595; bx += 7) {
    const bw = ((bx * 17) % 4) + 1.5;
    ctx.fillRect(bx, 480, bw, 52);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createV2BladeAntenna(bodyMat, metalMat, length = 1.24) {
  const pivot = new THREE.Group();

  // Horizontal stalk neck extending out from side flank (matching Photo 1 & 2 swivel shoulder!)
  const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.088, 14), bodyMat);
  stalk.rotation.z = Math.PI / 2;
  pivot.add(stalk);

  const jointCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.044, 16), bodyMat);
  jointCollar.rotation.x = Math.PI / 2;
  pivot.add(jointCollar);

  const metalPin = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.052, 12), metalMat);
  metalPin.rotation.x = Math.PI / 2;
  pivot.add(metalPin);

  // Sleek tapered matte-white rectangular paddle blade with angled chiseled top tip
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.046, 0.01);
  bladeShape.lineTo(0.046, 0.01);
  bladeShape.lineTo(0.034, length - 0.05);
  bladeShape.lineTo(-0.018, length);
  bladeShape.lineTo(-0.036, length - 0.025);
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

export function buildAx3000gzV2Assembly() {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.40, metalness: 0.04 });
  const lowerTrimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.58, metalness: 0.03 });
  const ribGrooveMat = new THREE.MeshStandardMaterial({ color: 0xd8dee9, roughness: 0.65, metalness: 0.02 });
  const darkPlasticMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.50, metalness: 0.15 });
  const yellowPortMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.36, metalness: 0.08 });
  const goldPinMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.25, metalness: 0.85 });
  const redBtnMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.34, metalness: 0.12 });
  const greenPonMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.38, metalness: 0.12 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.30, metalness: 0.72 });

  // 1. Compact Square-Rounded Desktop Hull (width: 1.78, height: 0.26, depth: 1.44)
  const hull = new THREE.Mesh(createRoundedBoxGeometry(1.70, 0.17, 1.36, 0.16, 6), bodyMat);
  hull.position.y = 0.165;
  hull.castShadow = true;
  hull.receiveShadow = true;
  root.add(hull);

  // Lower skirt raised neatly above y=0.025 so underside baseplate & PON bay remain visible
  const lowerSkirt = new THREE.Mesh(createRoundedBoxGeometry(1.62, 0.045, 1.28, 0.14, 4), lowerTrimMat);
  lowerSkirt.position.y = 0.072;
  lowerSkirt.castShadow = true;
  lowerSkirt.receiveShadow = true;
  root.add(lowerSkirt);

  // 6 Sculpted horizontal ribbed cooling grooves along front & side skirts (matching Photo 1!)
  for (let rIdx = 0; rIdx < 6; rIdx++) {
    const ry = 0.075 + rIdx * 0.022;
    const frontRib = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.010, 0.014), ribGrooveMat);
    frontRib.position.set(0, ry, 0.715);
    root.add(frontRib);

    const leftRib = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.010, 1.06), ribGrooveMat);
    leftRib.position.set(-0.885, ry, 0);
    root.add(leftRib);

    const rightRib = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.010, 1.06), ribGrooveMat);
    rightRib.position.set(0.885, ry, 0);
    root.add(rightRib);
  }

  // Four corner feet
  const footGeo = new THREE.CylinderGeometry(0.045, 0.048, 0.022, 16);
  const footMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85 });
  [
    [-0.68, 0.52],
    [0.68, 0.52],
    [-0.68, -0.52],
    [0.68, -0.52],
  ].forEach(([fx, fz]) => {
    const foot = new THREE.Mesh(footGeo, footMat);
    foot.position.set(fx, 0.011, fz);
    root.add(foot);
  });

  // 2. Top Face Decal Plane ("FPT" center + 10 front LEDs) & Bottom Spec Sticker Plane
  const topW = 1.62;
  const topD = 1.28;
  const topPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(topW, topD),
    new THREE.MeshStandardMaterial({ map: createAx3000gzV2TopTexture(), roughness: 0.42, metalness: 0.02 })
  );
  topPlane.rotation.x = -Math.PI / 2;
  topPlane.position.y = 0.287;
  topPlane.receiveShadow = true;
  root.add(topPlane);

  const botPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(topW, topD),
    new THREE.MeshStandardMaterial({ map: createAx3000gzV2BottomTexture(), roughness: 0.65, metalness: 0.02 })
  );
  botPlane.rotation.x = Math.PI / 2;
  botPlane.position.y = 0.011;
  root.add(botPlane);

  // 3. Top Front Live Pinpoint Status LEDs
  const ledSpec = [
    { key: 'power', cx: 112 },
    { key: 'pon', cx: 200 },
    { key: 'los', cx: 288 },
    { key: 'inet', cx: 376 },
    { key: 'LAN1_1GE', cx: 464 },
    { key: 'LAN2_1GE', cx: 552 },
    { key: 'LAN3_1GE', cx: 640 },
    { key: 'LAN4_STB', cx: 728 },
    { key: 'wifi', cx: 816 },
    { key: 'wps', cx: 904 },
  ];
  const leds = {};
  const ledGeo = new THREE.BoxGeometry(0.014, 0.008, 0.020);
  const ledZ = (754 / 840 - 0.5) * topD;
  ledSpec.forEach((ls) => {
    const lx = (ls.cx / 1024 - 0.5) * topW;
    const mat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const dot = new THREE.Mesh(ledGeo, mat);
    dot.position.set(lx, 0.290, ledZ);
    root.add(dot);
    leds[ls.key] = dot;
  });

  // 4. Rear Panel (Photo 2: upper vents + Reset/PON, STB..LAN1 yellow block, Power, Red On/Off)
  const rearW = 1.66;
  const rearH = 0.21;
  const rearZ = -0.718;
  const cxToWorldX = (cx) => (0.5 - cx / 1024) * rearW;

  const rearPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(rearW, rearH),
    new THREE.MeshStandardMaterial({ map: createAx3000gzV2RearTexture(), roughness: 0.45 })
  );
  rearPlane.rotation.y = Math.PI;
  rearPlane.position.set(0, 0.145, rearZ);
  root.add(rearPlane);

  // 4a. Yellow 4-Port RJ45 Block: STB (350), LAN3 (434), LAN2 (518), LAN1 (602)
  const bankLeftX = cxToWorldX(308);
  const bankRightX = cxToWorldX(644);
  const bankCenterX = (bankLeftX + bankRightX) / 2;
  const bankWidth = Math.abs(bankLeftX - bankRightX);

  const rj45Bank = new THREE.Mesh(new THREE.BoxGeometry(bankWidth, 0.112, 0.030), yellowPortMat);
  rj45Bank.position.set(bankCenterX, 0.125, rearZ - 0.004);
  rj45Bank.castShadow = true;
  root.add(rj45Bank);

  const portDefs = [
    { portId: 'LAN4_STB', label: 'Cổng STB / LAN 4 (1GE)', cx: 350, color: 0x0ea5e9 },
    { portId: 'LAN3_1GE', label: 'Cổng LAN 3 (1GE)', cx: 434, color: 0x38bdf8 },
    { portId: 'LAN2_1GE', label: 'Cổng LAN 2 (1GE)', cx: 518, color: 0x2563eb },
    { portId: 'LAN1_1GE', label: 'Cổng LAN 1 (1GE)', cx: 602, color: 0x10b981 },
  ];

  const portPlugs = {};
  const portRearLeds = {};

  portDefs.forEach((pd) => {
    const px = cxToWorldX(pd.cx);
    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.092, 0.076, 0.034),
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

  // 4b. 12V DC Power Jack (cx = 768)
  const pwrX = cxToWorldX(768);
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

  // 4c. Crimson On/Off Push Button (cx = 846)
  const onOffX = cxToWorldX(846);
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

  // 4d. Under-Chassis Recessed Green SC/APC GPON Port aligned with left Reset/PON notch (cx = 178)
  const ponX = cxToWorldX(178);
  const ponY = 0.009;
  const ponZ = -0.35;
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

  // 5. Twin Side-Mounted Articulated Flat-Blade Antennas (Photo 1 V-stance & Photo 2 Upright)
  const makeSideAnt = (sideSign) => {
    const mount = new THREE.Group();
    mount.position.set(sideSign * 0.90, 0.155, -0.26);

    const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.030, 0.075, 14), bodyMat);
    stub.rotation.z = Math.PI / 2;
    stub.position.x = -sideSign * 0.025;
    mount.add(stub);

    const bladePivot = new THREE.Group();
    bladePivot.position.x = sideSign * 0.042;
    const innerBlade = createV2BladeAntenna(bodyMat, metalMat, 1.24);
    innerBlade.rotation.y = sideSign > 0 ? -Math.PI / 2 : Math.PI / 2;
    bladePivot.add(innerBlade);
    // Default V-stance matching Photo 1!
    bladePivot.rotation.z = -sideSign * 0.24;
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

export function getAx3000gzV2CameraPreset(presetName) {
  switch (presetName) {
    case 'front':
      return { pos: [0.0, 1.15, 3.35], target: [0, 0.62, -0.04] };
    case 'rear':
      return { pos: [0.0, 0.82, -3.35], target: [0, 0.56, -0.06] };
    case 'top':
      return { pos: [0.0, 4.10, 0.25], target: [0, 0.18, -0.08] };
    case 'bottom':
      return { pos: [0.0, -3.05, -0.35], target: [0, 0.05, -0.08] };
    case 'iso':
    default:
      return { pos: [1.95, 1.55, 2.75], target: [0, 0.62, -0.04] };
  }
}

export const AX3000GZV2_PRESET_BUTTONS = [
  { cam: 'iso', icon: '🧊', label: '3D', title: 'Góc nghiêng 3D' },
  { cam: 'front', icon: '👁️', label: 'Mặt Trước', title: 'Mặt trước (FPT, 10 Đèn LED & Viền sọc)' },
  { cam: 'rear', icon: '🔌', label: 'Mặt Sau', title: 'Mặt sau (Khe tản nhiệt, Reset/PON, STB, LAN1-3, Power & On/Off)' },
  { cam: 'bottom', icon: '🔆', label: 'Đáy PON', title: 'Mặt đáy (Cổng quang PON GPON & Tem AX3000GZ V2)' },
  { action: 'antennas', icon: '📡', label: 'Ăng-ten', title: 'Đổi góc chữ V / Dựng thẳng 2 ăng-ten' },
];

export const AX3000GZV2_THUMB_CAMERA = {
  pos: [1.75, 1.38, 2.35],
  target: [0, 0.58, -0.04],
};

export function animateAx3000gzV2Antennas(assembly, antennaMode, dt) {
  if (!assembly || !assembly.antLeft || !assembly.antRight) return;
  const k = Math.min(1, dt * 8);
  const upright = antennaMode === 'upright' || antennaMode === 'folded';

  // Photo 1 ('vframe'): outer V-angle (~0.24 rad); Photo 2 ('upright'): crisp vertical (0.04 rad)
  const targetLeftZ = upright ? 0.04 : 0.24;
  const targetRightZ = upright ? -0.04 : -0.24;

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

export function syncAx3000gzV2State(assembly, node, links, elapsedSec = 0) {
  if (!assembly || !node) return;
  const isPwr = Boolean(node.power);
  const { leds, onOffPlunger, powerCordPlug, portPlugs, portRearLeds } = assembly;

  if (onOffPlunger) {
    onOffPlunger.position.z = isPwr ? -0.728 : -0.740;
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
