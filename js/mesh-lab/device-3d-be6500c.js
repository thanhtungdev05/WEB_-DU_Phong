import * as THREE from 'three';

/**
 * Interactive 3D Hardware Model for FPT AP Mesh Wi-Fi 7 BE6500C ('be6500c').
 * Modeled from the 6-angle physical reference photos:
 * - Upright stadium/capsule-profile matte off-white tower with center parting seam
 * - Top cap: raised stadium bezel enclosing dense slotted louver grille
 * - Front curved spine: raised vertical pill island with vertical FPT logo,
 *   3 labeled LEDs (Wi-Fi, NET, PWR), and Wi-Fi 7 emblem at base
 * - Right flank: Hi FPT QR sticker, 1900 6600 & www.fpt.vn
 * - Rear spine bay (top to bottom): horizontal white Mesh button, vertical black
 *   4-port RJ45 bank (LAN3, LAN2, LAN1, WAN 2.5G), and bottom DC 12V barrel jack
 * - Underside: molded arch bumpers, twin cooling slot grids, Reset pinhole,
 *   and center specification label (Mesh Router BE6500C)
 */

function createStadiumTowerGeometry(width, height, depth, smoothness = 8) {
  const r = width / 2;
  const hz = Math.max(0.01, depth / 2 - r);
  const shape = new THREE.Shape();

  shape.moveTo(r, -hz);
  shape.lineTo(r, hz);
  shape.absarc(0, hz, r, 0, Math.PI, false);
  shape.lineTo(-r, -hz);
  shape.absarc(0, -hz, r, Math.PI, Math.PI * 2, false);

  const bevel = 0.024;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, height - bevel * 2),
    bevelEnabled: true,
    bevelSegments: smoothness,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
    curveSegments: 28,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

function createStadiumShape(width, depth) {
  const r = width / 2;
  const hz = Math.max(0.005, depth / 2 - r);
  const s = new THREE.Shape();
  s.moveTo(r, -hz);
  s.lineTo(r, hz);
  s.absarc(0, hz, r, 0, Math.PI, false);
  s.lineTo(-r, -hz);
  s.absarc(0, -hz, r, Math.PI, Math.PI * 2, false);
  return s;
}

function createTopGrilleTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#eeece5';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle recessed inner floor tone
  const grad = ctx.createRadialGradient(256, 512, 80, 256, 512, 520);
  grad.addColorStop(0, '#f3f1eb');
  grad.addColorStop(1, '#dedbd2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Dense horizontal louver rows covering the stadium plateau (matching Photo 2 left)
  const cols = 11;
  const rows = 31;
  const marginX = 56;
  const marginY = 48;
  const usableW = canvas.width - marginX * 2;
  const usableH = canvas.height - marginY * 2;
  const slotW = (usableW / cols) * 0.72;
  const slotH = 14;
  const centerX = canvas.width / 2;
  const centerY = canvas.height / 2;
  const radX = 216;
  const straightHalfY = 260;

  for (let r = 0; r < rows; r++) {
    const cy = marginY + (r + 0.5) * (usableH / rows);
    const dyStraight = Math.max(0, Math.abs(cy - centerY) - straightHalfY);
    for (let c = 0; c < cols; c++) {
      const cx = marginX + (c + 0.5) * (usableW / cols);
      const dx = Math.abs(cx - centerX);
      // Clip smoothly inside stadium silhouette
      if (Math.hypot(dx / radX, dyStraight / radX) > 0.94) continue;

      ctx.fillStyle = '#c2bfb5';
      ctx.beginPath();
      ctx.roundRect(cx - slotW / 2 - 1, cy - slotH / 2 - 1, slotW + 2, slotH + 2, 4);
      ctx.fill();

      ctx.fillStyle = '#6c6a64';
      ctx.beginPath();
      ctx.roundRect(cx - slotW / 2, cy - slotH / 2, slotW, slotH, 3);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createFrontIslandTexture(variant = 'ap') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f2f0ea';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Faint vertical parting seam top & bottom beyond pill ends
  ctx.strokeStyle = '#d1cdc2';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 72);
  ctx.moveTo(128, 964);
  ctx.lineTo(128, 1024);
  ctx.stroke();

  // Raised pill-shaped vertical island outline matching photo
  ctx.fillStyle = '#f5f4ef';
  ctx.strokeStyle = '#cfcbc0';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(22, 72, canvas.width - 44, 892, 106);
  ctx.fill();
  ctx.stroke();

  // Vertical italic FPT logo rotated -90 deg (reading bottom-to-top)
  ctx.save();
  ctx.translate(128, 224);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#5f6368';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 900 62px Arial, sans-serif';
  ctx.fillText('FPT', 0, 0);
  ctx.restore();

  // ONT: NET, PWR, Wi-Fi (top-to-bottom); AP: Wi-Fi, NET, PWR (top-to-bottom)
  const indicators = variant === 'ont'
    ? [
        { label: 'NET', labelY: 526, dotY: 552 },
        { label: 'PWR', labelY: 640, dotY: 666 },
        { label: 'Wi-Fi', labelY: 754, dotY: 780 },
      ]
    : [
        { label: 'Wi-Fi', labelY: 526, dotY: 552 },
        { label: 'NET', labelY: 640, dotY: 666 },
        { label: 'PWR', labelY: 754, dotY: 780 },
      ];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 24px Arial, sans-serif';
  indicators.forEach((ind) => {
    ctx.fillStyle = '#3f444d';
    ctx.fillText(ind.label, 128, ind.labelY);
    ctx.fillStyle = '#4b5563';
    ctx.beginPath();
    ctx.arc(128, ind.dotY, 5.5, 0, Math.PI * 2);
    ctx.fill();
  });

  // Bottom Wi-Fi 7 badge (signal waves + bold 7)
  ctx.save();
  const wx = 128;
  const wy = 900;
  ctx.strokeStyle = '#3f444d';
  ctx.lineCap = 'round';
  ctx.lineWidth = 4.5;
  [24, 17, 10].forEach((rad) => {
    ctx.beginPath();
    ctx.arc(wx - 4, wy + 12, rad, -Math.PI * 0.85, -Math.PI * 0.18);
    ctx.stroke();
  });
  ctx.fillStyle = '#3f444d';
  ctx.font = '900 32px Arial, sans-serif';
  ctx.fillText('7', wx + 12, wy + 4);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createSideStickerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f2f0ea';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Centered Hi-FPT vertical QR block (matching Image 1 Center right flank)
  const cx = 256;
  ctx.fillStyle = '#4b5563';
  ctx.textAlign = 'center';
  ctx.font = '600 18px Arial, sans-serif';
  ctx.fillText('Tải app Hi FPT', cx, 366);
  ctx.fillText('để được phục vụ 24/7', cx, 388);

  const qrSize = 152;
  const qrX = cx - qrSize / 2;
  const qrY = 406;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);
  ctx.fillStyle = '#1e293b';
  const cells = 15;
  const cw = qrSize / cells;
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const isFinder =
        (r < 4 && c < 4) ||
        (r < 4 && c >= cells - 4) ||
        (r >= cells - 4 && c < 4);
      const isMid = r >= 6 && r <= 8 && c >= 6 && c <= 8;
      const hash = ((r * 29 + c * 13) ^ (r * c + 5)) % 7;
      if (isFinder) {
        const edge =
          r === 0 || c === 0 || r === 3 || c === 3 ||
          r === cells - 1 || c === cells - 1 || r === cells - 4 || c === cells - 4;
        const inner = (r === 1 || r === 2 || r === cells - 3 || r === cells - 2) &&
                      (c === 1 || c === 2 || c === cells - 3 || c === cells - 2);
        if (edge || inner) ctx.fillRect(qrX + c * cw, qrY + r * cw, cw + 0.5, cw + 0.5);
      } else if (!isMid && hash < 4) {
        ctx.fillRect(qrX + c * cw, qrY + r * cw, cw + 0.5, cw + 0.5);
      }
    }
  }
  ctx.fillStyle = '#0284c7';
  ctx.beginPath();
  ctx.arc(cx, qrY + qrSize / 2, 12, 0, Math.PI * 2);
  ctx.fill();

  // Hotline 1900 6600 & www.fpt.vn with clean vector icons
  ctx.strokeStyle = '#4b5563';
  ctx.fillStyle = '#4b5563';
  ctx.lineWidth = 2.4;

  // Handset icon
  ctx.beginPath();
  ctx.moveTo(180, 588);
  ctx.quadraticCurveTo(177, 597, 187, 603);
  ctx.lineTo(193, 600);
  ctx.lineTo(190, 596);
  ctx.lineTo(186, 597);
  ctx.lineTo(184, 593);
  ctx.lineTo(186, 589);
  ctx.closePath();
  ctx.fill();

  // Globe icon
  ctx.beginPath();
  ctx.arc(185, 628, 9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(185, 628, 4.5, 9, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(176, 628);
  ctx.lineTo(194, 628);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.font = '700 23px Arial, sans-serif';
  ctx.fillText('1900 6600', 202, 601);
  ctx.font = '600 21px Arial, sans-serif';
  ctx.fillText('www.fpt.vn', 202, 634);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createRearBayTexture(variant = 'ap') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#edeae2';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle recessed inner bay shadow border
  ctx.strokeStyle = '#cbc7bc';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(10, 10, canvas.width - 20, canvas.height - 20, 96);
  ctx.stroke();

  const drawSideLabel = (text, yPos) => {
    ctx.save();
    ctx.translate(210, yPos);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#334155';
    ctx.font = '700 24px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  const portLabels = variant === 'ont'
    ? ['LAN4', 'LAN3', 'LAN2', 'LAN1']
    : ['LAN3', 'LAN2', 'LAN1', 'WAN'];

  drawSideLabel('Mesh', 124);
  drawSideLabel(portLabels[0], 284);
  drawSideLabel(portLabels[1], 402);
  drawSideLabel(portLabels[2], 520);
  drawSideLabel(portLabels[3], 638);
  drawSideLabel('DC', 862);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createUndersideTexture(variant = 'ap') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#e7e5dd';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#d4d1c7';
  ctx.beginPath();
  ctx.roundRect(36, 36, canvas.width - 72, canvas.height - 72, 180);
  ctx.fill();

  ctx.fillStyle = '#eceae2';
  ctx.beginPath();
  ctx.roundRect(52, 118, canvas.width - 104, canvas.height - 236, 48);
  ctx.fill();

  if (variant === 'ont') {
    // ONT BE6500C underside: left raised white label platform + right recessed optical PON pocket & channel (Image 2 Left)
    ctx.fillStyle = '#dad7cd';
    ctx.beginPath();
    ctx.roundRect(272, 148, 178, 720, 26);
    ctx.fill();

    // Fiber channel groove leading toward rear center exit notch (y = 870..990)
    ctx.fillStyle = '#c4c0b4';
    ctx.beginPath();
    ctx.roundRect(236, 610, 44, 370, 16);
    ctx.fill();

    // Raised label island on left side (x = 76..244)
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(88, 175, 134, 650, 12);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.translate(155, 500);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#1e293b';
    ctx.textAlign = 'left';
    ctx.font = 'italic 900 18px Arial, sans-serif';
    ctx.fillText('FPT', -296, -38);
    ctx.font = '700 11px Arial, sans-serif';
    ctx.fillText('Hotline: 19006600', -248, -39);
    ctx.font = '600 11px monospace';
    ctx.fillText('Model: Internet Hub BE6500C', -296, -17);
    ctx.fillText('Wi-Fi SSID: FPT Telecom-70P7', -296, -1);
    ctx.fillText('WEB Link: 192.168.1.1', -296, 15);
    ctx.fillText('Input: 12V === 2.0A', -296, 33);

    for (let i = 0; i < 42; i++) {
      const bw = (i % 3 === 0) ? 2.8 : 1.4;
      ctx.fillRect(28 + i * 5.2, -38, bw, 22);
      ctx.fillRect(28 + i * 5.2, -6, bw, 22);
    }
    ctx.fillText('CE', 268, 42);
    ctx.restore();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(348, 225, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.font = '700 13px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Reset', 348, 248);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  // AP BE6500C cooling slot grids & center sticker
  const drawSideSlots = (xCenter) => {
    for (let c = -1; c <= 1; c++) {
      for (let r = 0; r < 22; r++) {
        const sx = xCenter + c * 36;
        const sy = 165 + r * 32;
        ctx.fillStyle = '#b4b0a5';
        ctx.beginPath();
        ctx.roundRect(sx - 13, sy - 5, 26, 10, 5);
        ctx.fill();
        ctx.fillStyle = '#474540';
        ctx.beginPath();
        ctx.roundRect(sx - 11, sy - 3.5, 22, 7, 3.5);
        ctx.fill();
      }
    }
  };
  drawSideSlots(120);
  drawSideSlots(392);

  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(194, 165, 124, 610, 10);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.translate(256, 470);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#1e293b';
  ctx.textAlign = 'left';
  ctx.font = 'italic 900 18px Arial, sans-serif';
  ctx.fillText('FPT', -276, -34);
  ctx.font = '700 11px Arial, sans-serif';
  ctx.fillText('Hotline: 19006600', -230, -35);
  ctx.font = '600 11px monospace';
  ctx.fillText('Model: Mesh Router BE6500C', -276, -15);
  ctx.fillText('Wi-Fi SSID: FPT Telecom-4AF1', -276, 1);
  ctx.fillText('WEB Link: 192.168.1.1', -276, 17);
  ctx.fillText('Input: 12V === 1.5A', -276, 35);

  for (let i = 0; i < 42; i++) {
    const bw = (i % 3 === 0) ? 2.8 : 1.4;
    ctx.fillRect(30 + i * 5.2, -38, bw, 22);
    ctx.fillRect(30 + i * 5.2, -6, bw, 22);
  }
  ctx.fillText('CE', 260, 42);
  ctx.restore();

  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(256, 818, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#64748b';
  ctx.font = '700 12px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Reset', 256, 840);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createScApcOntFiberPlugMesh() {
  const g = new THREE.Group();
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.35 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.42 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.048, 0.092), greenMat);
  body.position.set(0, 0, -0.046);
  g.add(body);

  const strain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.019, 0.052, 12), bootMat);
  strain.rotation.x = Math.PI / 2;
  strain.position.set(0, 0, -0.115);
  g.add(strain);

  // Yellow SC/APC fiber cord exiting rear through the U-shaped notch of the ONT base collar
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.14),
    new THREE.Vector3(-0.04, -0.01, -0.26),
    new THREE.Vector3(-0.075, -0.025, -0.44),
    new THREE.Vector3(-0.075, -0.035, -0.62),
  ]);
  const cord = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 16, 0.011, 8, false),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42 })
  );
  g.add(cord);
  return g;
}

function createHorizontalRj45Plug(colorHex = 0x2563eb) {
  const grp = new THREE.Group();
  const plugMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.1, transparent: true, opacity: 0.9 });
  const bootMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.45, metalness: 0.1 });
  const cableMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.55, metalness: 0.05 });

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.095, 0.105), plugMat);
  head.position.z = -0.02;
  grp.add(head);

  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.088, 0.13), bootMat);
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

function createDcPowerCord() {
  const grp = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.13, 16), darkMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = -0.065;
  grp.add(barrel);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.125),
    new THREE.Vector3(0, -0.03, -0.24),
    new THREE.Vector3(0, -0.10, -0.36),
  ]);
  const cord = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.015, 8, false), darkMat);
  grp.add(cord);
  return grp;
}

function buildBe6500cVariantAssembly(variant = 'ap') {
  const root = new THREE.Group();
  const isOnt = variant === 'ont';

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf2f0ea,
    roughness: 0.44,
    metalness: 0.03,
  });
  const seamMat = new THREE.MeshStandardMaterial({
    color: 0xd4d0c4,
    roughness: 0.62,
    metalness: 0.02,
  });
  const darkPlasticMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.50,
    metalness: 0.12,
  });
  const greenPonMat = new THREE.MeshStandardMaterial({
    color: 0x16a34a,
    roughness: 0.36,
    metalness: 0.06,
  });
  const goldPinMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.25,
    metalness: 0.85,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.3,
    metalness: 0.75,
  });

  // 1. Upright Stadium-Cross-Section Tower Body
  const bodyW = 0.68;
  const bodyH = 1.66;
  const bodyD = 1.24;
  const bevel = 0.024;
  const outerR = bodyW / 2 + bevel; // 0.364
  const straightHalfZ = bodyD / 2 - bodyW / 2; // 0.28
  const centerY = (bodyH + bevel * 2) / 2 + 0.016; // 0.870
  const topY = centerY + (bodyH + bevel * 2) / 2; // 1.724

  const hull = new THREE.Mesh(createStadiumTowerGeometry(bodyW, bodyH, bodyD, 8), bodyMat);
  hull.position.y = centerY;
  hull.castShadow = true;
  hull.receiveShadow = true;
  root.add(hull);

  if (isOnt) {
    // ONT BE6500C signature lower wrap-around optical base collar + parting groove + rear U-shaped fiber notch
    const collarGroove = new THREE.Mesh(
      createStadiumTowerGeometry(bodyW - 0.012, 0.045, bodyD - 0.012, 4),
      darkPlasticMat
    );
    collarGroove.position.y = 0.180;
    root.add(collarGroove);

    const lowerCollar = new THREE.Mesh(
      createStadiumTowerGeometry(bodyW + 0.010, 0.156, bodyD + 0.010, 6),
      bodyMat
    );
    lowerCollar.position.y = 0.092;
    lowerCollar.castShadow = true;
    lowerCollar.receiveShadow = true;
    root.add(lowerCollar);

    // Dark recessed U-notch at rear center of bottom collar for optical fiber exit
    const notchArch = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.028, 0.055, 6, 12),
      darkPlasticMat
    );
    notchArch.position.set(0, 0.036, -(straightHalfZ + outerR + 0.002));
    root.add(notchArch);
  } else {
    // AP BE6500C subtle lower front & rear resting rim shoes
    const footMat = new THREE.MeshStandardMaterial({ color: 0xdddad2, roughness: 0.72 });
    const padGeo = new THREE.CylinderGeometry(0.28, 0.29, 0.010, 20, 1, false, 0, Math.PI * 2);
    padGeo.scale(0.95, 1, 0.42);
    const frontFoot = new THREE.Mesh(padGeo, footMat);
    frontFoot.position.set(0, 0.005, straightHalfZ + 0.22);
    root.add(frontFoot);
    const rearFoot = new THREE.Mesh(padGeo, footMat);
    rearFoot.position.set(0, 0.005, -(straightHalfZ + 0.22));
    root.add(rearFoot);
  }

  // 2. Top Stadium Louver Cap
  const topGrilleGeo = new THREE.ShapeGeometry(createStadiumShape(0.64, 1.18), 24);
  topGrilleGeo.rotateX(-Math.PI / 2);
  const topPos = topGrilleGeo.attributes.position;
  const topUvs = new Float32Array(topPos.count * 2);
  for (let i = 0; i < topPos.count; i++) {
    topUvs[i * 2] = (topPos.getX(i) + 0.32) / 0.64;
    topUvs[i * 2 + 1] = 1 - (topPos.getZ(i) + 0.59) / 1.18;
  }
  topGrilleGeo.setAttribute('uv', new THREE.BufferAttribute(topUvs, 2));

  const topGrille = new THREE.Mesh(
    topGrilleGeo,
    new THREE.MeshStandardMaterial({
      map: createTopGrilleTexture(),
      roughness: 0.52,
      metalness: 0.02,
    })
  );
  topGrille.position.y = topY + 0.002;
  root.add(topGrille);

  // 3. Underside Base Plate
  const botGeo = new THREE.ShapeGeometry(createStadiumShape(0.65, 1.20), 24);
  botGeo.rotateX(Math.PI / 2);
  const botPos = botGeo.attributes.position;
  const botUvs = new Float32Array(botPos.count * 2);
  for (let i = 0; i < botPos.count; i++) {
    botUvs[i * 2] = (botPos.getX(i) + 0.325) / 0.65;
    botUvs[i * 2 + 1] = 1 - (botPos.getZ(i) + 0.60) / 1.20;
  }
  botGeo.setAttribute('uv', new THREE.BufferAttribute(botUvs, 2));

  const bottomPlate = new THREE.Mesh(
    botGeo,
    new THREE.MeshStandardMaterial({
      map: createUndersideTexture(variant),
      roughness: 0.58,
      metalness: 0.02,
    })
  );
  bottomPlate.position.y = 0.013;
  root.add(bottomPlate);

  // 4. Front Curved Spine Island (+Z)
  const islandH = isOnt ? 1.50 : 1.66;
  const islandCenterY = isOnt ? 0.945 : centerY;
  const islandR = outerR + 0.002;
  const thetaLen = 0.54;
  const frontIsland = new THREE.Mesh(
    new THREE.CylinderGeometry(islandR, islandR, islandH, 20, 1, true, -thetaLen / 2, thetaLen),
    new THREE.MeshStandardMaterial({
      map: createFrontIslandTexture(variant),
      roughness: 0.45,
      metalness: 0.03,
    })
  );
  frontIsland.position.set(0, islandCenterY, straightHalfZ);
  root.add(frontIsland);

  const frontTopY = islandCenterY + islandH / 2;
  const dotYToWorldY = (cy) => frontTopY - (cy / 1024) * islandH;
  const ledZ = straightHalfZ + islandR + 0.002;
  const ledGeo = new THREE.CylinderGeometry(0.010, 0.010, 0.010, 12);
  ledGeo.rotateX(Math.PI / 2);

  const makeFrontLed = (cy) => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    const dot = new THREE.Mesh(ledGeo, mat);
    dot.position.set(0, dotYToWorldY(cy), ledZ);
    root.add(dot);
    return dot;
  };

  // ONT: NET (552), PWR (666), Wi-Fi (780); AP: Wi-Fi (552), NET (666), PWR (780)
  const leds = isOnt
    ? { net: makeFrontLed(552), pwr: makeFrontLed(666), wifi: makeFrontLed(780) }
    : { wifi: makeFrontLed(552), net: makeFrontLed(666), pwr: makeFrontLed(780) };

  // 5. Right Side Flank Sticker (+X)
  const sideSticker = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, isOnt ? 1.38 : 1.48),
    new THREE.MeshStandardMaterial({
      map: createSideStickerTexture(),
      roughness: 0.48,
      metalness: 0.02,
    })
  );
  sideSticker.rotation.y = Math.PI / 2;
  sideSticker.position.set(outerR + 0.002, isOnt ? 0.94 : centerY, 0);
  root.add(sideSticker);

  // 6. Rear Recessed Vertical I/O Bay (-Z)
  const bayW = 0.295;
  const bayH = isOnt ? 0.92 : 1.02;
  const bayCenterY = isOnt ? 0.67 : 0.565;
  const bayFaceZ = -(straightHalfZ + outerR + 0.004);
  const bayTopY = bayCenterY + bayH / 2;
  const bayCyToWorldY = (cy) => bayTopY - (cy / 1024) * bayH;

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
    depth: 0.060,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.010,
    bevelThickness: 0.008,
    curveSegments: 16,
  });
  const bayFrame = new THREE.Mesh(bayFrameGeo, seamMat);
  bayFrame.position.set(0, bayCenterY, -(straightHalfZ + outerR - 0.056));
  root.add(bayFrame);

  const rearBayPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(bayW - 0.01, bayH - 0.01),
    new THREE.MeshStandardMaterial({
      map: createRearBayTexture(variant),
      roughness: 0.48,
      metalness: 0.02,
    })
  );
  rearBayPlane.rotation.y = Math.PI;
  rearBayPlane.position.set(0, bayCenterY, bayFaceZ);
  root.add(rearBayPlane);

  const jackX = 0.022;

  // 6a. Mesh Push-Button
  const meshBtnY = bayCyToWorldY(124);
  const meshRecess = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.050, 0.014), seamMat);
  meshRecess.position.set(jackX, meshBtnY, bayFaceZ + 0.002);
  root.add(meshRecess);

  const meshBtn = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.038, 6, 12), bodyMat);
  meshBtn.rotation.z = Math.PI / 2;
  meshBtn.position.set(jackX, meshBtnY, bayFaceZ - 0.012);
  meshBtn.castShadow = true;
  meshBtn.userData = { interactiveType: 'wps', label: 'Nút Mesh — Nhấn để ghép cặp Wi-Fi 7 EasyMesh' };
  root.add(meshBtn);

  // 6b. Vertical Black 4-Port RJ45 Bank
  const bankTopY = bayCyToWorldY(215);
  const bankBotY = bayCyToWorldY(708);
  const bankH = Math.abs(bankTopY - bankBotY);
  const bankCenterY = (bankTopY + bankBotY) / 2;

  const rj45Bank = new THREE.Mesh(new THREE.BoxGeometry(0.145, bankH, 0.024), darkPlasticMat);
  rj45Bank.position.set(jackX, bankCenterY, bayFaceZ + 0.002);
  rj45Bank.castShadow = true;
  root.add(rj45Bank);

  const portDefs = isOnt
    ? [
        { portId: 'LAN4_1GE', cy: 284, label: 'Cổng LAN 4 (1GE)', color: 0x64748b },
        { portId: 'LAN3_1GE', cy: 402, label: 'Cổng LAN 3 (1GE)', color: 0x0ea5e9 },
        { portId: 'LAN2_1GE', cy: 520, label: 'Cổng LAN 2 (1GE)', color: 0x2563eb },
        { portId: 'LAN1_25GE', cy: 638, label: 'Cổng LAN 1 (2.5GE)', color: 0xf59e0b },
      ]
    : [
        { portId: 'LAN3_1GE', cy: 284, label: 'Cổng LAN 3 (1GE)', color: 0x0ea5e9 },
        { portId: 'LAN2_1GE', cy: 402, label: 'Cổng LAN 2 (1GE)', color: 0x64748b },
        { portId: 'LAN1_1GE', cy: 520, label: 'Cổng LAN 1 (1GE)', color: 0x10b981 },
        { portId: 'WAN_25GE', cy: 638, label: 'Cổng WAN (2.5GE)', color: 0x0284c7 },
      ];

  const portPlugs = {};
  const portRearLeds = {};

  portDefs.forEach((pd) => {
    const py = bayCyToWorldY(pd.cy);
    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.112, 0.088, 0.026),
      new THREE.MeshStandardMaterial({ color: 0x05070c, roughness: 0.85 })
    );
    cavity.position.set(jackX, py, bayFaceZ - 0.002);
    cavity.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    root.add(cavity);

    for (let pinIdx = -3; pinIdx <= 3; pinIdx++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.016, 0.016), goldPinMat);
      pin.position.set(jackX + pinIdx * 0.011, py + 0.030, bayFaceZ + 0.002);
      root.add(pin);
    }

    const rLedMat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const rLed = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.012), rLedMat);
    rLed.position.set(jackX + 0.056, py + 0.034, bayFaceZ - 0.014);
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

  // 6c. Bottom DC 12V Barrel Power Jack
  const dcY = bayCyToWorldY(862);
  const dcHousing = new THREE.Mesh(new THREE.BoxGeometry(0.114, 0.114, 0.024), darkPlasticMat);
  dcHousing.position.set(jackX, dcY, bayFaceZ + 0.001);
  dcHousing.userData = { interactiveType: 'power_switch', label: 'Nguồn DC 12V — Click để Bật/Tắt nguồn thiết bị' };
  root.add(dcHousing);

  const dcHole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.028, 18),
    new THREE.MeshStandardMaterial({ color: 0x04060a, roughness: 0.9 })
  );
  dcHole.rotation.x = Math.PI / 2;
  dcHole.position.set(jackX, dcY, bayFaceZ - 0.002);
  dcHole.userData = { interactiveType: 'power_switch', label: 'Nguồn DC 12V — Click để Bật/Tắt nguồn thiết bị' };
  root.add(dcHole);

  const dcPin = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.032, 12), metalMat);
  dcPin.rotation.x = Math.PI / 2;
  dcPin.position.set(jackX, dcY, bayFaceZ - 0.004);
  root.add(dcPin);

  const powerCordPlug = createDcPowerCord();
  powerCordPlug.position.set(jackX, dcY, bayFaceZ - 0.012);
  root.add(powerCordPlug);

  // 7. Under-chassis GPON Optical PON Port inside recessed ONT pocket (Image 2 Left)
  if (isOnt) {
    const ponX = 0.075;
    const ponY = 0.010;
    const ponZ = -0.14;
    const ponHousing = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.038, 0.088), darkPlasticMat);
    ponHousing.position.set(ponX, ponY, ponZ);
    ponHousing.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (2.5G GPON SC/APC)' };
    root.add(ponHousing);

    const ponSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.030, 0.092), greenPonMat);
    ponSleeve.position.set(ponX, ponY, ponZ - 0.006);
    ponSleeve.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (2.5G GPON SC/APC)' };
    root.add(ponSleeve);

    const ponCavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.060, 0.022, 0.096),
      new THREE.MeshStandardMaterial({ color: 0x022c22, roughness: 0.85 })
    );
    ponCavity.position.set(ponX, ponY, ponZ - 0.010);
    ponCavity.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (2.5G GPON SC/APC)' };
    root.add(ponCavity);

    const ponPlug = createScApcOntFiberPlugMesh();
    ponPlug.position.set(ponX, ponY, ponZ - 0.038);
    ponPlug.visible = false;
    ponPlug.traverse((ch) => {
      ch.userData = { interactiveType: 'port', portId: 'PON_GPON', label: 'Cổng quang PON (2.5G GPON SC/APC)' };
    });
    root.add(ponPlug);
    portPlugs.PON_GPON = ponPlug;
  }

  return {
    root,
    variant,
    leds,
    powerCordPlug,
    portPlugs,
    portRearLeds,
  };
}

export function buildBe6500cAssembly() {
  return buildBe6500cVariantAssembly('ap');
}

export function buildOntBe6500cAssembly() {
  return buildBe6500cVariantAssembly('ont');
}

export function getBe6500cCameraPreset(presetName) {
  switch (presetName) {
    case 'front':
      return { pos: [0.0, 1.15, 3.70], target: [0, 0.92, 0.0] };
    case 'rear':
      return { pos: [0.0, 1.02, -3.55], target: [0, 0.88, -0.10] };
    case 'side':
      return { pos: [3.45, 1.10, 0.30], target: [0, 0.90, 0.0] };
    case 'bottom':
      return { pos: [0.0, -2.55, -0.25], target: [0, 0.15, 0.0] };
    case 'iso':
    default:
      return { pos: [2.42, 1.65, 2.75], target: [0, 0.92, 0.0] };
  }
}

export const BE6500C_PRESET_BUTTONS = [
  { cam: 'iso', icon: '🧊', label: '3D', title: 'Góc nghiêng 3D' },
  { cam: 'front', icon: '👁️', label: 'Mặt Trước', title: 'Mặt trước (FPT, Wi-Fi/NET/PWR LED & Wi-Fi 7)' },
  { cam: 'rear', icon: '🔌', label: 'Mặt Sau', title: 'Mặt sau (Mesh, LAN3-LAN1, WAN 2.5G & DC)' },
  { cam: 'side', icon: '📱', label: 'Mặt Hông', title: 'Mặt hông (Tem QR Hi FPT & 1900 6600)' },
  { cam: 'bottom', icon: '🔆', label: 'Mặt Đáy', title: 'Mặt đáy (Tem MAC/SN, Reset & Khe gió)' },
];

export const ONT_BE6500C_PRESET_BUTTONS = [
  { cam: 'iso', icon: '🧊', label: '3D', title: 'Góc nghiêng 3D' },
  { cam: 'front', icon: '👁️', label: 'Mặt Trước', title: 'Mặt trước (FPT, NET/PWR/Wi-Fi LED & Wi-Fi 7)' },
  { cam: 'rear', icon: '🔌', label: 'Mặt Sau', title: 'Mặt sau (Mesh, LAN4-LAN1, DC & Khe quang đáy)' },
  { cam: 'side', icon: '📱', label: 'Mặt Hông', title: 'Mặt hông (Tem QR Hi FPT & Đế quang GPON)' },
  { cam: 'bottom', icon: '🔆', label: 'Đáy PON', title: 'Khoang đáy (Cổng quang PON GPON, Tem Internet Hub BE6500C)' },
];

export const BE6500C_THUMB_CAMERA = {
  pos: [1.95, 1.40, 2.25],
  target: [0, 0.85, 0.0],
};

function setLedState(mesh, active, hexColor = 0x22c55e, intensity = 1.7) {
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

export function syncBe6500cState(assembly, node, links, elapsedSec = 0) {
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

  const isPortPlugged = (portId) => {
    if (rawConnected.has(portId)) return true;
    if (portId === 'WAN_25GE') return rawConnected.has('WAN_1GE') || rawConnected.has('WAN');
    if (portId === 'LAN1_25GE') return rawConnected.has('LAN1_1GE') || rawConnected.has('LAN1');
    const base = portId.replace(/_1GE$/, '').replace(/_25GE$/, '').replace(/_GPON$/, '');
    return rawConnected.has(base);
  };

  let anyWired = false;
  Object.entries(portPlugs || {}).forEach(([portId, plug]) => {
    const isPlugged = isPortPlugged(portId);
    if (isPlugged) anyWired = true;
    plug.visible = isPlugged;
    if (portRearLeds[portId]) {
      setLedState(portRearLeds[portId], isPwr && isPlugged, 0x22c55e, 1.8);
    }
  });

  setLedState(leds.pwr, isPwr, 0x22c55e, 1.8);
  if (variant === 'ont') {
    const ponLinked = isPortPlugged('PON_GPON');
    setLedState(leds.net, isPwr, ponLinked ? 0x22c55e : 0xef4444, 1.7);
  } else {
    setLedState(leds.net, isPwr && anyWired, 0x22c55e, 1.7);
  }

  if (leds.wifi) {
    if (isPwr && node.wpsActive) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 10);
      leds.wifi.material.color.setHex(0x38bdf8);
      leds.wifi.material.emissive.setHex(0x0ea5e9);
      leds.wifi.material.emissiveIntensity = 0.8 + pulse * 1.4;
    } else {
      setLedState(leds.wifi, isPwr, 0x22c55e, 1.6);
    }
  }
}
