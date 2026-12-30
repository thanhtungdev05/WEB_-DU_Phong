import * as THREE from 'three';

/**
 * 3D Hardware Model for FPT AP ZXHN AX3000C V2 (ax3000c).
 * Modeled from the 3-angle physical reference:
 * - Standing vertical matte off-white tower slab with soft rounded edges and seam groove
 * - Front spine: metallic FPT logo near top + single horizontal status bar LED
 * - Left & right broad side faces: upper & lower zones of angled diagonal louver slots
 * - Rear spine (top to bottom): round Mesh button with double vertical flexure slits,
 *   vertical black 4-port RJ45 bank (LAN3, LAN2, LAN1, WAN), and bottom DC 12V jack
 */

function createStandingSlabGeometry(width, height, depth, radius, smoothness = 6) {
  // Extrude along Z (depth) in XY plane, with rounded corners in XY?
  // Better: build rounded rectangle in XZ? No, the broad side faces have rounded corners in ZY!
  // Let's draw the side silhouette (Z by Y) and extrude along X (width), then center!
  const shape = new THREE.Shape();
  const hz = depth / 2;
  const hy = height / 2;
  const r = Math.min(radius, hz - 0.005, hy - 0.005);

  shape.moveTo(-hz + r, -hy);
  shape.lineTo(hz - r, -hy);
  shape.quadraticCurveTo(hz, -hy, hz, -hy + r);
  shape.lineTo(hz, hy - r);
  shape.quadraticCurveTo(hz, hy, hz - r, hy);
  shape.lineTo(-hz + r, hy);
  shape.quadraticCurveTo(-hz, hy, -hz, hy - r);
  shape.lineTo(-hz, -hy + r);
  shape.quadraticCurveTo(-hz, -hy, -hz + r, -hy);

  const bevel = 0.045;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, width - bevel * 2),
    bevelEnabled: true,
    bevelSegments: smoothness,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
    curveSegments: smoothness * 2,
  });
  // Extruded along +Z initially; rotateY(PI/2) puts shape ZY -> XY? Wait:
  // Shape was (X_shape = Z, Y_shape = Y), extrude along Z_extrude = X.
  // Rotating Y by +PI/2 maps: (x, y, z) -> (z, y, -x), so extrude depth -> X, shape X -> -Z, shape Y -> Y!
  geo.rotateY(Math.PI / 2);
  geo.center();
  return geo;
}

function createFrontSpineTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f3f1ea';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle vertical side bevel shading
  const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);
  grad.addColorStop(0, 'rgba(180,175,165,0.22)');
  grad.addColorStop(0.15, 'rgba(255,255,255,0.12)');
  grad.addColorStop(0.85, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(180,175,165,0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Metallic dark-grey FPT logo near top
  ctx.save();
  ctx.fillStyle = '#6b7280';
  ctx.textAlign = 'center';
  ctx.font = 'italic 900 44px Arial, sans-serif';
  ctx.fillText('FPT', 128, 178);
  ctx.restore();

  // Recessed LED slot outline at y ~ 620
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.roundRect(102, 610, 52, 12, 6);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createSideLouverTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f1efe8';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle outer raised rim border
  ctx.strokeStyle = '#dcd9ce';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(22, 22, canvas.width - 44, canvas.height - 44, 48);
  ctx.stroke();

  // Draw angled diagonal pill-shaped louver slots in upper & lower bands (matching photo 3)
  const drawVentZone = (yStart, rows) => {
    const cols = 22;
    const xStart = 76;
    const xStep = 29;
    const yStep = 34;
    for (let r = 0; r < rows; r++) {
      const cy = yStart + r * yStep;
      for (let c = 0; c < cols; c++) {
        const cx = xStart + c * xStep;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(0.46); // ~26 deg diagonal louver angle matching reference photo
        // Outer recessed bevel
        ctx.fillStyle = '#c4c0b4';
        ctx.beginPath();
        ctx.roundRect(-6.5, -13, 13, 26, 6);
        ctx.fill();
        // Dark interior vent hole
        ctx.fillStyle = '#474540';
        ctx.beginPath();
        ctx.roundRect(-4.2, -10.5, 8.4, 21, 4);
        ctx.fill();
        ctx.restore();
      }
    }
  };

  // Upper ventilation band (~8 rows) & lower ventilation band (~6 rows)
  drawVentZone(78, 8);
  drawVentZone(728, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createRearSpineTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#eceae2';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Double vertical flexure slits above the Mesh button (matching middle photo)
  ctx.fillStyle = '#57534e';
  ctx.beginPath();
  ctx.roundRect(114, 336, 7, 74, 3.5);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(135, 336, 7, 74, 3.5);
  ctx.fill();

  // Vertical rotated labels along right edge of rear spine (matching photo: Mesh, LAN3, LAN2, LAN1, WAN, DC)
  const drawSideLabel = (text, yPos) => {
    ctx.save();
    ctx.translate(216, yPos);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 21px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  drawSideLabel('Mesh', 426);
  drawSideLabel('LAN3', 530);
  drawSideLabel('LAN2', 625);
  drawSideLabel('LAN1', 720);
  drawSideLabel('WAN', 815);
  drawSideLabel('DC', 924);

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

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.105, 0.11), plugMat);
  head.position.z = -0.02;
  grp.add(head);

  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.098, 0.14), bootMat);
  boot.position.z = -0.135;
  boot.castShadow = true;
  grp.add(boot);

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.20),
    new THREE.Vector3(0, -0.04, -0.34),
    new THREE.Vector3(0, -0.16, -0.46),
  ]);
  const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.022, 10, false), cableMat);
  cable.castShadow = true;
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
    new THREE.Vector3(0, 0, -0.13),
    new THREE.Vector3(0, -0.04, -0.26),
    new THREE.Vector3(0, -0.12, -0.38),
  ]);
  const cord = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.016, 8, false), darkMat);
  grp.add(cord);
  return grp;
}

export function buildAx3000cv2Assembly() {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf3f1ea,
    roughness: 0.42,
    metalness: 0.04,
  });
  const seamMat = new THREE.MeshStandardMaterial({
    color: 0xd4d0c4,
    roughness: 0.65,
    metalness: 0.02,
  });
  const darkPlasticMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.48,
    metalness: 0.15,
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

  // 1. Main Standing Tower Body: width (X) = 0.42, height (Y) = 1.84 (+0.09 bevel = 1.93), depth (Z) = 1.24 (+0.09 bevel = 1.33)
  const bodyW = 0.42;
  const bodyH = 1.84;
  const bodyD = 1.24;
  const bevel = 0.045;
  const outerHalfD = bodyD / 2 + bevel; // 0.665
  const centerY = (bodyH + bevel * 2) / 2 + 0.02; // 0.985

  const hull = new THREE.Mesh(createStandingSlabGeometry(bodyW, bodyH, bodyD, 0.14, 6), bodyMat);
  hull.position.y = centerY;
  hull.castShadow = true;
  hull.receiveShadow = true;
  root.add(hull);

  // Subtle vertical seam groove along top & bottom perimeter
  const seamTop = new THREE.Mesh(new THREE.BoxGeometry(0.426, 0.010, 1.06), seamMat);
  seamTop.position.set(0, centerY + bodyH / 2 + bevel - 0.002, 0);
  root.add(seamTop);

  // 4 subtle bottom rubber feet
  const footGeo = new THREE.CylinderGeometry(0.032, 0.035, 0.020, 16);
  const footMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 });
  [
    [-0.12, -0.44],
    [0.12, -0.44],
    [-0.12, 0.44],
    [0.12, 0.44],
  ].forEach(([fx, fz]) => {
    const foot = new THREE.Mesh(footGeo, footMat);
    foot.position.set(fx, 0.010, fz);
    root.add(foot);
  });

  // 2. Front Spine (+Z = +0.668): FPT logo + single horizontal LED bar
  const frontPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.32, 1.72),
    new THREE.MeshStandardMaterial({
      map: createFrontSpineTexture(),
      roughness: 0.45,
      metalness: 0.03,
    })
  );
  frontPlane.position.set(0, centerY, outerHalfD + 0.003);
  root.add(frontPlane);

  // Single horizontal status LED bar on front spine (canvas y=616 -> world Y)
  const ledBarMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.2,
  });
  const ledBar = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.014, 0.012), ledBarMat);
  ledBar.position.set(0, centerY + 0.86 - (616 / 1024) * 1.72, outerHalfD + 0.006);
  root.add(ledBar);

  // 3. Broad Left & Right Side Panels (±X = ±0.212) with dual-zone diagonal louver grille
  const sideTex = createSideLouverTexture();
  const sideMat = new THREE.MeshStandardMaterial({
    map: sideTex,
    roughness: 0.48,
    metalness: 0.02,
  });

  const rightSide = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 1.74), sideMat);
  rightSide.rotation.y = Math.PI / 2;
  rightSide.position.set(bodyW / 2 + 0.003, centerY, 0);
  root.add(rightSide);

  const leftSide = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 1.74), sideMat);
  leftSide.rotation.y = -Math.PI / 2;
  leftSide.position.set(-(bodyW / 2 + 0.003), centerY, 0);
  root.add(leftSide);

  // 4. Rear Spine (-Z = -0.668) matching middle reference photo (top to bottom)
  // Rear plane height = 1.74 centered at centerY = 0.985 -> spans Y in [0.115, 1.855]
  const rearH = 1.74;
  const rearTopY = centerY + rearH / 2;
  const cyToWorldY = (cy) => rearTopY - (cy / 1024) * rearH;

  const rearPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.32, rearH),
    new THREE.MeshStandardMaterial({
      map: createRearSpineTexture(),
      roughness: 0.48,
      metalness: 0.03,
    })
  );
  rearPlane.rotation.y = Math.PI;
  rearPlane.position.set(0, centerY, -(outerHalfD + 0.003));
  root.add(rearPlane);

  // 4a. Round Mesh / WPS Push Button (cy = 426)
  const meshBtnY = cyToWorldY(426);
  const meshCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.036, 0.016, 20),
    seamMat
  );
  meshCollar.rotation.x = Math.PI / 2;
  meshCollar.position.set(0, meshBtnY, -(outerHalfD + 0.006));
  root.add(meshCollar);

  const meshBtn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 0.028, 20),
    bodyMat
  );
  meshBtn.rotation.x = Math.PI / 2;
  meshBtn.position.set(0, meshBtnY, -(outerHalfD + 0.014));
  meshBtn.castShadow = true;
  meshBtn.userData = { interactiveType: 'wps', label: 'Nút Mesh / WPS — Nhấn để ghép cặp EasyMesh' };
  root.add(meshBtn);

  // 4b. Vertical Black 4-Port RJ45 Bank: LAN3 (530), LAN2 (625), LAN1 (720), WAN (815)
  const bankTopY = cyToWorldY(474);
  const bankBotY = cyToWorldY(868);
  const bankCenterY = (bankTopY + bankBotY) / 2;
  const bankHeight = Math.abs(bankTopY - bankBotY);

  const rj45Bank = new THREE.Mesh(new THREE.BoxGeometry(0.145, bankHeight, 0.026), darkPlasticMat);
  rj45Bank.position.set(-0.022, bankCenterY, -(outerHalfD + 0.006));
  rj45Bank.castShadow = true;
  root.add(rj45Bank);

  const portDefs = [
    { portId: 'LAN3_1GE', label: 'Cổng LAN3 (1GE)', cy: 530, color: 0x38bdf8 },
    { portId: 'LAN2_1GE', label: 'Cổng LAN2 (1GE)', cy: 625, color: 0x2563eb },
    { portId: 'LAN1_1GE', label: 'Cổng LAN1 (1GE)', cy: 720, color: 0x10b981 },
    { portId: 'WAN_1GE', label: 'Cổng WAN (1GE)', cy: 815, color: 0x0284c7 },
  ];

  const portPlugs = {};
  const portRearLeds = {};

  portDefs.forEach((pd) => {
    const py = cyToWorldY(pd.cy);
    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.098, 0.118, 0.032),
      new THREE.MeshStandardMaterial({ color: 0x05070c, roughness: 0.85 })
    );
    cavity.position.set(-0.022, py, -(outerHalfD + 0.010));
    cavity.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    root.add(cavity);

    // Gold contacts along side of vertical RJ45 socket
    for (let pinIdx = -3; pinIdx <= 3; pinIdx++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.006, 0.020), goldPinMat);
      pin.position.set(0.010, py + pinIdx * 0.012, -(outerHalfD + 0.008));
      root.add(pin);
    }

    // Tiny status LED on port rim
    const rLed = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, 0.016, 0.012),
      new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x000000, emissiveIntensity: 0 })
    );
    rLed.position.set(0.044, py + 0.042, -(outerHalfD + 0.018));
    root.add(rLed);
    portRearLeds[pd.portId] = rLed;

    // Plugged RJ45 cable mesh (toggled visible when linked)
    const plug = createHorizontalRj45Plug(pd.color);
    plug.position.set(-0.022, py, -(outerHalfD + 0.018));
    plug.visible = false;
    plug.traverse((ch) => {
      ch.userData = { interactiveType: 'port', portId: pd.portId, label: pd.label };
    });
    root.add(plug);
    portPlugs[pd.portId] = plug;
  });

  // 4c. Bottom DC 12V Power Barrel Jack (cy = 924)
  const dcY = cyToWorldY(924);
  const dcHousing = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.095, 0.026), darkPlasticMat);
  dcHousing.position.set(-0.022, dcY, -(outerHalfD + 0.006));
  dcHousing.userData = { interactiveType: 'power_switch', label: 'Nguồn DC 12V — Click để Bật/Tắt nguồn thiết bị' };
  root.add(dcHousing);

  const dcHole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.030, 0.030, 0.030, 18),
    new THREE.MeshStandardMaterial({ color: 0x04060a, roughness: 0.9 })
  );
  dcHole.rotation.x = Math.PI / 2;
  dcHole.position.set(-0.022, dcY, -(outerHalfD + 0.008));
  dcHole.userData = { interactiveType: 'power_switch', label: 'Nguồn DC 12V — Click để Bật/Tắt nguồn thiết bị' };
  root.add(dcHole);

  const dcPin = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.034, 12), metalMat);
  dcPin.rotation.x = Math.PI / 2;
  dcPin.position.set(-0.022, dcY, -(outerHalfD + 0.009));
  root.add(dcPin);

  const powerCordPlug = createDcPowerCord();
  powerCordPlug.position.set(-0.022, dcY, -(outerHalfD + 0.016));
  powerCordPlug.traverse((ch) => {
    ch.userData = { interactiveType: 'power_switch', label: 'Nguồn DC 12V — Click để Bật/Tắt nguồn thiết bị' };
  });
  root.add(powerCordPlug);

  return {
    root,
    ledBar,
    meshBtn,
    powerCordPlug,
    portPlugs,
    portRearLeds,
  };
}

export function getAx3000cv2CameraPreset(presetName) {
  switch (presetName) {
    case 'front':
      return { pos: [1.35, 1.15, 3.45], target: [0, 1.02, 0.0] };
    case 'rear':
      return { pos: [-1.15, 1.02, -3.35], target: [0, 0.94, -0.05] };
    case 'side':
      return { pos: [3.65, 1.08, 0.08], target: [0, 1.02, 0.0] };
    case 'iso':
    default:
      return { pos: [2.35, 1.48, 2.85], target: [0, 1.02, 0.0] };
  }
}

export const AX3000CV2_PRESET_BUTTONS = [
  { cam: 'iso', icon: '🧊', label: '3D', title: 'Góc nghiêng 3D' },
  { cam: 'front', icon: '👁️', label: 'Mặt Trước', title: 'Mặt trước (Logo FPT & Đèn LED)' },
  { cam: 'rear', icon: '🔌', label: 'Mặt Sau', title: 'Mặt sau (Mesh, LAN1-3, WAN, DC)' },
  { cam: 'side', icon: '🌬️', label: 'Mặt Hông', title: 'Mặt hông (Khe tản nhiệt)' },
];

export const AX3000CV2_THUMB_CAMERA = {
  pos: [1.95, 1.28, 2.40],
  target: [0, 0.98, 0],
};

export function syncAx3000cv2State(assembly, node, links, elapsedSec = 0) {
  if (!assembly || !node) return;
  const isPwr = Boolean(node.power);
  const { ledBar, powerCordPlug, portPlugs, portRearLeds } = assembly;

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
    const rLed = portRearLeds && portRearLeds[portId];
    if (rLed && rLed.material) {
      if (isPwr && isPlugged) {
        rLed.material.color.setHex(0x22c55e);
        rLed.material.emissive.setHex(0x22c55e);
        rLed.material.emissiveIntensity = 1.8;
      } else {
        rLed.material.color.setHex(0x334155);
        rLed.material.emissive.setHex(0x000000);
        rLed.material.emissiveIntensity = 0;
      }
    }
  });

  if (ledBar && ledBar.material) {
    if (!isPwr) {
      ledBar.material.color.setHex(0x334155);
      ledBar.material.emissive.setHex(0x000000);
      ledBar.material.emissiveIntensity = 0;
    } else if (node.wpsActive) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 10);
      ledBar.material.color.setHex(0x38bdf8);
      ledBar.material.emissive.setHex(0x0ea5e9);
      ledBar.material.emissiveIntensity = 0.9 + pulse * 1.4;
    } else {
      ledBar.material.color.setHex(0x22c55e);
      ledBar.material.emissive.setHex(0x22c55e);
      ledBar.material.emissiveIntensity = 1.7;
    }
  }
}
