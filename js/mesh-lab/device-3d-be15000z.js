import * as THREE from 'three';

/**
 * Interactive 3D Hardware Model for FPT / ZTE AP Mesh Wi-Fi 7 BE15000Z ('be15000', ZXHN H6701Q).
 * Modeled from the physical reference photos:
 * - Tall slender upright stadium-profile matte off-white fin tower with flared side stabilizer base skids
 * - Real 3D circumferential horizontal cooling ribs wrapping the lower ~52% of body around an inset core
 * - Smooth upper section with metallic ZTE logo on front nose + big Home Gateway ZXHN H6701Q / Wi-Fi 7
 *   specification sticker on broad side flank
 * - Front curved spine: single vertical capsule LED indicator set in the lower ribbed zone
 * - Rear spine bay (top to bottom): white WPS button inside inverted-U cutout, Reset pinhole,
 *   double yellow RJ45 ports (WAN 2.5GE & LAN 1GE), bright red On/Off push-button, and bottom 12V Power jack
 */

function createStadiumTowerGeometry(width, height, depth, bevel = 0.020, smoothness = 8) {
  const r = width / 2;
  const hz = Math.max(0.01, depth / 2 - r);
  const shape = new THREE.Shape();

  shape.moveTo(r, -hz);
  shape.lineTo(r, hz);
  shape.absarc(0, hz, r, 0, Math.PI, false);
  shape.lineTo(-r, -hz);
  shape.absarc(0, -hz, r, Math.PI, Math.PI * 2, false);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.008, height - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelSegments: smoothness,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
    curveSegments: 24,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

function createFrontUpperTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f2f1ec';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle horizontal seam line near bottom edge where upper shell meets ribbed skirt
  ctx.strokeStyle = '#d4d1c8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 504);
  ctx.lineTo(256, 504);
  ctx.stroke();

  // Metallic ZTE logo centered vertically in smooth upper section
  ctx.fillStyle = '#73777f';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 58px Arial, sans-serif';
  ctx.fillText('ZTE', 128, 305);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createSideStickerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');

  // Transparent background matching off-white flank
  ctx.fillStyle = '#f2f1ec';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Big white product label sticker on broad upper flank (matching Image 1 2nd view)
  const sx = 86;
  const sy = 56;
  const sw = 596;
  const sh = 468;

  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(sx, sy, sw, sh, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#1e293b';
  ctx.textAlign = 'left';
  ctx.font = '800 42px Arial, sans-serif';
  ctx.fillText('ZTE', sx + 22, sy + 52);

  ctx.font = '700 20px Arial, sans-serif';
  ctx.fillText('Home Gateway', sx + 148, sy + 46);
  ctx.font = '800 22px Arial, sans-serif';
  ctx.fillText('ZXHN H6701Q', sx + 324, sy + 44);
  ctx.font = '600 16px monospace';
  ctx.fillText('Date: APR 2025', sx + 324, sy + 68);
  ctx.fillText('Rated Input: 12V === 2.0A', sx + 324, sy + 92);

  // Black & White Wi-Fi 7 CERTIFIED badge on right
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(sx + 324, sy + 126, 178, 52);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 30px Arial, sans-serif';
  ctx.fillText('Wi Fi 7', sx + 340, sy + 162);
  ctx.fillStyle = '#1e293b';
  ctx.font = '800 18px Arial, sans-serif';
  ctx.fillText('CERTIFIED', sx + 356, sy + 202);

  // Barcodes on left side of sticker
  ctx.fillStyle = '#111827';
  const drawBarcode = (bx, by, w, h) => {
    for (let x = 0; x < w; x += 6) {
      const bw = ((x * 7 + by) % 5 === 0) ? 3.5 : 1.6;
      ctx.fillRect(bx + x, by, bw, h);
    }
  };
  drawBarcode(sx + 22, sy + 78, 250, 38);
  drawBarcode(sx + 22, sy + 146, 250, 38);
  drawBarcode(sx + 22, sy + 214, 250, 38);

  ctx.font = '600 15px monospace';
  ctx.fillText('MAC: F0-72-18-48-86-30', sx + 22, sy + 202);
  ctx.fillText('S/N: ZTEGG5C7A000040', sx + 22, sy + 270);
  ctx.fillText('WLAN SSID: FPT_BE15000Z', sx + 22, sy + 306);
  ctx.fillText('Login IP: 192.168.1.100', sx + 22, sy + 340);

  // QR square + CE + WEEE on lower right
  const qx = sx + 324;
  const qy = sy + 240;
  ctx.fillStyle = '#0f172a';
  for (let r = 0; r < 11; r++) {
    for (let c = 0; c < 11; c++) {
      if (((r * 19 + c * 11) % 3) === 0 || (r < 3 && c < 3) || (r < 3 && c > 7) || (r > 7 && c < 3)) {
        ctx.fillRect(qx + c * 8, qy + r * 8, 6.5, 6.5);
      }
    }
  }
  ctx.font = '800 32px Arial, sans-serif';
  ctx.fillText('CE', sx + 432, sy + 292);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createRearBayTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#edece6';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle recessed bay outline matching Image 1 3rd & Image 2 Right
  ctx.strokeStyle = '#c8c5bc';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(10, 10, canvas.width - 20, canvas.height - 20, 114);
  ctx.stroke();

  // Inverted-U black flexure cutout above/around WPS button (matching Photo 1 3rd & Photo 2 Right)
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(100, 166);
  ctx.lineTo(100, 102);
  ctx.arc(124, 102, 24, Math.PI, 0, false);
  ctx.lineTo(148, 166);
  ctx.stroke();

  // Horizontal labels: WPS, Reset, Power
  ctx.fillStyle = '#334155';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 22px Arial, sans-serif';
  ctx.fillText('WPS', 124, 198);
  ctx.fillText('Reset', 124, 260);
  ctx.fillText('Power', 124, 968);

  // Vertical rotated -90 deg labels on right side for WAN, LAN, On/Off
  const drawRightLabel = (text, yPos) => {
    ctx.save();
    ctx.translate(202, yPos);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#334155';
    ctx.font = '700 22px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  drawRightLabel('WAN', 460);
  drawRightLabel('LAN', 602);
  drawRightLabel('On/Off', 772);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createHorizontalRj45Plug(colorHex = 0x2563eb) {
  const grp = new THREE.Group();
  const plugMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.1, transparent: true, opacity: 0.9 });
  const bootMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.45, metalness: 0.1 });
  const cableMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.55, metalness: 0.05 });

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.092, 0.105), plugMat);
  head.position.z = -0.02;
  grp.add(head);

  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.080, 0.086, 0.13), bootMat);
  boot.position.z = -0.13;
  boot.castShadow = true;
  grp.add(boot);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.19),
    new THREE.Vector3(0, -0.04, -0.32),
    new THREE.Vector3(0, -0.14, -0.44),
  ]);
  const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.020, 10, false), cableMat);
  cable.castShadow = true;
  grp.add(cable);

  return grp;
}

function createPowerCordPlugMesh() {
  const g = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 0.125, 16), darkMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = -0.062;
  g.add(barrel);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.12),
    new THREE.Vector3(0, -0.03, -0.24),
    new THREE.Vector3(-0.04, -0.09, -0.36),
  ]);
  const cord = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.015, 8, false), darkMat);
  g.add(cord);
  return g;
}

export function buildBe15000zAssembly() {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf2f1ec,
    roughness: 0.42,
    metalness: 0.03,
  });
  const grooveCoreMat = new THREE.MeshStandardMaterial({
    color: 0x73706a,
    roughness: 0.72,
    metalness: 0.04,
  });
  const seamMat = new THREE.MeshStandardMaterial({
    color: 0xd4d1c8,
    roughness: 0.62,
    metalness: 0.02,
  });
  const yellowPortMat = new THREE.MeshStandardMaterial({
    color: 0xd4a115,
    roughness: 0.36,
    metalness: 0.06,
  });
  const darkPlasticMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.55,
    metalness: 0.10,
  });
  const redBtnMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.34,
    metalness: 0.06,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.3,
    metalness: 0.78,
  });
  const goldPinMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.25,
    metalness: 0.85,
  });

  // 1. Tall Slender Stadium Tower: Width X = 0.44 (+0.04 bevel = 0.48), Depth Z = 1.24 (+0.04 bevel = 1.28), Height Y = 1.86
  const bodyW = 0.44;
  const bodyD = 1.24;
  const bevel = 0.020;
  const outerW = bodyW + bevel * 2; // 0.480
  const outerR = outerW / 2; // 0.240
  const straightHalfZ = (bodyD - bodyW) / 2; // 0.400
  const outerHalfD = bodyD / 2 + bevel; // 0.640

  // Upper smooth housing (Y = 0.96 .. 1.86 -> H = 0.90, centerY = 1.41)
  const upperHull = new THREE.Mesh(createStadiumTowerGeometry(bodyW, 0.90, bodyD, bevel, 8), bodyMat);
  upperHull.position.y = 1.41;
  upperHull.castShadow = true;
  upperHull.receiveShadow = true;
  root.add(upperHull);

  // Subtle recessed top cap groove (Y = 1.855)
  const topRimRing = new THREE.Mesh(
    createStadiumTowerGeometry(bodyW - 0.03, 0.020, bodyD - 0.03, 0.004, 6),
    seamMat
  );
  topRimRing.position.y = 1.858;
  root.add(topRimRing);

  // Lower recessed dark core (Y = 0.03 .. 0.97 -> H = 0.94, centerY = 0.50)
  const lowerCore = new THREE.Mesh(createStadiumTowerGeometry(bodyW - 0.032, 0.94, bodyD - 0.032, 0.008, 6), grooveCoreMat);
  lowerCore.position.y = 0.50;
  root.add(lowerCore);

  // 20 Real 3D Horizontal Circumferential Ribs wrapping lower half (Y = 0.055 .. 0.935)
  const ribGeo = createStadiumTowerGeometry(bodyW + 0.028, 0.024, bodyD + 0.028, 0.006, 6);
  for (let i = 0; i < 20; i++) {
    const rib = new THREE.Mesh(ribGeo, bodyMat);
    rib.position.y = 0.068 + i * 0.045;
    rib.castShadow = true;
    rib.receiveShadow = true;
    root.add(rib);
  }

  // Bottom horizontal base cap plate (Y = 0.015)
  const botCap = new THREE.Mesh(createStadiumTowerGeometry(bodyW + 0.01, 0.032, bodyD + 0.01, 0.008, 6), bodyMat);
  botCap.position.y = 0.026;
  root.add(botCap);

  // Left & Right Bottom Stabilizer Wings / Skids (clearly visible in Images 1 & 2)
  const makeStabilizerSkid = (sideSign) => {
    const skid = new THREE.Mesh(createStadiumTowerGeometry(0.085, 0.042, 0.72, 0.012, 4), bodyMat);
    skid.position.set(sideSign * (outerR + 0.024), 0.021, -0.02);
    skid.castShadow = true;
    skid.receiveShadow = true;
    return skid;
  };
  root.add(makeStabilizerSkid(-1));
  root.add(makeStabilizerSkid(1));

  // 2. Front Curved Nose: Upper ZTE decal + Lower single vertical LED pill slot
  const frontUpperH = 0.86;
  const frontArcRadius = outerR + 0.002;
  const thetaLen = 0.78;
  const frontUpper = new THREE.Mesh(
    new THREE.CylinderGeometry(frontArcRadius, frontArcRadius, frontUpperH, 18, 1, true, -thetaLen / 2, thetaLen),
    new THREE.MeshStandardMaterial({
      map: createFrontUpperTexture(),
      roughness: 0.44,
      metalness: 0.03,
    })
  );
  frontUpper.position.set(0, 1.405, straightHalfZ);
  root.add(frontUpper);

  // Single Vertical Capsule LED Bezel & Glowing Core at front ribs (Y = 0.27, matching Image 1 & 2 Left)
  const frontLedZ = straightHalfZ + outerR + 0.005;
  const ledSlotBezel = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.016, 0.042, 6, 10),
    darkPlasticMat
  );
  ledSlotBezel.position.set(0, 0.270, frontLedZ);
  root.add(ledSlotBezel);

  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.2,
  });
  const frontLed = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.030, 6, 10), ledMat);
  frontLed.position.set(0, 0.270, frontLedZ + 0.006);
  root.add(frontLed);

  // 3. Left Flank Upper Spec Label Sticker (-X = -(outerR + 0.002))
  const leftSticker = new THREE.Mesh(
    new THREE.PlaneGeometry(0.80, 0.72),
    new THREE.MeshStandardMaterial({
      map: createSideStickerTexture(),
      roughness: 0.46,
      metalness: 0.02,
    })
  );
  leftSticker.rotation.y = -Math.PI / 2;
  leftSticker.position.set(-(outerR + 0.002), 1.42, 0);
  root.add(leftSticker);

  // 4. Rear Recessed Vertical I/O Bay (-Z = -(straightHalfZ + outerR))
  const bayW = 0.275;
  const bayH = 1.04;
  const bayCenterY = 0.56;
  const bayFaceZ = -(outerHalfD + 0.004);
  const bayTopY = bayCenterY + bayH / 2;
  const by = (cy) => bayTopY - (cy / 1024) * bayH;

  const pillShape = new THREE.Shape();
  const pr = bayW / 2;
  const pStraightBot = -bayH / 2 + 0.02;
  const pStraightTop = bayH / 2 - pr;
  pillShape.moveTo(-pr, pStraightBot);
  pillShape.lineTo(pr, pStraightBot);
  pillShape.lineTo(pr, pStraightTop);
  pillShape.absarc(0, pStraightTop, pr, 0, Math.PI, false);
  pillShape.lineTo(-pr, pStraightBot);

  const bayFrameGeo = new THREE.ExtrudeGeometry(pillShape, {
    depth: 0.068,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    curveSegments: 16,
  });
  const bayFrame = new THREE.Mesh(bayFrameGeo, seamMat);
  bayFrame.position.set(0, bayCenterY, -(outerHalfD - 0.062));
  root.add(bayFrame);

  const rearPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(bayW - 0.01, bayH - 0.01),
    new THREE.MeshStandardMaterial({
      map: createRearBayTexture(),
      roughness: 0.48,
      metalness: 0.02,
    })
  );
  rearPanel.rotation.y = Math.PI;
  rearPanel.position.set(0, bayCenterY, bayFaceZ);
  root.add(rearPanel);

  // Map canvas X [0..256] -> world X [+bayW/2..-bayW/2] when viewed from -Z
  const rx = (cx) => (bayW / 2) - (cx / 256) * bayW;
  const jackX = rx(124);

  // 4a. White Oval WPS Button inside Inverted-U slit (cy = 128)
  const wpsY = by(128);
  const wpsBtn = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.036, 6, 12), bodyMat);
  wpsBtn.position.set(jackX, wpsY, bayFaceZ - 0.010);
  wpsBtn.castShadow = true;
  wpsBtn.userData = { interactiveType: 'wps', label: 'Nút WPS — Nhấn để ghép cặp EasyMesh Wi-Fi 7' };
  root.add(wpsBtn);

  // 4b. Reset Pinhole (cy = 232)
  const resetHole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.010, 0.010, 0.018, 12),
    darkPlasticMat
  );
  resetHole.rotation.x = Math.PI / 2;
  resetHole.position.set(jackX, by(232), bayFaceZ - 0.002);
  root.add(resetHole);

  // 4c. Double Yellow Vertical RJ45 Bank: WAN (460 -> WAN_25GE) & LAN (602 -> LAN_1GE)
  const bankTopY = by(382);
  const bankBotY = by(678);
  const bankH = Math.abs(bankTopY - bankBotY);
  const bankCenterY = (bankTopY + bankBotY) / 2;

  const rj45Bank = new THREE.Mesh(new THREE.BoxGeometry(0.132, bankH, 0.022), yellowPortMat);
  rj45Bank.position.set(jackX, bankCenterY, bayFaceZ);
  rj45Bank.castShadow = true;
  root.add(rj45Bank);

  const portDefs = [
    { portId: 'WAN_25GE', cy: 460, label: 'Cổng WAN (2.5GE)', color: 0x0284c7 },
    { portId: 'LAN_1GE', cy: 602, label: 'Cổng LAN (1GE)', color: 0x10b981 },
  ];

  const portPlugs = {};
  const portRearLeds = {};

  portDefs.forEach((pd) => {
    const py = by(pd.cy);
    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.098, 0.105, 0.026),
      new THREE.MeshStandardMaterial({ color: 0x05070c, roughness: 0.85 })
    );
    cavity.position.set(jackX, py, bayFaceZ - 0.002);
    cavity.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    root.add(cavity);

    for (let pinIdx = -3; pinIdx <= 3; pinIdx++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.016, 0.016), goldPinMat);
      pin.position.set(jackX + pinIdx * 0.010, py + 0.036, bayFaceZ + 0.002);
      root.add(pin);
    }

    const rLedMat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const rLed = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.015, 0.012), rLedMat);
    rLed.position.set(jackX + 0.048, py + 0.042, bayFaceZ - 0.012);
    root.add(rLed);
    portRearLeds[pd.portId] = rLed;

    const plug = createHorizontalRj45Plug(pd.color);
    plug.position.set(jackX, py, bayFaceZ - 0.012);
    plug.visible = false;
    plug.traverse((ch) => {
      ch.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    });
    root.add(plug);
    portPlugs[pd.portId] = plug;
  });

  // 4d. Round Bright Red On/Off Push Button (cy = 772)
  const onOffY = by(772);
  const onOffCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.014, 18), seamMat);
  onOffCollar.rotation.x = Math.PI / 2;
  onOffCollar.position.set(jackX, onOffY, bayFaceZ - 0.002);
  root.add(onOffCollar);

  const onOffPlunger = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.036, 18), redBtnMat);
  onOffPlunger.rotation.x = Math.PI / 2;
  onOffPlunger.position.set(jackX, onOffY, bayFaceZ - 0.015);
  onOffPlunger.castShadow = true;
  onOffPlunger.userData = { interactiveType: 'power_switch', label: 'Nút nguồn On/Off (Đỏ) — Click để Bật/Tắt' };
  root.add(onOffPlunger);

  // 4e. Bottom Black 12V Power Barrel Jack (cy = 895)
  const dcY = by(895);
  const dcHousing = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.105, 0.022), darkPlasticMat);
  dcHousing.position.set(jackX, dcY, bayFaceZ);
  root.add(dcHousing);

  const dcHole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.030, 0.030, 0.026, 16),
    new THREE.MeshStandardMaterial({ color: 0x04060a, roughness: 0.9 })
  );
  dcHole.rotation.x = Math.PI / 2;
  dcHole.position.set(jackX, dcY, bayFaceZ - 0.002);
  root.add(dcHole);

  const dcPin = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.028, 12), metalMat);
  dcPin.rotation.x = Math.PI / 2;
  dcPin.position.set(jackX, dcY, bayFaceZ - 0.004);
  root.add(dcPin);

  const powerCordPlug = createPowerCordPlugMesh();
  powerCordPlug.position.set(jackX, dcY, bayFaceZ - 0.010);
  root.add(powerCordPlug);

  return {
    root,
    frontLed,
    onOffPlunger,
    powerCordPlug,
    portPlugs,
    portRearLeds,
    bayFaceZ,
  };
}

export function getBe15000zCameraPreset(presetName) {
  switch (presetName) {
    case 'front':
      return { pos: [0.0, 1.25, 4.15], target: [0, 0.96, 0.0] };
    case 'rear':
      return { pos: [0.0, 1.20, -4.05], target: [0, 0.95, -0.05] };
    case 'side':
      return { pos: [-3.95, 1.22, 0.25], target: [0, 0.96, 0.0] };
    case 'iso':
    default:
      return { pos: [-2.45, 1.72, 2.95], target: [0, 0.96, 0.0] };
  }
}

export const BE15000Z_PRESET_BUTTONS = [
  { cam: 'iso', icon: '🧊', label: '3D', title: 'Góc nghiêng 3D' },
  { cam: 'front', icon: '👁️', label: 'Mặt Trước', title: 'Mặt trước (ZTE & Đèn trạng thái)' },
  { cam: 'rear', icon: '🔌', label: 'Mặt Sau', title: 'Mặt sau (WPS, Reset, WAN, LAN, On/Off & Power)' },
  { cam: 'side', icon: '🌬️', label: 'Mặt Hông', title: 'Mặt hông (Gân tản nhiệt & Tem ZXHN H6701Q)' },
];

export const BE15000Z_THUMB_CAMERA = {
  pos: [-1.95, 1.45, 2.40],
  target: [0, 0.92, 0.0],
};

function setLedColor(mesh, active, hexColor = 0x22c55e, intensity = 1.8) {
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

export function syncBe15000zState(assembly, node, links, elapsedSec = 0) {
  if (!assembly || !node) return;
  const isPwr = Boolean(node.power);
  const { frontLed, onOffPlunger, powerCordPlug, portPlugs, portRearLeds, bayFaceZ } = assembly;

  if (onOffPlunger) {
    onOffPlunger.position.z = isPwr ? (bayFaceZ - 0.012) : (bayFaceZ - 0.022);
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
    if (portId === 'WAN_25GE') return rawConnected.has('WAN_1GE') || rawConnected.has('WAN');
    if (portId === 'LAN_1GE') return rawConnected.has('LAN1_1GE') || rawConnected.has('LAN1') || rawConnected.has('LAN');
    return false;
  };

  let anyLinked = false;
  Object.entries(portPlugs || {}).forEach(([portId, plug]) => {
    const isPlugged = isPortPlugged(portId);
    if (isPlugged) anyLinked = true;
    plug.visible = isPlugged;
    if (portRearLeds[portId]) {
      setLedColor(portRearLeds[portId], isPwr && isPlugged, 0x22c55e, 1.8);
    }
  });

  if (frontLed) {
    if (isPwr && node.wpsActive) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 10);
      frontLed.material.color.setHex(0x38bdf8);
      frontLed.material.emissive.setHex(0x0ea5e9);
      frontLed.material.emissiveIntensity = 0.8 + pulse * 1.4;
    } else if (isPwr) {
      setLedColor(frontLed, true, anyLinked ? 0x22c55e : 0xf59e0b, 1.7);
    } else {
      setLedColor(frontLed, false);
    }
  }
}
