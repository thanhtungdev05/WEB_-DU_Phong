import * as THREE from 'three';

/**
 * Interactive 3D Hardware Model for FPT ONT AX3000S ('ax3000s') & AP AX3000S ('ax3000s_ap').
 * Modeled from physical unit reference photos:
 * - Sleek horizontal rounded-corner matte off-white body with 4x3 recessed front louver slots
 * - Smooth top deck with FPT logo, Hi FPT QR code, 1900 6600 / www.fpt.vn contact block,
 *   and full-width grey pill LED bar with 10 status indicators
 * - 5 articulated flat-blade white antennas (2 front-side flank antennas + 3 rear wall antennas)
 *   with slotted swivel knuckles that stand upright or fold flat backward
 * - Rear I/O panel (left-to-right when viewing rear):
 *   DC 12V jack, Mesh button, RST pinhole, WAN (blue RJ45 on AP) / PON (green SC/APC on ONT),
 *   center rear antenna, and 4 yellow RJ45 ports (LAN4, LAN3, LAN2, LAN1)
 */

function createRoundedSlabGeometry(width, height, depth, radius, smoothness = 6) {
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
    depth: Math.max(0.01, height - r * 0.25),
    bevelEnabled: true,
    bevelSegments: smoothness,
    steps: 1,
    bevelSize: Math.min(0.032, r * 0.22),
    bevelThickness: Math.min(0.022, r * 0.16),
    curveSegments: smoothness * 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

const LED_SLOTS_AP = [
  { key: 'power', label: 'Power' },
  { key: 'mesh', label: 'Mesh' },
  { key: 'wifi24', label: '2.4G' },
  { key: 'wifi5', label: '5G' },
  { key: 'LAN1_1GE', label: 'LAN1' },
  { key: 'LAN2_1GE', label: 'LAN2' },
  { key: 'LAN3_1GE', label: 'LAN3' },
  { key: 'LAN4_1GE', label: 'LAN4' },
  { key: 'WAN_1GE', label: 'WAN' },
  { key: 'inet', label: 'Internet' },
];

const LED_SLOTS_ONT = [
  { key: 'power', label: 'Power' },
  { key: 'mesh', label: 'Mesh' },
  { key: 'wifi24', label: '2.4G' },
  { key: 'wifi5', label: '5G' },
  { key: 'LAN1_1GE', label: 'LAN1' },
  { key: 'LAN2_1GE', label: 'LAN2' },
  { key: 'LAN3_1GE', label: 'LAN3' },
  { key: 'LAN4_1GE', label: 'LAN4' },
  { key: 'PON_GPON', label: 'PON' },
  { key: 'inet', label: 'Internet' },
];

function createTopDeckTexture(variant) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 600;
  const ctx = canvas.getContext('2d');

  // Matte off-white body base
  ctx.fillStyle = '#f3f1eb';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Very soft perimeter ambient vignette
  const vignette = ctx.createRadialGradient(512, 290, 210, 512, 300, 540);
  vignette.addColorStop(0, 'rgba(255,255,255,0.20)');
  vignette.addColorStop(1, 'rgba(210,205,195,0.16)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Center FPT Telecom geometric italic logo (matching photo 1 & photo 4)
  ctx.save();
  ctx.fillStyle = '#5f6368';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 900 54px Arial, sans-serif';
  ctx.fillText('FPT', 512, 268);
  ctx.restore();

  // Front-left QR code block + Hi FPT helper text
  ctx.save();
  const qrX = 114;
  const qrY = 368;
  const qrSize = 78;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8);
  ctx.fillStyle = '#1e293b';
  const cells = 13;
  const cw = qrSize / cells;
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const isFinder =
        (r < 4 && c < 4) ||
        (r < 4 && c >= cells - 4) ||
        (r >= cells - 4 && c < 4);
      const isCenterDot = r >= 5 && r <= 7 && c >= 5 && c <= 7;
      const hash = ((r * 31 + c * 17) ^ (r * c + 11)) % 7;
      if (isFinder) {
        const edge =
          r === 0 || c === 0 || r === 3 || c === 3 ||
          r === cells - 1 || c === cells - 1 || r === cells - 4 || c === cells - 4;
        const inner = (r === 1 || r === 2 || r === cells - 3 || r === cells - 2) &&
                      (c === 1 || c === 2 || c === cells - 3 || c === cells - 2);
        if (edge || inner) ctx.fillRect(qrX + c * cw, qrY + r * cw, cw + 0.4, cw + 0.4);
      } else if (!isCenterDot && hash < 4) {
        ctx.fillRect(qrX + c * cw, qrY + r * cw, cw + 0.4, cw + 0.4);
      }
    }
  }
  // Tiny blue Hi FPT emblem in center of QR
  ctx.fillStyle = '#0284c7';
  ctx.beginPath();
  ctx.arc(qrX + qrSize / 2, qrY + qrSize / 2, 7.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#64748b';
  ctx.font = '600 13px Arial, sans-serif';
  ctx.fillText('Tải app Hi FPT', qrX + qrSize + 14, qrY + 34);
  ctx.fillText('để được phục vụ 24/7', qrX + qrSize + 14, qrY + 52);
  ctx.restore();

  // Front-right hotline & website block with crisp vector icons (matching Photo 1 & Photo 4)
  ctx.save();
  ctx.strokeStyle = '#64748b';
  ctx.fillStyle = '#64748b';
  ctx.lineWidth = 2.2;

  // Handset icon next to 1900 6600
  ctx.beginPath();
  ctx.moveTo(648, 404);
  ctx.quadraticCurveTo(645, 412, 654, 417);
  ctx.lineTo(660, 414);
  ctx.lineTo(657, 410);
  ctx.lineTo(653, 411);
  ctx.lineTo(651, 407);
  ctx.lineTo(653, 403);
  ctx.closePath();
  ctx.fill();

  // Globe icon next to www.fpt.vn
  const gx = 653;
  const gy = 442;
  ctx.beginPath();
  ctx.arc(gx, gy, 8.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(gx, gy, 4.2, 8.5, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(gx - 8.5, gy);
  ctx.lineTo(gx + 8.5, gy);
  ctx.stroke();

  ctx.font = '700 20px Arial, sans-serif';
  ctx.fillText('1900 6600', 670, 415);
  ctx.font = '600 19px Arial, sans-serif';
  ctx.fillText('www.fpt.vn', 670, 447);
  ctx.restore();

  // Full-width light-grey rounded pill LED bar (matching photo 1 & photo 4)
  ctx.save();
  const barX = 96;
  const barY = 504;
  const barW = 832;
  const barH = 42;
  ctx.fillStyle = '#b4b8bd';
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, barH / 2);
  ctx.fill();

  const slots = variant === 'ont' ? LED_SLOTS_ONT : LED_SLOTS_AP;
  const padX = 56;
  const spanW = barW - padX * 2;
  ctx.textAlign = 'center';
  ctx.font = '700 13px Arial, sans-serif';

  slots.forEach((slot, i) => {
    const lx = barX + padX + (i / (slots.length - 1)) * spanW;
    // Recessed dark pinhole ring
    ctx.fillStyle = '#4b5563';
    ctx.beginPath();
    ctx.arc(lx, barY + 13, 3.6, 0, Math.PI * 2);
    ctx.fill();
    // Crisp dark label under LED
    ctx.fillStyle = '#1f2937';
    ctx.fillText(slot.label, lx, barY + 34);
  });
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createFrontVentTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#eceae3';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 4 horizontal groups x 3 vertical stacked slit vents (matching Photo 1 & Photo 2)
  const cols = 4;
  const rows = 3;
  const marginX = 56;
  const gapX = 34;
  const slotW = (canvas.width - marginX * 2 - gapX * (cols - 1)) / cols;
  const slotH = 16;
  const startY = 40;
  const stepY = 30;

  for (let c = 0; c < cols; c++) {
    const x = marginX + c * (slotW + gapX);
    for (let r = 0; r < rows; r++) {
      const y = startY + r * stepY;
      ctx.fillStyle = '#c5c1b6';
      ctx.beginPath();
      ctx.roundRect(x - 2, y - 2, slotW + 4, slotH + 4, 6);
      ctx.fill();

      ctx.fillStyle = '#3f4247';
      ctx.beginPath();
      ctx.roundRect(x, y, slotW, slotH, 5);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createSideVentTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 140;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#eceae3';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle side louver slits toward rear of side wall (visible in Photo 2)
  const rows = 3;
  const cols = 2;
  const slotW = 110;
  const slotH = 14;
  const gapX = 28;
  const startX = 128;
  for (let c = 0; c < cols; c++) {
    const x = startX + c * (slotW + gapX);
    for (let r = 0; r < rows; r++) {
      const y = 38 + r * 26;
      ctx.fillStyle = '#c5c1b6';
      ctx.beginPath();
      ctx.roundRect(x - 2, y - 2, slotW + 4, slotH + 4, 5);
      ctx.fill();
      ctx.fillStyle = '#3f4247';
      ctx.beginPath();
      ctx.roundRect(x, y, slotW, slotH, 4);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createRearSilkscreenTexture(variant) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 200;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#eceae3';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Rear face labels left-to-right when viewed from behind (-Z):
  // Note: rearW = 1.82 -> canvas X=0..1024 maps +0.91..-0.91 world X
  ctx.fillStyle = '#334155';
  ctx.textAlign = 'center';
  ctx.font = '700 24px Arial, sans-serif';

  const labelY = 172;
  const entries = [
    { x: 107, text: 'DC 12V' },
    { x: 219, text: 'Mesh' },
    { x: 281, text: 'RST' },
    { x: 371, text: variant === 'ont' ? 'PON' : 'WAN' },
    { x: 647, text: 'LAN4' },
    { x: 737, text: 'LAN3' },
    { x: 827, text: 'LAN2' },
    { x: 917, text: 'LAN1' },
  ];
  entries.forEach((e) => ctx.fillText(e.text, e.x, labelY));

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createBladeAntenna(bodyMat, jointMat, length = 1.18, bladeYaw = 0) {
  const pivot = new THREE.Group();
  const holder = new THREE.Group();
  holder.rotation.y = bladeYaw;
  pivot.add(holder);

  // Articulated swivel knuckle at base (with center slot matching Photo 4 hinge fork)
  const pinGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.072, 16);
  pinGeo.rotateZ(Math.PI / 2);
  const pin = new THREE.Mesh(pinGeo, jointMat);
  holder.add(pin);

  const forkLeft = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.088, 0.056), jointMat);
  forkLeft.position.set(-0.024, 0.044, 0);
  holder.add(forkLeft);

  const forkRight = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.088, 0.056), jointMat);
  forkRight.position.set(0.024, 0.044, 0);
  holder.add(forkRight);

  // Collar above hinge
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.042, 0.052), bodyMat);
  collar.position.set(0, 0.105, 0);
  holder.add(collar);

  // Slim tapered paddle blade with rounded stadium silhouette
  const bladeH = length - 0.14;
  const hwBot = 0.042;
  const hwTop = 0.036;
  const capRadius = hwTop;
  const straightH = bladeH - capRadius;

  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-hwBot, 0);
  bladeShape.lineTo(hwBot, 0);
  bladeShape.lineTo(hwTop, straightH);
  bladeShape.absarc(0, straightH, capRadius, 0, Math.PI, false);
  bladeShape.lineTo(-hwBot, 0);

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.030,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    curveSegments: 12,
  });
  bladeGeo.translate(0, 0, -0.015);
  const blade = new THREE.Mesh(bladeGeo, bodyMat);
  blade.position.set(0, 0.125, 0);
  blade.castShadow = true;
  holder.add(blade);

  return pivot;
}

function createRj45PlugMesh(colorHex = 0x38bdf8) {
  const g = new THREE.Group();
  const boot = new THREE.Mesh(
    new THREE.BoxGeometry(0.076, 0.056, 0.088),
    new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.42 })
  );
  boot.position.set(0, 0, -0.044);
  g.add(boot);

  const latch = new THREE.Mesh(
    new THREE.BoxGeometry(0.028, 0.012, 0.056),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3, transparent: true, opacity: 0.78 })
  );
  latch.position.set(0, 0.032, -0.036);
  g.add(latch);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.088),
    new THREE.Vector3(0, -0.02, -0.18),
    new THREE.Vector3(0, -0.07, -0.32),
  ]);
  const cord = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 12, 0.016, 8, false),
    new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.55 })
  );
  g.add(cord);
  return g;
}

function createScApcFiberPlugMesh() {
  const g = new THREE.Group();
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.35 });
  const whiteBootMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.054, 0.095), greenMat);
  body.position.set(0, 0, -0.048);
  g.add(body);

  const strain = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.020, 0.056, 12), whiteBootMat);
  strain.rotation.x = Math.PI / 2;
  strain.position.set(0, 0, -0.120);
  g.add(strain);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.145),
    new THREE.Vector3(0, -0.03, -0.24),
    new THREE.Vector3(0.05, -0.08, -0.35),
  ]);
  const fiberCord = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 12, 0.010, 8, false),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42 })
  );
  g.add(fiberCord);
  return g;
}

function createPowerCordPlugMesh() {
  const g = new THREE.Group();
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55 });
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.068, 16), blackMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0, -0.034);
  g.add(collar);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.068),
    new THREE.Vector3(0, -0.02, -0.16),
    new THREE.Vector3(0.04, -0.08, -0.30),
  ]);
  const cord = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.013, 8, false), blackMat);
  g.add(cord);
  return g;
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

function buildAx3000sAssembly(variant = 'ap') {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf3f1eb, roughness: 0.44, metalness: 0.02 });
  const jointMat = new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.46, metalness: 0.02 });
  const seamMat = new THREE.MeshStandardMaterial({ color: 0xd8d5cc, roughness: 0.6 });
  const footMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.78 });
  const darkPlasticMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.72 });
  const yellowPortMat = new THREE.MeshStandardMaterial({ color: 0xd4a115, roughness: 0.38, metalness: 0.06 });
  const blueWanMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.36, metalness: 0.06 });
  const greenPonMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.36, metalness: 0.06 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.8 });
  const goldPinMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.28, metalness: 0.85 });

  // 1. 4 corner rubber feet on bottom (matching Photo 2)
  const footGeo = new THREE.CylinderGeometry(0.052, 0.044, 0.024, 16);
  [
    [-0.78, -0.40],
    [0.78, -0.40],
    [-0.78, 0.40],
    [0.78, 0.40],
  ].forEach(([fx, fz]) => {
    const foot = new THREE.Mesh(footGeo, footMat);
    foot.position.set(fx, 0.012, fz);
    root.add(foot);
  });

  // 2. Main Body Chassis (Width 2.04, Depth 1.24, Height ~0.255)
  const lowerGeo = createRoundedSlabGeometry(2.02, 0.165, 1.22, 0.175, 6);
  const lowerMesh = new THREE.Mesh(lowerGeo, bodyMat);
  lowerMesh.position.y = 0.104;
  lowerMesh.castShadow = true;
  lowerMesh.receiveShadow = true;
  root.add(lowerMesh);

  const seamMesh = new THREE.Mesh(createRoundedSlabGeometry(2.00, 0.024, 1.20, 0.17, 4), seamMat);
  seamMesh.position.y = 0.194;
  root.add(seamMesh);

  const upperGeo = createRoundedSlabGeometry(2.04, 0.068, 1.24, 0.18, 6);
  const upperMesh = new THREE.Mesh(upperGeo, bodyMat);
  upperMesh.position.y = 0.232;
  upperMesh.castShadow = true;
  upperMesh.receiveShadow = true;
  root.add(upperMesh);

  const upperHalfH = 0.068 / 2;
  const topY = 0.232 + upperHalfH + 0.012; // Exact outer lid surface (~0.278)

  // 3. Top Deck Decal + 10 Status LEDs
  const deckW = 1.82;
  const deckD = 1.06;
  const topDeck = new THREE.Mesh(
    new THREE.PlaneGeometry(deckW, deckD),
    new THREE.MeshStandardMaterial({
      map: createTopDeckTexture(variant),
      roughness: 0.46,
      metalness: 0.02,
    })
  );
  topDeck.rotation.x = -Math.PI / 2;
  topDeck.position.set(0, topY, 0);
  topDeck.receiveShadow = true;
  root.add(topDeck);

  // Place 10 physical 3D pinhole LED dots matching canvas grey pill bar coordinates:
  // barX=96..928 (span=832), padX=56 => x_c in [152..872], y_c = 517 out of 600
  const leds = {};
  const slots = variant === 'ont' ? LED_SLOTS_ONT : LED_SLOTS_AP;
  const ledZ = -deckD / 2 + (517 / 600) * deckD;
  const ledGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.008, 12);

  slots.forEach((slot, i) => {
    const cx = 152 + (i / (slots.length - 1)) * 720;
    const lx = -deckW / 2 + (cx / 1024) * deckW;
    const mat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    const dot = new THREE.Mesh(ledGeo, mat);
    dot.position.set(lx, topY + 0.003, ledZ);
    root.add(dot);
    leds[slot.key] = dot;
  });

  // 4. Front 4x3 Louver Grille (+Z = +0.645) & Side Vent Louvers (±X = ±1.045)
  // lowerMesh outer wall sits at half-width 1.01 + bevelSize 0.032 = 1.042, half-depth 0.61 + 0.032 = 0.642
  const frontVent = new THREE.Mesh(
    new THREE.PlaneGeometry(1.66, 0.134),
    new THREE.MeshStandardMaterial({
      map: createFrontVentTexture(),
      roughness: 0.52,
      metalness: 0.02,
    })
  );
  frontVent.position.set(0, 0.105, 0.645);
  root.add(frontVent);

  const sideVentMat = new THREE.MeshStandardMaterial({
    map: createSideVentTexture(),
    roughness: 0.52,
    metalness: 0.02,
  });
  const leftSideVent = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.128), sideVentMat);
  leftSideVent.rotation.y = -Math.PI / 2;
  leftSideVent.position.set(-1.045, 0.105, -0.05);
  root.add(leftSideVent);

  const rightSideVent = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.128), sideVentMat);
  rightSideVent.rotation.y = Math.PI / 2;
  rightSideVent.position.set(1.045, 0.105, -0.05);
  root.add(rightSideVent);

  // 5. Rear I/O Panel (-Z = -0.645), mapped left-to-right when viewed from rear
  const rearW = 1.82;
  const rearY = 0.106;
  const rearZ = -0.645;
  const rearPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(rearW, 0.156),
    new THREE.MeshStandardMaterial({
      map: createRearSilkscreenTexture(variant),
      roughness: 0.48,
      metalness: 0.02,
    })
  );
  rearPanel.rotation.y = Math.PI;
  rearPanel.position.set(0, rearY, rearZ);
  root.add(rearPanel);

  // Map canvas X [0..1024] -> world X [+0.91..-0.91] when viewed from -Z
  const cxToRearX = (cx) => rearW / 2 - (cx / 1024) * rearW;

  // 5a. DC 12V Barrel Power Jack (cx = 107 -> +0.720)
  const dcX = cxToRearX(107);
  const dcBox = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.095, 0.024), darkPlasticMat);
  dcBox.position.set(dcX, 0.132, rearZ + 0.002);
  dcBox.userData = { interactiveType: 'power_switch', label: 'Nguồn DC 12V — Click để Bật/Tắt nguồn thiết bị' };
  root.add(dcBox);

  const dcHole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.030, 0.030, 0.028, 16),
    new THREE.MeshStandardMaterial({ color: 0x05070c, roughness: 0.9 })
  );
  dcHole.rotation.x = Math.PI / 2;
  dcHole.position.set(dcX, 0.132, rearZ - 0.001);
  dcHole.userData = { interactiveType: 'power_switch', label: 'Nguồn DC 12V — Click để Bật/Tắt nguồn thiết bị' };
  root.add(dcHole);

  const dcPin = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.032, 10), metalMat);
  dcPin.rotation.x = Math.PI / 2;
  dcPin.position.set(dcX, 0.132, rearZ - 0.002);
  root.add(dcPin);

  const powerCordPlug = createPowerCordPlugMesh();
  powerCordPlug.position.set(dcX, 0.132, rearZ - 0.010);
  root.add(powerCordPlug);

  // 5b. Vertical Oval White Mesh / WPS Button (cx = 219 -> +0.521)
  const meshBtnX = cxToRearX(219);
  const meshRecess = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.088, 0.016), seamMat);
  meshRecess.position.set(meshBtnX, 0.134, rearZ + 0.002);
  root.add(meshRecess);

  const meshBtn = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.038, 6, 12), bodyMat);
  meshBtn.position.set(meshBtnX, 0.134, rearZ - 0.012);
  meshBtn.castShadow = true;
  meshBtn.userData = { interactiveType: 'wps', label: 'Nút Mesh / WPS — Nhấn để ghép cặp EasyMesh' };
  root.add(meshBtn);

  // 5c. RST Pinhole (cx = 281 -> +0.411)
  const rstX = cxToRearX(281);
  const rstHole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.010, 0.010, 0.020, 12),
    darkPlasticMat
  );
  rstHole.rotation.x = Math.PI / 2;
  rstHole.position.set(rstX, 0.148, rearZ + 0.001);
  root.add(rstHole);

  const portPlugs = {};
  const portHitboxes = {};
  const portRearLeds = {};

  // 5d. Uplink Port at cx = 371 -> +0.251: Green SC/APC PON (ONT) OR Blue RJ45 WAN (AP)
  const uplinkX = cxToRearX(371);
  if (variant === 'ont') {
    const ponHousing = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.100, 0.026), greenPonMat);
    ponHousing.position.set(uplinkX, 0.132, rearZ + 0.002);
    ponHousing.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC)' };
    root.add(ponHousing);

    const ponCavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.072, 0.062, 0.030),
      new THREE.MeshStandardMaterial({ color: 0x022c22, roughness: 0.85 })
    );
    ponCavity.position.set(uplinkX, 0.132, rearZ);
    ponCavity.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC)' };
    root.add(ponCavity);
    portHitboxes.PON_GPON = ponCavity;

    const rLedMat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const rLed = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.010, 0.012), rLedMat);
    rLed.position.set(uplinkX - 0.036, 0.170, rearZ - 0.014);
    root.add(rLed);
    portRearLeds.PON_GPON = rLed;

    const ponPlug = createScApcFiberPlugMesh();
    ponPlug.position.set(uplinkX, 0.132, rearZ - 0.010);
    ponPlug.visible = false;
    ponPlug.traverse((ch) => {
      ch.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (GPON SC/APC)' };
    });
    root.add(ponPlug);
    portPlugs.PON_GPON = ponPlug;
  } else {
    const wanHousing = new THREE.Mesh(new THREE.BoxGeometry(0.128, 0.106, 0.026), blueWanMat);
    wanHousing.position.set(uplinkX, 0.132, rearZ + 0.002);
    wanHousing.userData = { interactiveType: 'port', portId: 'WAN_1GE', label: 'Cổng WAN (1GE)' };
    root.add(wanHousing);

    const wanCavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.096, 0.076, 0.030),
      new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.85 })
    );
    wanCavity.position.set(uplinkX, 0.130, rearZ);
    wanCavity.userData = { interactiveType: 'port', portId: 'WAN_1GE', label: 'Cổng WAN (1GE)' };
    root.add(wanCavity);
    portHitboxes.WAN_1GE = wanCavity;

    for (let pinIdx = -3; pinIdx <= 3; pinIdx++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.015, 0.020), goldPinMat);
      pin.position.set(uplinkX + pinIdx * 0.010, 0.155, rearZ + 0.004);
      root.add(pin);
    }

    const rLedMat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const rLed = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.010, 0.012), rLedMat);
    rLed.position.set(uplinkX - 0.044, 0.174, rearZ - 0.014);
    root.add(rLed);
    portRearLeds.WAN_1GE = rLed;

    const wanPlug = createRj45PlugMesh(0x38bdf8);
    wanPlug.position.set(uplinkX, 0.130, rearZ - 0.010);
    wanPlug.visible = false;
    wanPlug.traverse((ch) => {
      ch.userData = { interactiveType: 'port', portId: 'WAN_1GE', label: 'Cổng WAN (1GE)' };
    });
    root.add(wanPlug);
    portPlugs.WAN_1GE = wanPlug;
  }

  // 5e. Yellow 4-Port RJ45 Bank: LAN4 (647), LAN3 (737), LAN2 (827), LAN1 (917)
  const bankLeftX = cxToRearX(602);
  const bankRightX = cxToRearX(962);
  const bankCenterX = (bankLeftX + bankRightX) / 2;
  const bankWidth = Math.abs(bankLeftX - bankRightX);

  const lanBank = new THREE.Mesh(new THREE.BoxGeometry(bankWidth, 0.106, 0.026), yellowPortMat);
  lanBank.position.set(bankCenterX, 0.132, rearZ + 0.002);
  lanBank.castShadow = true;
  root.add(lanBank);

  const lanDefs = [
    { portId: 'LAN4_1GE', cx: 647, label: 'Cổng LAN4 (1GE)', color: 0x64748b, enabled: variant === 'ap' },
    { portId: 'LAN3_1GE', cx: 737, label: 'Cổng LAN3 (1GE)', color: 0x0ea5e9, enabled: variant === 'ap' },
    { portId: 'LAN2_1GE', cx: 827, label: 'Cổng LAN2 (1GE)', color: 0x2563eb, enabled: true },
    { portId: 'LAN1_1GE', cx: 917, label: 'Cổng LAN1 (1GE)', color: 0x10b981, enabled: true },
  ];

  lanDefs.forEach((pd) => {
    const px = cxToRearX(pd.cx);
    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.092, 0.074, 0.030),
      new THREE.MeshStandardMaterial({ color: pd.enabled ? 0x090d16 : 0x1f2937, roughness: 0.85 })
    );
    cavity.position.set(px, 0.130, rearZ);
    if (pd.enabled) {
      cavity.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    }
    root.add(cavity);
    portHitboxes[pd.portId] = cavity;

    for (let pinIdx = -3; pinIdx <= 3; pinIdx++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.015, 0.018), goldPinMat);
      pin.position.set(px + pinIdx * 0.010, 0.154, rearZ + 0.004);
      root.add(pin);
    }

    const rLedMat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const rLed = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.009, 0.012), rLedMat);
    rLed.position.set(px - 0.036, 0.174, rearZ - 0.014);
    root.add(rLed);
    portRearLeds[pd.portId] = rLed;

    const plug = createRj45PlugMesh(pd.color);
    plug.position.set(px, 0.130, rearZ - 0.010);
    plug.visible = false;
    if (pd.enabled) {
      plug.traverse((ch) => {
        ch.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
      });
    }
    root.add(plug);
    portPlugs[pd.portId] = plug;
  });

  // 6. Five Articulated Flat-Blade Antennas (Photos 1, 2, 3, 4)
  // 6a. Two Side-Flank Antennas mounted near front-left and front-right corners
  const sideStubGeo = new THREE.CylinderGeometry(0.022, 0.024, 0.070, 14);
  sideStubGeo.rotateZ(Math.PI / 2);

  const sideLeftStub = new THREE.Mesh(sideStubGeo, jointMat);
  sideLeftStub.position.set(-1.045, 0.145, 0.28);
  root.add(sideLeftStub);

  const antSideLeft = createBladeAntenna(bodyMat, jointMat, 1.16, Math.PI / 2);
  antSideLeft.position.set(-1.095, 0.145, 0.28);
  antSideLeft.rotation.set(0, 0, 0.075);
  root.add(antSideLeft);

  const sideRightStub = new THREE.Mesh(sideStubGeo, jointMat);
  sideRightStub.position.set(1.045, 0.145, 0.28);
  root.add(sideRightStub);

  const antSideRight = createBladeAntenna(bodyMat, jointMat, 1.16, -Math.PI / 2);
  antSideRight.position.set(1.095, 0.145, 0.28);
  antSideRight.rotation.set(0, 0, -0.075);
  root.add(antSideRight);

  // 6b. Three Rear-Edge Antennas (rear-left, rear-center between WAN/PON & LAN4, rear-right)
  const rearStubGeo = new THREE.CylinderGeometry(0.022, 0.024, 0.075, 14);
  rearStubGeo.rotateX(Math.PI / 2);

  const makeRearAntenna = (rx, rzSplay) => {
    const stub = new THREE.Mesh(rearStubGeo, jointMat);
    stub.position.set(rx, 0.155, -0.652);
    root.add(stub);

    const ant = createBladeAntenna(bodyMat, jointMat, 1.24);
    ant.position.set(rx, 0.155, -0.705);
    ant.rotation.set(0, 0, rzSplay);
    root.add(ant);
    return ant;
  };

  // Outer rear antennas sit at the far left/right rear corners (outside DC 12V and LAN1)
  const antRearLeft = makeRearAntenna(-0.92, 0.055);
  const antRearCenter = makeRearAntenna(0.0, 0.0);
  const antRearRight = makeRearAntenna(0.92, -0.055);

  return {
    root,
    variant,
    leds,
    powerCordPlug,
    portPlugs,
    portHitboxes,
    portRearLeds,
    antSideLeft,
    antSideRight,
    antRearLeft,
    antRearCenter,
    antRearRight,
  };
}

export function buildAx3000sOntAssembly() {
  return buildAx3000sAssembly('ont');
}

export function buildAx3000sApAssembly() {
  return buildAx3000sAssembly('ap');
}

export function getAx3000sCameraPreset(presetName) {
  switch (presetName) {
    case 'front':
      return { pos: [0.0, 1.08, 3.85], target: [0, 0.66, -0.08] };
    case 'rear':
      return { pos: [0.0, 0.88, -3.75], target: [0, 0.64, -0.10] };
    case 'top':
      return { pos: [0.0, 4.75, 0.25], target: [0, 0.20, -0.48] };
    case 'iso':
    default:
      return { pos: [2.30, 1.72, 3.05], target: [0, 0.64, -0.08] };
  }
}

export const AX3000S_PRESET_BUTTONS = [
  { cam: 'iso', icon: '🧊', label: '3D', title: 'Góc nghiêng 3D' },
  { cam: 'front', icon: '👁️', label: 'Mặt Trước', title: 'Mặt trước (FPT, QR & Dải LED)' },
  { cam: 'rear', icon: '🔌', label: 'Mặt Sau', title: 'Mặt sau (DC 12V, Mesh, WAN/PON & LAN1-4)' },
  { cam: 'top', icon: '📐', label: 'Nhìn Trên', title: 'Mặt trên (5 ăng-ten & Logo FPT)' },
  { action: 'antennas', icon: '📡', label: 'Ăng-ten', title: 'Dựng đứng / Gập phẳng 5 ăng-ten' },
];

export const AX3000S_THUMB_CAMERA = {
  pos: [2.05, 1.50, 2.65],
  target: [0, 0.56, -0.08],
};

export function animateAx3000sAntennas(assembly, antennaMode, dt) {
  if (!assembly || !assembly.antSideLeft || !assembly.antRearCenter) return;
  const k = Math.min(1, dt * 8);
  const folded = antennaMode === 'folded';
  const targetX = folded ? -Math.PI * 0.49 : 0;

  assembly.antSideLeft.rotation.x += (targetX - assembly.antSideLeft.rotation.x) * k;
  assembly.antSideLeft.rotation.z += ((folded ? 0 : 0.075) - assembly.antSideLeft.rotation.z) * k;

  assembly.antSideRight.rotation.x += (targetX - assembly.antSideRight.rotation.x) * k;
  assembly.antSideRight.rotation.z += ((folded ? 0 : -0.075) - assembly.antSideRight.rotation.z) * k;

  assembly.antRearLeft.rotation.x += (targetX - assembly.antRearLeft.rotation.x) * k;
  assembly.antRearLeft.rotation.z += ((folded ? 0 : 0.055) - assembly.antRearLeft.rotation.z) * k;

  assembly.antRearCenter.rotation.x += (targetX - assembly.antRearCenter.rotation.x) * k;

  assembly.antRearRight.rotation.x += (targetX - assembly.antRearRight.rotation.x) * k;
  assembly.antRearRight.rotation.z += ((folded ? 0 : -0.055) - assembly.antRearRight.rotation.z) * k;
}

export function syncAx3000sState(assembly, node, links, elapsedSec = 0) {
  if (!assembly || !node) return;
  const isPwr = Boolean(node.power);
  const { variant, leds, powerCordPlug, portPlugs, portRearLeds } = assembly;

  if (powerCordPlug) {
    powerCordPlug.visible = isPwr;
  }

  const rawConnected = new Set();
  (links || []).forEach((l) => {
    if (l.srcId === node.id && l.srcPort) rawConnected.add(l.srcPort);
    if (l.tgtId === node.id && l.tgtPort) rawConnected.add(l.tgtPort);
  });

  const hasPort = (portId) => {
    if (rawConnected.has(portId)) return true;
    const base = portId.replace(/_1GE$/, '').replace(/_GPON$/, '');
    return rawConnected.has(base);
  };

  Object.entries(portPlugs || {}).forEach(([portId, plug]) => {
    const isPlugged = hasPort(portId);
    plug.visible = isPlugged;
    setLedColor(leds[portId], isPwr && isPlugged, 0x22c55e, 1.5);
    setLedColor(portRearLeds[portId], isPwr && isPlugged, 0x22c55e, 1.8);
  });

  const meshEnabled = !(node.firmwareConfig && node.firmwareConfig.meshEnabled === false);
  setLedColor(leds.power, isPwr, 0x22c55e, 1.7);
  setLedColor(leds.wifi24, isPwr, 0x22c55e, 1.4);
  setLedColor(leds.wifi5, isPwr, 0x22c55e, 1.4);

  if (variant === 'ont') {
    const ponLinked = hasPort('PON_GPON');
    setLedColor(leds.PON_GPON, isPwr, ponLinked ? 0x22c55e : 0xef4444, 1.6);
    setLedColor(leds.inet, isPwr && ponLinked, 0x22c55e, 1.5);
  } else {
    const wanLinked = hasPort('WAN_1GE');
    const anyLanLinked = hasPort('LAN1_1GE') || hasPort('LAN2_1GE') || hasPort('LAN3_1GE') || hasPort('LAN4_1GE');
    setLedColor(leds.WAN_1GE, isPwr && wanLinked, 0x22c55e, 1.5);
    setLedColor(leds.inet, isPwr && (wanLinked || anyLanLinked), 0x22c55e, 1.5);
  }

  if (leds.mesh) {
    if (isPwr && node.wpsActive) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 10);
      leds.mesh.material.color.setHex(0x38bdf8);
      leds.mesh.material.emissive.setHex(0x0ea5e9);
      leds.mesh.material.emissiveIntensity = 0.8 + pulse * 1.4;
    } else {
      setLedColor(leds.mesh, isPwr && meshEnabled, 0x22c55e, 1.5);
    }
  }
}
