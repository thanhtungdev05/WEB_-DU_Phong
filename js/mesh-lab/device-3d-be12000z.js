import * as THREE from 'three';

/**
 * Interactive 3D Hardware Model for FPT / ZTE ONT Wi-Fi 7 BE12000Z ('be12000', ZXHN F8728D).
 * Modeled from the 3-image physical reference:
 * - Rounded-square (squircle) vertical matte-white column with recessed perimeter top cooling fins
 *   and overhanging thin floating top cap
 * - Front face: metallic ZTE logo, circular eco button ring + green LED dot, and vertical stack of
 *   Globe (PON/Net), Phone, and Wi-Fi status indicators
 * - Rear black vertical pill I/O bay (top to bottom): Wi-Fi & WPS buttons, green Phone port,
 *   blue 10GE port (LAN1_10GE), triple yellow GE1/GE2/GE3 ports (LAN2_1GE..LAN4_1GE), USB port,
 *   12V Power barrel jack, red On/Off push-button, and rear-bottom 'PON' U-notch label
 * - Underside: chamfered radial vent perimeter, center cooling grid, Reset pinhole,
 *   XGS-PON optical PON bay (PON_10G), and ZTE ZXHN F8728D Wi-Fi 7 label
 */

function createSquircleGeometry(width, height, depth, cornerRadius, smoothness = 8) {
  const hw = width / 2;
  const hd = depth / 2;
  const r = Math.min(cornerRadius, hw - 0.01, hd - 0.01);
  const shape = new THREE.Shape();

  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const bevel = 0.020;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, height - bevel * 2),
    bevelEnabled: true,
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

function createSquircleCapShape(width, depth, cornerRadius) {
  const hw = width / 2;
  const hd = depth / 2;
  const r = Math.min(cornerRadius, hw - 0.01, hd - 0.01);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hd);
  s.lineTo(hw - r, -hd);
  s.quadraticCurveTo(hw, -hd, hw, -hd + r);
  s.lineTo(hw, hd - r);
  s.quadraticCurveTo(hw, hd, hw - r, hd);
  s.lineTo(-hw + r, hd);
  s.quadraticCurveTo(-hw, hd, -hw, hd - r);
  s.lineTo(-hw, -hd + r);
  s.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  return s;
}

function createFrontDecalTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f2f1ec';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle side shading so edges blend into rounded squircle flanks
  const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);
  grad.addColorStop(0, 'rgba(205,202,194,0.18)');
  grad.addColorStop(0.2, 'rgba(255,255,255,0)');
  grad.addColorStop(0.8, 'rgba(255,255,255,0)');
  grad.addColorStop(1, 'rgba(205,202,194,0.18)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const cx = 256;

  // Metallic ZTE logo (matching Image 1 & Image 3)
  ctx.fillStyle = '#8b8e93';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 62px Arial, sans-serif';
  ctx.fillText('ZTE', cx, 152);

  // Circular eco ring button + lowercase 'eco' label underneath (cy = 278)
  ctx.strokeStyle = '#71757c';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(cx, 278, 30, 0, Math.PI * 2);
  ctx.stroke();

  // Eco pinhole background
  ctx.fillStyle = '#4b5563';
  ctx.beginPath();
  ctx.arc(cx, 278, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#6b7280';
  ctx.font = '700 24px Arial, sans-serif';
  ctx.fillText('eco', cx, 330);

  // Vertical LED indicator stack:
  // 1) dot (392) + Globe/Net icon (422)
  // 2) dot (470) + Phone handset icon (500)
  // 3) dot (548) + Wi-Fi fan icon (578)
  [392, 470, 548].forEach((dy) => {
    ctx.fillStyle = '#4b5563';
    ctx.beginPath();
    ctx.arc(cx, dy, 5, 0, Math.PI * 2);
    ctx.fill();
  });

  // Globe / WAN icon at y = 424
  ctx.strokeStyle = '#6b7280';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(cx, 424, 11, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, 424, 5.5, 11, 0.35, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 10, 424);
  ctx.lineTo(cx + 10, 424);
  ctx.stroke();

  // Phone handset icon at y = 502
  ctx.fillStyle = '#6b7280';
  ctx.beginPath();
  ctx.moveTo(cx - 8, 494);
  ctx.quadraticCurveTo(cx - 11, 505, cx + 1, 512);
  ctx.lineTo(cx + 8, 508);
  ctx.lineTo(cx + 4, 503);
  ctx.lineTo(cx - 1, 504);
  ctx.lineTo(cx - 4, 499);
  ctx.lineTo(cx - 1, 494);
  ctx.closePath();
  ctx.fill();

  // Wi-Fi fan icon at y = 582
  ctx.strokeStyle = '#6b7280';
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.6;
  [14, 9, 4.5].forEach((rad) => {
    ctx.beginPath();
    ctx.arc(cx, 591, rad, -Math.PI * 0.78, -Math.PI * 0.22);
    ctx.stroke();
  });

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

  // Deep matte charcoal black pill interior (matching Image 1 Right & Image 2 Right)
  ctx.fillStyle = '#14171d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle glossy outer chamfer lip
  ctx.strokeStyle = '#2a303c';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 16, 118);
  ctx.stroke();

  // Top Wi-Fi & WPS small labels below the two round black buttons
  ctx.fillStyle = '#cbd5e1';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 17px Arial, sans-serif';
  ctx.fillText('Wi-Fi', 94, 128);
  ctx.fillText('WPS', 154, 128);

  // Vertical rotated -90 deg port labels on right side (x = 205)
  const drawRightLabel = (text, yPos) => {
    ctx.save();
    ctx.translate(206, yPos);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#d1d5db';
    ctx.font = '700 20px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  drawRightLabel('Phone', 252);
  drawRightLabel('10GE', 346);
  drawRightLabel('GE1', 442);
  drawRightLabel('GE2', 524);
  drawRightLabel('GE3', 606);
  drawRightLabel('USB', 690);
  drawRightLabel('Power', 804);
  drawRightLabel('On/Off', 888);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createRearPonLabelTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f2f1ec';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#4b5563';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 28px Arial, sans-serif';
  ctx.fillText('PON', 128, 42);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createUndersideTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 768;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ecebe5';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Outer radial vent bezel ring (matching Image 2 Left)
  const cx = 384;
  const cy = 384;
  ctx.save();
  for (let a = 0; a < 44; a++) {
    const theta = (a / 44) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    // Superellipse-like radial placement
    const rx = Math.sign(cos) * Math.pow(Math.abs(cos), 0.72) * 324;
    const ry = Math.sign(sin) * Math.pow(Math.abs(sin), 0.72) * 324;
    // Skip near rear PON notch (top = y near 60)
    if (ry < -250 && Math.abs(rx) < 55) continue;
    ctx.save();
    ctx.translate(cx + rx, cy + ry);
    ctx.rotate(theta);
    ctx.fillStyle = '#b4b0a5';
    ctx.beginPath();
    ctx.roundRect(-22, -5.5, 44, 11, 5);
    ctx.fill();
    ctx.fillStyle = '#52504b';
    ctx.beginPath();
    ctx.roundRect(-19, -3.5, 38, 7, 3.5);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // Inner recessed boundary squircle
  ctx.fillStyle = '#f2f1ec';
  ctx.strokeStyle = '#cfccc2';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(108, 108, 552, 552, 130);
  ctx.fill();
  ctx.stroke();

  // Upper center optical PON louver grid + Reset hole (matching Image 2 Left)
  ctx.fillStyle = '#e5e3db';
  ctx.beginPath();
  ctx.roundRect(240, 128, 288, 240, 26);
  ctx.fill();

  for (let gx = 276; gx <= 492; gx += 34) {
    for (let gy = 160; gy <= 300; gy += 36) {
      if (gx >= 340 && gx <= 428 && gy <= 200) continue; // room for PON port
      ctx.fillStyle = '#5c5952';
      ctx.beginPath();
      ctx.roundRect(gx - 6, gy - 11, 12, 22, 4);
      ctx.fill();
    }
  }

  // Reset pinhole label in upper louver bay
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(466, 200, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#475569';
  ctx.font = '700 18px Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('Reset', 450, 205);

  // Lower ZTE Wi-Fi 7 ZXHN F8728D spec sticker (matching Image 2 Left)
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(140, 392, 488, 226, 16);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.translate(cx, 505);
  ctx.rotate(Math.PI);
  ctx.fillStyle = '#1e293b';
  ctx.textAlign = 'left';
  ctx.font = '800 32px Arial, sans-serif';
  ctx.fillText('ZTE', -216, -66);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(92, -88, 126, 28);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 16px Arial, sans-serif';
  ctx.fillText('Wi-Fi 7', 102, -68);

  ctx.fillStyle = '#1e293b';
  ctx.font = '700 13px Arial, sans-serif';
  ctx.fillText('CERTIFIED', 112, -48);
  ctx.fillText('XGS-PON ONT', 100, -30);
  ctx.fillText('ZXHN F8728D', 100, -12);
  ctx.font = '600 12px monospace';
  ctx.fillText('Rated Input: 12V === 2.0A', 62, 10);
  ctx.fillText('MAC: 48:D8:82:92:A5:04', -216, -34);
  ctx.fillText('2.4GHz SSID: FPT_WiFi7_2.4G', -216, 48);
  ctx.fillText('5GHz/6GHz SSID: FPT_WiFi7_BE12K', -216, 66);

  // Deterministic barcode strips
  for (let i = 0; i < 42; i++) {
    const bw = (i % 3 === 0) ? 2.8 : 1.3;
    ctx.fillRect(-216 + i * 4.4, -22, bw, 22);
    ctx.fillRect(-216 + i * 4.4, 8, bw, 22);
  }
  // Small QR block on sticker
  const qx = -12;
  const qy = -24;
  ctx.fillStyle = '#0f172a';
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      if (((r * 13 + c * 7) % 3) === 0 || (r < 3 && c < 3) || (r < 3 && c > 5) || (r > 5 && c < 3)) {
        ctx.fillRect(qx + c * 6, qy + r * 6, 5, 5);
      }
    }
  }
  ctx.restore();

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

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.084, 0.105), plugMat);
  head.position.z = -0.02;
  grp.add(head);

  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.080, 0.078, 0.13), bootMat);
  boot.position.z = -0.13;
  boot.castShadow = true;
  grp.add(boot);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.19),
    new THREE.Vector3(0, -0.04, -0.32),
    new THREE.Vector3(0, -0.15, -0.44),
  ]);
  const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.020, 10, false), cableMat);
  cable.castShadow = true;
  grp.add(cable);

  return grp;
}

function createScApcFiberPlugMesh() {
  const g = new THREE.Group();
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.35 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.42 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.048, 0.090), greenMat);
  body.position.set(0, 0, -0.045);
  g.add(body);

  const strain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.019, 0.052, 12), bootMat);
  strain.rotation.x = Math.PI / 2;
  strain.position.set(0, 0, -0.112);
  g.add(strain);

  // Yellow optical patch cord exiting backward out the rear 'PON' U-notch
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.135),
    new THREE.Vector3(0, -0.01, -0.26),
    new THREE.Vector3(0, -0.02, -0.44),
    new THREE.Vector3(0.02, -0.03, -0.60),
  ]);
  const cord = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 16, 0.011, 8, false),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42 })
  );
  g.add(cord);
  return g;
}

function createPowerCordPlugMesh() {
  const g = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.125, 16), darkMat);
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

export function buildBe12000zAssembly() {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf2f1ec,
    roughness: 0.42,
    metalness: 0.03,
  });
  const finCoreMat = new THREE.MeshStandardMaterial({
    color: 0x6b7280,
    roughness: 0.65,
    metalness: 0.08,
  });
  const blackBayMat = new THREE.MeshStandardMaterial({
    color: 0x11141a,
    roughness: 0.55,
    metalness: 0.08,
  });
  const greenPortMat = new THREE.MeshStandardMaterial({
    color: 0x16a34a,
    roughness: 0.36,
    metalness: 0.06,
  });
  const blue10gMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    roughness: 0.35,
    metalness: 0.08,
  });
  const yellowGeMat = new THREE.MeshStandardMaterial({
    color: 0xd4a115,
    roughness: 0.38,
    metalness: 0.06,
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

  // 1. Main Squircle Body (Width 0.94, Depth 0.94, Corner radius 0.29, Body height 1.66)
  // Plus top recessed radial fin collar + overhanging floating cap up to Y = 1.84!
  const bodyW = 0.94;
  const bodyD = 0.94;
  const cornerR = 0.29;
  const bodyH = 1.64;
  const bevel = 0.020;
  const bodyCenterY = 0.055 + bodyH / 2; // 0.875 (bottom of main skirt at ~0.055, top at 1.695)
  const outerHalfD = bodyD / 2 + bevel; // 0.490

  const mainHull = new THREE.Mesh(
    createSquircleGeometry(bodyW, bodyH, bodyD, cornerR, 8),
    bodyMat
  );
  mainHull.position.y = bodyCenterY;
  mainHull.castShadow = true;
  mainHull.receiveShadow = true;
  root.add(mainHull);

  // 1a. Tapered chamfered base ring + underside cooling floor (y = 0.014..0.070, above bottomPlate y = 0.010)
  const baseSkirt = new THREE.Mesh(
    createSquircleGeometry(0.88, 0.056, 0.88, 0.26, 6),
    new THREE.MeshStandardMaterial({ color: 0xdfddd5, roughness: 0.65 })
  );
  baseSkirt.position.y = 0.042;
  root.add(baseSkirt);

  const botGeo = new THREE.ShapeGeometry(createSquircleCapShape(0.88, 0.88, 0.26), 24);
  botGeo.rotateX(Math.PI / 2);
  const botPos = botGeo.attributes.position;
  const botUvs = new Float32Array(botPos.count * 2);
  for (let i = 0; i < botPos.count; i++) {
    botUvs[i * 2] = (botPos.getX(i) + 0.44) / 0.88;
    botUvs[i * 2 + 1] = (botPos.getZ(i) + 0.44) / 0.88;
  }
  botGeo.setAttribute('uv', new THREE.BufferAttribute(botUvs, 2));
  const bottomPlate = new THREE.Mesh(
    botGeo,
    new THREE.MeshStandardMaterial({
      map: createUndersideTexture(),
      roughness: 0.58,
      metalness: 0.02,
    })
  );
  bottomPlate.position.y = 0.012;
  root.add(bottomPlate);

  // 1b. Signature Recessed Top Fin Collar + Thin Floating White Lid Cap (Image 1 & Image 3)
  const finCore = new THREE.Mesh(
    createSquircleGeometry(0.84, 0.095, 0.84, 0.25, 4),
    finCoreMat
  );
  finCore.position.y = 1.725;
  root.add(finCore);

  // Radial vertical cooling fins wrapping around the squircle collar gap!
  const finGeo = new THREE.BoxGeometry(0.012, 0.078, 0.062);
  for (let i = 0; i < 40; i++) {
    const theta = (i / 40) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const fx = Math.sign(cos) * Math.pow(Math.abs(cos), 0.72) * 0.44;
    const fz = Math.sign(sin) * Math.pow(Math.abs(sin), 0.72) * 0.44;
    const fin = new THREE.Mesh(finGeo, new THREE.MeshStandardMaterial({ color: 0xd4d2ca, roughness: 0.6 }));
    fin.position.set(fx, 1.728, fz);
    fin.rotation.y = Math.atan2(fx, fz);
    root.add(fin);
  }

  // Overhanging thin white floating top cap
  const topCap = new THREE.Mesh(
    createSquircleGeometry(0.95, 0.044, 0.95, 0.295, 6),
    bodyMat
  );
  topCap.position.y = 1.788;
  topCap.castShadow = true;
  topCap.receiveShadow = true;
  root.add(topCap);

  // 2. Front Face Decal (+Z = +0.491): ZTE logo, eco button ring, Globe/Phone/Wi-Fi indicators
  const frontW = 0.56;
  const frontH = 1.54;
  const frontPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(frontW, frontH),
    new THREE.MeshStandardMaterial({
      map: createFrontDecalTexture(),
      roughness: 0.44,
      metalness: 0.03,
    })
  );
  frontPlane.position.set(0, bodyCenterY, outerHalfD + 0.002);
  root.add(frontPlane);

  const frontTopY = bodyCenterY + frontH / 2;
  const fy = (cy) => frontTopY - (cy / 1024) * frontH;
  const ledZ = outerHalfD + 0.005;
  const ledGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.008, 12);
  ledGeo.rotateX(Math.PI / 2);

  const makeFrontLed = (cy) => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    const dot = new THREE.Mesh(ledGeo, mat);
    dot.position.set(0, fy(cy), ledZ);
    root.add(dot);
    return dot;
  };

  const leds = {
    eco: makeFrontLed(278),
    pon: makeFrontLed(392),
    phone: makeFrontLed(470),
    wifi: makeFrontLed(548),
  };

  // Clickable transparent/overlay target on eco ring button
  const ecoHit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.010, 16),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 })
  );
  ecoHit.rotation.x = Math.PI / 2;
  ecoHit.position.set(0, fy(278), outerHalfD + 0.006);
  ecoHit.userData = { interactiveType: 'wps', label: 'Nút ECO / Ghép nối nhanh' };
  root.add(ecoHit);

  // 3. Rear Black Oval Vertical I/O Bay (-Z = -0.491)
  const bayW = 0.34;
  const bayH = 1.44;
  const bayCenterY = 0.89;
  const bayFaceZ = -(outerHalfD + 0.004);
  const bayTopY = bayCenterY + bayH / 2;
  const by = (cy) => bayTopY - (cy / 1024) * bayH;

  // Sculpted black outer pill backing
  const bayShape = new THREE.Shape();
  const br = bayW / 2;
  const bHalfStraight = bayH / 2 - br;
  bayShape.moveTo(br, -bHalfStraight);
  bayShape.lineTo(br, bHalfStraight);
  bayShape.absarc(0, bHalfStraight, br, 0, Math.PI, false);
  bayShape.lineTo(-br, -bHalfStraight);
  bayShape.absarc(0, -bHalfStraight, br, Math.PI, Math.PI * 2, false);

  const bayFrameGeo = new THREE.ExtrudeGeometry(bayShape, {
    depth: 0.036,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    curveSegments: 16,
  });
  const bayFrame = new THREE.Mesh(bayFrameGeo, blackBayMat);
  bayFrame.position.set(0, bayCenterY, -(outerHalfD - 0.032));
  root.add(bayFrame);

  const rearPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(bayW - 0.01, bayH - 0.01),
    new THREE.MeshStandardMaterial({
      map: createRearBayTexture(),
      roughness: 0.55,
      metalness: 0.05,
    })
  );
  rearPanel.rotation.y = Math.PI;
  rearPanel.position.set(0, bayCenterY, bayFaceZ);
  root.add(rearPanel);

  // Rear 'PON' label right below the black bay, above U-shaped fiber notch
  const ponLblPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.18, 0.068),
    new THREE.MeshStandardMaterial({
      map: createRearPonLabelTexture(),
      roughness: 0.48,
      metalness: 0.02,
    })
  );
  ponLblPlane.rotation.y = Math.PI;
  ponLblPlane.position.set(0, 0.120, -(outerHalfD + 0.002));
  root.add(ponLblPlane);

  // Rear U-shaped bottom notch
  const rearNotch = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.028, 0.045, 6, 12),
    blackBayMat
  );
  rearNotch.position.set(0, 0.045, -(outerHalfD - 0.010));
  root.add(rearNotch);

  // Map canvas X [0..256] -> world X [+bayW/2..-bayW/2] when viewed from -Z
  const rx = (cx) => (bayW / 2) - (cx / 256) * bayW;
  const jackCenterX = rx(118); // slightly left of center labels (x=206) when viewed from rear

  // 3a. Top Wi-Fi & WPS small round black buttons (cy = 96, cx = 94 & 154)
  const wifiBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.018, 14), blackBayMat);
  wifiBtn.rotation.x = Math.PI / 2;
  wifiBtn.position.set(rx(94), by(96), bayFaceZ - 0.006);
  wifiBtn.userData = { interactiveType: 'wps', label: 'Nút Wi-Fi' };
  root.add(wifiBtn);

  const wpsBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.018, 14), blackBayMat);
  wpsBtn.rotation.x = Math.PI / 2;
  wpsBtn.position.set(rx(154), by(96), bayFaceZ - 0.006);
  wpsBtn.userData = { interactiveType: 'wps', label: 'Nút WPS — Nhấn để ghép nối EasyMesh Wi-Fi 7' };
  root.add(wpsBtn);

  // 3b. Green Phone FXS port (cy = 252)
  const phoneBox = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.095, 0.020), greenPortMat);
  phoneBox.position.set(jackCenterX, by(252), bayFaceZ);
  root.add(phoneBox);
  const phoneHole = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.068, 0.024), new THREE.MeshStandardMaterial({ color: 0x05070c }));
  phoneHole.position.set(jackCenterX, by(252), bayFaceZ - 0.002);
  root.add(phoneHole);

  const portPlugs = {};
  const portRearLeds = {};

  // Helper to add RJ45 port at specific Y
  const addRearRj45Port = (portId, cy, housingMat, label, colorHex) => {
    const py = by(cy);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.100, 0.022), housingMat);
    housing.position.set(jackCenterX, py, bayFaceZ);
    housing.userData = { interactiveType: 'port', portId, label };
    root.add(housing);

    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.094, 0.078, 0.026),
      new THREE.MeshStandardMaterial({ color: 0x05070c, roughness: 0.85 })
    );
    cavity.position.set(jackCenterX, py, bayFaceZ - 0.002);
    cavity.userData = { interactiveType: 'port', portId, label };
    root.add(cavity);

    for (let pinIdx = -3; pinIdx <= 3; pinIdx++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.015, 0.014), goldPinMat);
      pin.position.set(jackCenterX + pinIdx * 0.010, py + 0.026, bayFaceZ + 0.002);
      root.add(pin);
    }

    const rLedMat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 });
    const rLed = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.012), rLedMat);
    rLed.position.set(jackCenterX + 0.052, py + 0.036, bayFaceZ - 0.012);
    root.add(rLed);
    portRearLeds[portId] = rLed;

    const plug = createHorizontalRj45Plug(colorHex);
    plug.position.set(jackCenterX, py, bayFaceZ - 0.012);
    plug.visible = false;
    plug.traverse((ch) => {
      ch.userData = { interactiveType: 'port', portId, label };
    });
    root.add(plug);
    portPlugs[portId] = plug;
  };

  // 3c. Blue 10GE Port (LAN1_10GE, cy = 346)
  addRearRj45Port('LAN1_10GE', 346, blue10gMat, 'Cổng LAN 1 (10GE — XGS-PON Uplink)', 0xf59e0b);

  // 3d. Triple Yellow GE1..GE3 Ports (LAN2_1GE @ 442, LAN3_1GE @ 524, LAN4_1GE @ 606)
  addRearRj45Port('LAN2_1GE', 442, yellowGeMat, 'Cổng GE1 / LAN 2 (1GE)', 0x0ea5e9);
  addRearRj45Port('LAN3_1GE', 524, yellowGeMat, 'Cổng GE2 / LAN 3 (1GE)', 0x2563eb);
  addRearRj45Port('LAN4_1GE', 606, yellowGeMat, 'Cổng GE3 / LAN 4 (1GE)', 0x64748b);

  // 3e. Black USB Type-A Port (cy = 690)
  const usbShell = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.044, 0.018), metalMat);
  usbShell.position.set(jackCenterX, by(690), bayFaceZ);
  root.add(usbShell);
  const usbCavity = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.028, 0.022), new THREE.MeshStandardMaterial({ color: 0x05070c }));
  usbCavity.position.set(jackCenterX, by(690), bayFaceZ - 0.002);
  root.add(usbCavity);

  // 3f. Power 12V Barrel Jack (cy = 804)
  const dcY = by(804);
  const dcHole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.030, 0.030, 0.022, 16),
    new THREE.MeshStandardMaterial({ color: 0x04060a, roughness: 0.9 })
  );
  dcHole.rotation.x = Math.PI / 2;
  dcHole.position.set(jackCenterX, dcY, bayFaceZ - 0.002);
  root.add(dcHole);

  const dcPin = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.026, 12), metalMat);
  dcPin.rotation.x = Math.PI / 2;
  dcPin.position.set(jackCenterX, dcY, bayFaceZ - 0.004);
  root.add(dcPin);

  const powerCordPlug = createPowerCordPlugMesh();
  powerCordPlug.position.set(jackCenterX, dcY, bayFaceZ - 0.010);
  root.add(powerCordPlug);

  // 3g. Bright Red Round On/Off Push Button (cy = 888)
  const onOffY = by(888);
  const onOffCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.016, 18), blackBayMat);
  onOffCollar.rotation.x = Math.PI / 2;
  onOffCollar.position.set(jackCenterX, onOffY, bayFaceZ - 0.002);
  root.add(onOffCollar);

  const onOffPlunger = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.038, 18), redBtnMat);
  onOffPlunger.rotation.x = Math.PI / 2;
  onOffPlunger.position.set(jackCenterX, onOffY, bayFaceZ - 0.016);
  onOffPlunger.castShadow = true;
  onOffPlunger.userData = { interactiveType: 'power_switch', label: 'Nút nguồn On/Off (Đỏ) — Click để Bật/Tắt' };
  root.add(onOffPlunger);

  // 4. Underside XGS-PON Optical Port inside center bottom recess (Image 2 Left)
  const ponY = 0.016;
  const ponZ = -0.22;
  const ponHousing = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.034, 0.095), blackBayMat);
  ponHousing.position.set(0, ponY, ponZ);
  ponHousing.userData = { interactiveType: 'port', portId: 'PON_10G', label: 'Cổng quang PON (10G XGS-PON SC/APC — Khoang đáy)' };
  root.add(ponHousing);

  const ponSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.028, 0.098), greenPortMat);
  ponSleeve.position.set(0, ponY, ponZ - 0.006);
  ponSleeve.userData = { interactiveType: 'port', portId: 'PON_10G', label: 'Cổng quang PON (10G XGS-PON SC/APC — Khoang đáy)' };
  root.add(ponSleeve);

  const ponCavity = new THREE.Mesh(
    new THREE.BoxGeometry(0.062, 0.020, 0.102),
    new THREE.MeshStandardMaterial({ color: 0x022c22, roughness: 0.85 })
  );
  ponCavity.position.set(0, ponY, ponZ - 0.010);
  ponCavity.userData = { interactiveType: 'port', portId: 'PON_10G', label: 'Cổng quang PON (10G XGS-PON SC/APC — Khoang đáy)' };
  root.add(ponCavity);

  const ponPlug = createScApcFiberPlugMesh();
  ponPlug.position.set(0, ponY, ponZ - 0.042);
  ponPlug.visible = false;
  ponPlug.traverse((ch) => {
    ch.userData = { interactiveType: 'port', portId: 'PON_10G', label: 'Cổng quang PON (10G XGS-PON SC/APC)' };
  });
  root.add(ponPlug);
  portPlugs.PON_10G = ponPlug;

  return {
    root,
    leds,
    onOffPlunger,
    powerCordPlug,
    portPlugs,
    portRearLeds,
    bayFaceZ,
  };
}

export function getBe12000zCameraPreset(presetName) {
  switch (presetName) {
    case 'front':
      return { pos: [0.0, 1.15, 3.65], target: [0, 0.92, 0.0] };
    case 'rear':
      return { pos: [0.0, 1.05, -3.55], target: [0, 0.90, -0.05] };
    case 'bottom':
      return { pos: [0.0, -2.75, -0.40], target: [0, 0.10, -0.05] };
    case 'iso':
    default:
      return { pos: [2.38, 1.68, 2.75], target: [0, 0.92, 0.0] };
  }
}

export const BE12000Z_PRESET_BUTTONS = [
  { cam: 'iso', icon: '🧊', label: '3D', title: 'Góc nghiêng 3D' },
  { cam: 'front', icon: '👁️', label: 'Mặt Trước', title: 'Mặt trước (ZTE, nút ECO & LED trạng thái)' },
  { cam: 'rear', icon: '🔌', label: 'Mặt Sau', title: 'Mặt sau (WPS, Phone, 10GE, GE1-GE3, USB & On/Off)' },
  { cam: 'bottom', icon: '🔆', label: 'Đáy PON', title: 'Mặt đáy (Cổng quang XGS-PON, Reset & Tem ZTE)' },
];

export const BE12000Z_THUMB_CAMERA = {
  pos: [1.95, 1.45, 2.35],
  target: [0, 0.88, 0.0],
};

function setLedColor(mesh, active, hexColor = 0x22c55e, intensity = 1.7) {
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

export function syncBe12000zState(assembly, node, links, elapsedSec = 0) {
  if (!assembly || !node) return;
  const isPwr = Boolean(node.power);
  const { leds, onOffPlunger, powerCordPlug, portPlugs, portRearLeds, bayFaceZ } = assembly;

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
    if (portId === 'PON_10G') return rawConnected.has('PON_GPON') || rawConnected.has('PON');
    if (portId === 'LAN1_10GE') return rawConnected.has('LAN1_25GE') || rawConnected.has('LAN1_1GE') || rawConnected.has('LAN1');
    const base = portId.replace(/_1GE$/, '').replace(/_10GE$/, '');
    return rawConnected.has(base);
  };

  Object.entries(portPlugs || {}).forEach(([portId, plug]) => {
    const isPlugged = isPortPlugged(portId);
    plug.visible = isPlugged;
    if (portRearLeds[portId]) {
      setLedColor(portRearLeds[portId], isPwr && isPlugged, 0x22c55e, 1.8);
    }
  });

  const ponLinked = isPortPlugged('PON_10G');
  setLedColor(leds.eco, isPwr, 0x22c55e, 1.8);
  setLedColor(leds.pon, isPwr, ponLinked ? 0x22c55e : 0xef4444, 1.7);
  setLedColor(leds.phone, isPwr && ponLinked, 0x22c55e, 1.5);

  if (leds.wifi) {
    if (isPwr && node.wpsActive) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 10);
      leds.wifi.material.color.setHex(0x38bdf8);
      leds.wifi.material.emissive.setHex(0x0ea5e9);
      leds.wifi.material.emissiveIntensity = 0.8 + pulse * 1.4;
    } else {
      setLedColor(leds.wifi, isPwr, 0x22c55e, 1.6);
    }
  }
}
