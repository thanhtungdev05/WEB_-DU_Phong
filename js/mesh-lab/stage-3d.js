import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * Interactive 3D Topology Stage ("Bảng 3D") for FPT NetLab Mesh Studio.
 * Features:
 * - True physical 3D port sockets, detailed RJ45/SC-APC connectors with animated latches,
 *   and obstacle-aware grounded tabletop patch cables.
 * - Direct 3D plug/cable interaction: select cables or ports, smoothly unplug connectors
 *   (ease-out latch release & axial pull), carry loose connectors in 3D space with
 *   magnetic port snapping, and smoothly seat plugs into target sockets (both Desktop & Mobile).
 */

let stage = null;

const LINK_COLOR_MAP = {
  FIBER_SC: 0xeab308,
  WIFI_MESH: 0xa855f7,
  ETH_CAT6A_FAST: 0x06b6d4,
  ETH_1G: 0x2563eb,
  ETH_CAT5E: 0xf97316,
  DOWN: 0xef4444,
};

const TABLE_SURFACE_Y = 0.036;
const CABLE_REST_Y = 0.025;
const FIBER_REST_Y = 0.017;

const V_UP = new THREE.Vector3(0, 1, 0);
const V_FWD = new THREE.Vector3(0, 0, 1);

function isDarkTheme() {
  return document.body && document.body.classList.contains('dark-theme');
}

function getDeviceCatalog(catalogKey) {
  const cat = (typeof FPT_CATALOG !== 'undefined' && FPT_CATALOG) || (typeof window !== 'undefined' && window.FPT_CATALOG) || null;
  return (cat && cat[catalogKey]) || null;
}

function easeOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutQuad(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function disposeObjectSubtree(obj) {
  if (!obj || typeof obj.traverse !== 'function') return;
  obj.traverse((ch) => {
    if (ch.geometry) ch.geometry.dispose();
    if (ch.material) {
      if (Array.isArray(ch.material)) {
        ch.material.forEach((m) => m && m.dispose && m.dispose());
      } else if (ch.material.dispose) {
        ch.material.dispose();
      }
    }
  });
}

function formatShortPortLabel(portId, catPort) {
  if (catPort && catPort.short) return catPort.short;
  const pid = String(portId || '');
  if (pid === 'LAN4_STB') return 'STB';
  return pid.replace(/_(1GE|25GE|10GE|GPON)$/i, '');
}

function getPortKind(portObjOrId) {
  if (portObjOrId && typeof portObjOrId === 'object') {
    if (portObjOrId.type === 'fiber') return 'fiber';
    if (portObjOrId.type === 'wifi') return 'wifi';
    return 'eth';
  }
  const pid = String(portObjOrId || '').toUpperCase();
  if (pid.includes('PON') || pid.includes('OPT') || pid.includes('SFP')) return 'fiber';
  if (pid.includes('WIFI') || pid.includes('WLAN')) return 'wifi';
  return 'eth';
}

function matchCatalogPortId(linkPortId, candidatePorts) {
  if (!linkPortId || !candidatePorts || !candidatePorts.size) return linkPortId;
  if (candidatePorts.has(linkPortId)) return linkPortId;
  const pid = String(linkPortId);
  const tries = [
    `${pid}_1GE`,
    `${pid}_25GE`,
    `${pid}_10GE`,
    `${pid}_GPON`,
    pid.replace(/_(1GE|25GE|10GE|GPON)$/i, ''),
    pid === 'STB' ? 'LAN4_STB' : null,
    pid === 'LAN4_STB' ? 'LAN4_1GE' : null,
    pid === 'WAN' ? 'WAN_25GE' : null,
    pid === 'WAN' ? 'WAN_1GE' : null,
    pid === 'LAN1' ? 'LAN_1GE' : null,
    pid === 'PON' ? 'PON_GPON' : null,
    pid === 'PON' ? 'PON_10G' : null,
  ].filter(Boolean);
  for (const key of tries) {
    if (candidatePorts.has(key)) return key;
  }
  return linkPortId;
}

/**
 * Multi-part detailed 3D RJ45 / SC-APC Optical Connector Plug.
 * Local orientation: origin (0,0,0) = socket faceplate mouth;
 * -Z enters socket cavity; +Z exits outward along cable boot.
 */
function createRealisticPlugActor(kind = 'eth', colorHex = 0x2563eb, userData = {}) {
  const group = new THREE.Group();
  let latchGroup = null;

  const bootMat = new THREE.MeshStandardMaterial({
    color: kind === 'fiber' ? 0x16a34a : colorHex,
    roughness: 0.36,
    metalness: 0.12,
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.3,
  });

  if (kind === 'fiber') {
    const scBodyMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.34, metalness: 0.10 });
    const ferruleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.2, metalness: 0.05 });

    const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.045, 10), ferruleMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.z = -0.048;
    group.add(nose);

    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.052, 0.095), scBodyMat);
    sleeve.position.z = 0.008;
    sleeve.castShadow = true;
    group.add(sleeve);

    const gripRing = new THREE.Mesh(new THREE.BoxGeometry(0.080, 0.058, 0.032), collarMat);
    gripRing.position.z = 0.045;
    group.add(gripRing);

    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.015, 0.088, 12), bootMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.z = 0.102;
    boot.castShadow = true;
    group.add(boot);

    const hitbox = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.18, 0.26),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitbox.position.z = 0.06;
    group.add(hitbox);

    group.traverse((ch) => {
      if (ch.isMesh) ch.userData = { ...ch.userData, ...userData };
    });

    return { group, latchGroup: null, bootMat, collarMat, hitbox, plugExitZ: 0.145 };
  }

  // Transparent Polycarbonate RJ45 Housing + Brass Crimp Pins + Articulated Top Latch
  const clearMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.22,
    metalness: 0.15,
    transparent: true,
    opacity: 0.88,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.24,
    metalness: 0.88,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.35,
    metalness: 0.55,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.064, 0.095), clearMat);
  body.position.z = -0.015;
  body.castShadow = true;
  group.add(body);

  // Brass pin teeth inside transparent head
  for (let i = -3; i <= 3; i += 2) {
    const pin = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.016, 0.048), brassMat);
    pin.position.set(i * 0.0085, 0.016, -0.024);
    group.add(pin);
  }

  // Articulated Release Latch Lever on top (pivots downward when squeezing to unplug!)
  latchGroup = new THREE.Group();
  latchGroup.position.set(0, 0.033, -0.042);
  const leverArm = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.012, 0.095), clearMat);
  leverArm.position.set(0, 0.012, 0.048);
  leverArm.rotation.x = 0.22;
  latchGroup.add(leverArm);

  const thumbTab = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.016, 0.026), collarMat);
  thumbTab.position.set(0, 0.024, 0.094);
  latchGroup.add(thumbTab);
  group.add(latchGroup);

  // Colored Molded Strain-Relief Boot + Ribs
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.072, 0.036), darkMetalMat);
  collar.position.z = 0.045;
  group.add(collar);

  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.064, 0.082), bootMat);
  boot.position.z = 0.098;
  boot.castShadow = true;
  group.add(boot);

  const sleeveTail = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.021, 0.048, 12), bootMat);
  sleeveTail.rotation.x = Math.PI / 2;
  sleeveTail.position.z = 0.150;
  sleeveTail.castShadow = true;
  group.add(sleeveTail);

  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.19, 0.19, 0.28),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitbox.position.z = 0.065;
  group.add(hitbox);

  group.traverse((ch) => {
    if (ch.isMesh) ch.userData = { ...ch.userData, ...userData };
  });

  return { group, latchGroup, bootMat, collarMat, hitbox, plugExitZ: 0.170 };
}

function orientPlugGroup(plugGroup, worldNormal, rollRad = 0) {
  const n = worldNormal.clone().normalize();
  plugGroup.quaternion.setFromUnitVectors(V_FWD, n);
  if (rollRad) {
    plugGroup.rotateZ(rollRad);
  }
}

/**
 * Compute continuous physically-draped 3D path from Plug A's strain boot -> Tabletop -> Plug B's strain boot,
 * bending cleanly around router shells so cords never pass through devices or clip under the floor.
 */
function buildGroundedPatchCurve(srcBootWorld, srcNormal, tgtBootWorld, tgtNormal, obstacles, opts = {}) {
  const restY = opts.isFiber ? FIBER_REST_Y : CABLE_REST_Y;
  const pts = [];

  const pushUnique = (v) => {
    if (pts.length === 0 || pts[pts.length - 1].distanceToSquared(v) > 0.0004) {
      pts.push(v);
    }
  };

  pushUnique(srcBootWorld.clone());

  // Optional internal under-chassis fiber channel guide (e.g. AX3000HV2 PON_GPON bay)
  let exitStart = srcBootWorld.clone().addScaledVector(srcNormal, 0.14);
  if (Array.isArray(opts.srcChannelWorld) && opts.srcChannelWorld.length > 0) {
    opts.srcChannelWorld.forEach((wp) => pushUnique(wp.clone()));
    const lastWp = opts.srcChannelWorld[opts.srcChannelWorld.length - 1];
    exitStart = lastWp.clone().addScaledVector(srcNormal, 0.12);
    exitStart.y = restY;
    pushUnique(exitStart);
  } else {
    pushUnique(exitStart);
    const dropA = exitStart.clone().addScaledVector(srcNormal, 0.20);
    dropA.y = Math.max(restY, dropA.y * 0.42);
    pushUnique(dropA);
    const floorA = exitStart.clone().addScaledVector(srcNormal, 0.44);
    floorA.y = restY;
    pushUnique(floorA);
  }

  let endFloor = null;
  let preEntryB = null;

  if (opts.tgtFloating) {
    // End is held in mid-air above desk -> natural swoop from tabletop floor up into handheld plug
    const approachDir = tgtNormal ? tgtNormal.clone().normalize() : new THREE.Vector3(0, 0.42, 0.90).normalize();
    endFloor = tgtBootWorld.clone().addScaledVector(approachDir, 0.34);
    endFloor.y = restY;
    preEntryB = tgtBootWorld.clone().addScaledVector(approachDir, 0.18);
  } else {
    const tgtExit = tgtBootWorld.clone().addScaledVector(tgtNormal, 0.14);
    if (Array.isArray(opts.tgtChannelWorld) && opts.tgtChannelWorld.length > 0) {
      const lastTgtWp = opts.tgtChannelWorld[opts.tgtChannelWorld.length - 1];
      endFloor = lastTgtWp.clone().addScaledVector(tgtNormal, 0.14);
      endFloor.y = restY;
    } else {
      endFloor = tgtExit.clone().addScaledVector(tgtNormal, 0.44);
      endFloor.y = restY;
      preEntryB = tgtExit.clone().addScaledVector(tgtNormal, 0.20);
      preEntryB.y = Math.max(restY, preEntryB.y * 0.42);
    }
  }

  // Push tabletop anchors gently outside obstacle footprints & route cleanly around obstacles on XZ
  const startFloor = pts[pts.length - 1];
  const midCount = 3;
  const chordDir = new THREE.Vector3().subVectors(endFloor, startFloor);
  const chordDist = Math.max(0.01, Math.hypot(chordDir.x, chordDir.z));
  const perp = new THREE.Vector3(-chordDir.z / chordDist, 0, chordDir.x / chordDist);

  // Subtle realistic organic horizontal curve + obstacle clearance deflection
  for (let i = 1; i <= midCount; i++) {
    const f = i / (midCount + 1);
    const p = new THREE.Vector3().lerpVectors(startFloor, endFloor, f);
    p.y = restY;

    // Deflect cleanly around any device chassis on tabletop
    (obstacles || []).forEach((obs) => {
      const dx = p.x - obs.x;
      const dz = p.z - obs.z;
      const d = Math.hypot(dx, dz);
      const minClear = (obs.radius || 0.92) + 0.16;
      if (d < minClear) {
        let ux = dx;
        let uz = dz;
        if (d < 0.02) {
          ux = perp.x;
          uz = perp.z;
        } else {
          ux /= d;
          uz /= d;
        }
        p.x = obs.x + ux * minClear;
        p.z = obs.z + uz * minClear;
      }
    });

    // Gentle natural slack wave toward rear tabletop
    const sagFactor = Math.sin(f * Math.PI);
    p.z -= sagFactor * 0.16;
    p.x += perp.x * sagFactor * 0.08 * (opts.curveBias || 1);
    pushUnique(p);
  }

  pushUnique(endFloor);

  if (opts.tgtFloating) {
    if (preEntryB) pushUnique(preEntryB);
    pushUnique(tgtBootWorld.clone());
  } else if (Array.isArray(opts.tgtChannelWorld) && opts.tgtChannelWorld.length > 0) {
    for (let i = opts.tgtChannelWorld.length - 1; i >= 0; i--) {
      pushUnique(opts.tgtChannelWorld[i].clone());
    }
    pushUnique(tgtBootWorld.clone());
  } else {
    if (preEntryB) pushUnique(preEntryB);
    pushUnique(tgtBootWorld.clone().addScaledVector(tgtNormal, 0.14));
    pushUnique(tgtBootWorld.clone());
  }

  if (pts.length < 2) {
    pts.push(srcBootWorld.clone().add(new THREE.Vector3(0.05, 0, 0.05)));
  }
  return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.42);
}

/**
 * Create realistic 3D faceplate jacks & descriptors for generic catalog devices
 * (OLT, Switch, Laptop, Vigor, AX3000GZ/GZV3, AC1000F...) so Stage 3D cables connect
 * to visible real ports on EVERY unit, not floating boxes.
 */
function createGenericDeviceGroup(node, dev) {
  const grp = new THREE.Group();
  const key = (node && node.catalogKey) || '';

  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.48, metalness: 0.15 });
  const lightMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45, metalness: 0.05 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, emissive: 0x0284c7, emissiveIntensity: 0.4 });
  const ledMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 1.4 });
  const jackCavityMat = new THREE.MeshStandardMaterial({ color: 0x05070c, roughness: 0.85 });

  const portDescriptors = { ports: {}, dcPower: null };
  const portsList = ((dev && dev.ports) || []).filter((p) => getPortKind(p) !== 'wifi');

  const mountJacksAlongPanel = (panelZ, panelY, normalVec, spanW) => {
    const cnt = portsList.length;
    portsList.forEach((p, idx) => {
      const kind = getPortKind(p);
      const frac = cnt <= 1 ? 0 : (idx / (cnt - 1) - 0.5);
      const jx = frac * spanW;
      const frameColor = kind === 'fiber' ? 0x16a34a : (String(p.id).includes('WAN') ? 0x0284c7 : 0xeab308);
      const frameMat = new THREE.MeshStandardMaterial({ color: frameColor, roughness: 0.4 });
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.088, 0.026), frameMat);
      housing.position.set(jx, panelY, panelZ);
      grp.add(housing);
      const hole = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.064, 0.030), jackCavityMat);
      hole.position.set(jx, panelY, panelZ + normalVec.z * 0.003);
      grp.add(hole);
      portDescriptors.ports[p.id] = {
        portId: p.id,
        localPos: new THREE.Vector3(jx, panelY, panelZ + normalVec.z * 0.012),
        normal: normalVec.clone(),
        roll: 0,
        kind,
        channelExit: null,
      };
    });
  };

  if (key === 'olt_cloud') {
    const rackMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.28 });
    const rackEarMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.65 });
    const rack = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.62, 0.85), rackMat);
    rack.position.y = 0.33;
    rack.castShadow = true;
    rack.receiveShadow = true;
    grp.add(rack);

    // Metallic rack mounting ears
    [-0.81, 0.81].forEach((ex) => {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.56, 0.04), rackEarMat);
      ear.position.set(ex, 0.33, 0.40);
      grp.add(ear);
    });

    const faceplate = new THREE.Mesh(
      new THREE.BoxGeometry(1.48, 0.52, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.36, metalness: 0.25 })
    );
    faceplate.position.set(0, 0.33, 0.43);
    grp.add(faceplate);

    // 8 Illuminated SFP Optical Cages
    for (let i = -3; i <= 3; i++) {
      const cage = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.095, 0.035), rackEarMat);
      cage.position.set(i * 0.18, 0.39, 0.448);
      grp.add(cage);
      const sfp = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.064, 0.044), accentMat);
      sfp.position.set(i * 0.18, 0.39, 0.455);
      grp.add(sfp);
    }
    const statusBar = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.028, 0.03), ledMat);
    statusBar.position.set(0, 0.54, 0.455);
    grp.add(statusBar);

    mountJacksAlongPanel(0.455, 0.18, new THREE.Vector3(0, 0, 1), Math.min(0.9, Math.max(0.38, portsList.length * 0.28)));
    return { root: grp, ledMat, height: 0.72, portZ: 0.45, radius: 0.88, portDescriptors };
  }

  if (key === 'laptop_pc') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.05, 0.80), lightMat);
    base.position.y = 0.03;
    base.castShadow = true;
    grp.add(base);

    const kb = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.015, 0.42), darkMat);
    kb.position.set(0, 0.06, 0.05);
    grp.add(kb);

    const lidGroup = new THREE.Group();
    lidGroup.position.set(0, 0.055, -0.39);
    lidGroup.rotation.x = -0.34;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.76, 0.032), lightMat);
    lid.position.set(0, 0.38, 0);
    lid.castShadow = true;
    lidGroup.add(lid);

    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.06, 0.66),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0369a1, emissiveIntensity: 0.6, roughness: 0.25 })
    );
    screen.position.set(0, 0.38, 0.018);
    lidGroup.add(screen);
    grp.add(lidGroup);

    // RJ45 side port on right flank
    const ethPort = portsList[0];
    if (ethPort) {
      const hole = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.095), jackCavityMat);
      hole.position.set(0.59, 0.035, 0.14);
      grp.add(hole);
      portDescriptors.ports[ethPort.id] = {
        portId: ethPort.id,
        localPos: new THREE.Vector3(0.60, 0.035, 0.14),
        normal: new THREE.Vector3(1, 0, 0),
        roll: 0,
        kind: 'eth',
        channelExit: null,
      };
    }
    return { root: grp, ledMat, height: 0.82, portZ: -0.40, radius: 0.76, portDescriptors };
  }

  if (key === 'phone_ktv') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.92, 0.05), darkMat);
    body.position.set(0, 0.48, 0);
    body.rotation.x = -0.18;
    body.castShadow = true;
    grp.add(body);

    const scr = new THREE.Mesh(
      new THREE.PlaneGeometry(0.40, 0.82),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.55, roughness: 0.2 })
    );
    scr.position.set(0, 0.48, 0.028);
    scr.rotation.x = -0.18;
    grp.add(scr);
    const wfPort = portsList.find((p) => getPortKind(p) === 'wifi') || portsList[0];
    if (wfPort) {
      portDescriptors.ports[wfPort.id] = {
        portId: wfPort.id,
        localPos: new THREE.Vector3(0, 0.86, 0.04),
        normal: new THREE.Vector3(0, 0.22, 1).normalize(),
        roll: 0,
        kind: 'wifi',
        channelExit: null,
      };
    }
    return { root: grp, ledMat, height: 0.96, portZ: 0, radius: 0.45, portDescriptors };
  }

  const isSwitch = key === 'switch_2960' || key === 'vigor2927' || key === 'mikrotik_hexs';
  const w = isSwitch ? 1.50 : 1.38;
  const h = isSwitch ? 0.28 : 0.24;
  const d = 0.86;
  const shell = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), isSwitch ? darkMat : lightMat);
  shell.position.y = h / 2 + 0.01;
  shell.castShadow = true;
  shell.receiveShadow = true;
  grp.add(shell);

  const frontStrip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.045, 0.03), accentMat);
  frontStrip.position.set(0, h * 0.65, d / 2 + 0.01);
  grp.add(frontStrip);

  const ledDot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.025, 0.03), ledMat);
  ledDot.position.set(-w * 0.35, h * 0.65, d / 2 + 0.02);
  grp.add(ledDot);

  if (dev && (dev.category === 'gateway' || dev.category === 'ap' || key === 'vigor2927')) {
    const antGeo = new THREE.CylinderGeometry(0.022, 0.032, 0.68, 10);
    [-w * 0.38, w * 0.38].forEach((ax) => {
      const ant = new THREE.Mesh(antGeo, isSwitch ? darkMat : lightMat);
      ant.position.set(ax, h + 0.32, -d * 0.36);
      ant.rotation.x = -0.14;
      ant.castShadow = true;
      grp.add(ant);
    });
  }

  mountJacksAlongPanel(-(d / 2 + 0.008), h * 0.45, new THREE.Vector3(0, 0, -1), Math.min(w * 0.72, Math.max(0.32, portsList.length * 0.22)));

  // DC Barrel Power Jack + cord stub at rear left
  const dcMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });
  const dcBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.12, 12), dcMat);
  dcBarrel.rotation.x = Math.PI / 2;
  dcBarrel.position.set(-w * 0.42, h * 0.45, -(d / 2 + 0.055));
  grp.add(dcBarrel);
  portDescriptors.dcPower = {
    localPos: new THREE.Vector3(-w * 0.42, h * 0.45, -(d / 2 + 0.01)),
    normal: new THREE.Vector3(0, 0, -1),
  };

  return { root: grp, ledMat, height: h + 0.72, portZ: -d * 0.48, radius: Math.max(w, d) * 0.56, portDescriptors };
}

function getLinkColor(link, nodesById) {
  const s = nodesById.get(link.srcId);
  const t = nodesById.get(link.tgtId);
  const bothUp = s && t && s.power !== false && t.power !== false;
  if (!bothUp) return LINK_COLOR_MAP.DOWN;
  if (link.cableType === 'FIBER_SC') return LINK_COLOR_MAP.FIBER_SC;
  if (link.cableType === 'WIFI_MESH') return LINK_COLOR_MAP.WIFI_MESH;
  if (link.cableType === 'ETH_CAT5E') return LINK_COLOR_MAP.ETH_CAT5E;
  return (link.speed || 1000) >= 2500 ? LINK_COLOR_MAP.ETH_CAT6A_FAST : LINK_COLOR_MAP.ETH_1G;
}

function computeDevice3DLayout(nodes, isPortrait) {
  const result = new Map();
  if (!nodes || !nodes.length) return result;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  nodes.forEach((n) => {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  });
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const scaleX = isPortrait ? 0.0115 : 0.0108;
  const scaleZ = isPortrait ? 0.0115 : 0.0108;

  const coords = nodes.map((n, idx) => ({
    node: n,
    x: (n.x - cx) * scaleX || (idx - (nodes.length - 1) / 2) * 3.1,
    z: (n.y - cy) * scaleZ,
  }));

  const minDist = 3.05;
  for (let pass = 0; pass < 10; pass++) {
    for (let i = 0; i < coords.length; i++) {
      for (let j = i + 1; j < coords.length; j++) {
        let dx = coords[j].x - coords[i].x;
        let dz = coords[j].z - coords[i].z;
        let dist = Math.hypot(dx, dz);
        if (dist < 0.01) {
          dx = 1;
          dz = 0;
          dist = 1;
        }
        if (dist < minDist) {
          const push = (minDist - dist) * 0.55;
          const ux = dx / dist;
          const uz = dz / dist;
          coords[i].x -= ux * push;
          coords[i].z -= uz * push;
          coords[j].x += ux * push;
          coords[j].z += uz * push;
        }
      }
    }
  }

  let rx = 0, rz = 0;
  coords.forEach((c) => { rx += c.x; rz += c.z; });
  rx /= coords.length;
  rz /= coords.length;
  coords.forEach((c) => {
    let x = c.x - rx;
    let z = c.z - rz;
    if (isPortrait && coords.length === 2 && Math.abs(x) < 0.85) {
      x = x >= 0 ? 1.32 : -1.32;
      z = z >= 0 ? 0.55 : -0.55;
    }
    result.set(c.node.id, { x, z });
  });
  return result;
}

function buildStageDom(canvasWrap) {
  const board = document.createElement('div');
  board.id = 'mesh-3d-board';
  board.className = 'mesh-3d-board';
  board.onclick = (e) => e.stopPropagation();

  board.innerHTML = `
    <div class="m3d-canvas-host" id="m3d-canvas-host"></div>
    <div class="m3d-labels-layer" id="m3d-labels-layer"></div>
    <div class="m3d-hover-tooltip" id="m3d-hover-tooltip" style="display:none;"></div>

    <div class="m3d-top-hud">
      <button type="button" class="m3d-top-pill m3d-back-2d-btn" data-m3d-action="back2d" title="Quay về Sơ đồ 2D">
        <span>📐 Sơ đồ 2D</span>
      </button>
      <div class="m3d-top-right-pills">
        <button type="button" class="m3d-top-pill m3d-ports-toggle-btn" id="m3d-ports-toggle-btn" data-m3d-action="togglePortLabels" title="Hiện / Ẩn nhãn tên các cổng trên router">
          <span>🏷️ Nhãn cổng</span>
        </button>
        <span class="m3d-hint-pill" id="m3d-hint-pill">☝️ Kéo xoay 360° • Chạm cổng hoặc dây cáp để rút/cắm</span>
      </div>
    </div>

    <div class="m3d-hand-banner" id="m3d-hand-banner" style="display:none;">
      <div class="m3d-hand-hdr">
        <div class="m3d-hand-title-wrap">
          <span class="m3d-hand-pulse"></span>
          <span class="m3d-hand-text" id="m3d-hand-text">✋ Đang cầm đầu dây</span>
        </div>
        <button type="button" class="m3d-hand-cancel-btn" data-m3d-action="cancelHand" title="Thả đầu dây (Esc)">✕ Hủy cầm</button>
      </div>
      <div class="m3d-hand-targets" id="m3d-hand-targets"></div>
    </div>

    <div class="m3d-selected-sheet m3d-cable-sheet" id="m3d-cable-sheet" style="display:none;">
      <div class="m3d-sheet-hdr">
        <div class="m3d-sheet-title-wrap">
          <span class="m3d-sheet-dot" id="m3d-cable-dot"></span>
          <span class="m3d-sheet-name" id="m3d-cable-name">🔌 Kết nối</span>
          <span class="m3d-sheet-ip" id="m3d-cable-spd">1G</span>
        </div>
        <button type="button" class="m3d-sheet-close" data-m3d-action="deselectCable" title="Đóng">✕</button>
      </div>
      <div class="m3d-sheet-actions m3d-cable-actions">
        <button type="button" class="m3d-act-btn primary" id="m3d-btn-pull-tgt" data-m3d-action="pullTgt">✋ Rút cầm đầu B</button>
        <button type="button" class="m3d-act-btn cyan" id="m3d-btn-pull-src" data-m3d-action="pullSrc">✋ Rút cầm đầu A</button>
        <button type="button" class="m3d-act-btn amber" data-m3d-action="inspectCable">📊 Thông số</button>
        <button type="button" class="m3d-act-btn danger" data-m3d-action="deleteCable">✂️ Tháo bỏ</button>
      </div>
    </div>

    <div class="m3d-selected-sheet" id="m3d-selected-sheet" style="display:none;">
      <div class="m3d-sheet-hdr">
        <div class="m3d-sheet-title-wrap">
          <span class="m3d-sheet-dot" id="m3d-sheet-dot"></span>
          <span class="m3d-sheet-name" id="m3d-sheet-name">—</span>
          <span class="m3d-sheet-ip" id="m3d-sheet-ip"></span>
        </div>
        <button type="button" class="m3d-sheet-close" data-m3d-action="deselect" title="Đóng bảng chọn">✕</button>
      </div>
      <div class="m3d-device-ports-row" id="m3d-device-ports-row"></div>
      <div class="m3d-sheet-actions">
        <button type="button" class="m3d-act-btn primary" data-m3d-action="openConfig">⚙️ Cấu hình</button>
        <button type="button" class="m3d-act-btn cyan" data-m3d-action="focusRearDevice">🔌 Soi cổng sau</button>
        <button type="button" class="m3d-act-btn amber" data-m3d-action="wireFrom">🪄 Nối cáp</button>
        <button type="button" class="m3d-act-btn power" data-m3d-action="togglePower">⚡ Nguồn 12V</button>
        <button type="button" class="m3d-act-btn danger" data-m3d-action="deleteNode">🗑️ Xóa</button>
      </div>
    </div>

    <div class="m3d-cam-dock" id="m3d-cam-dock">
      <button type="button" class="m3d-cam-btn active" data-m3d-cam="iso">🧊 Góc 3D</button>
      <button type="button" class="m3d-cam-btn" data-m3d-cam="ports">🔌 Soi cổng</button>
      <button type="button" class="m3d-cam-btn" data-m3d-cam="front">👁️ Mặt trước</button>
      <button type="button" class="m3d-cam-btn" data-m3d-cam="top">📐 Từ trên</button>
      <button type="button" class="m3d-cam-btn" data-m3d-cam="fit">🎯 Vừa khung</button>
    </div>
  `;

  canvasWrap.appendChild(board);
  return board;
}

function createStageInstance() {
  const netCanvas = document.getElementById('net-canvas');
  if (!netCanvas) return null;

  const board = buildStageDom(netCanvas);
  const hostEl = board.querySelector('#m3d-canvas-host');
  const labelsEl = board.querySelector('#m3d-labels-layer');
  const sheetEl = board.querySelector('#m3d-selected-sheet');
  const cableSheetEl = board.querySelector('#m3d-cable-sheet');
  const handBannerEl = board.querySelector('#m3d-hand-banner');
  const hoverTipEl = board.querySelector('#m3d-hover-tooltip');
  const isFreeExploreMode = () => !window._isEmbeddedPortalLesson;
  let isRebuildingScene = false;
  const emitTopologyUiChanged = () => {
    if (!isRebuildingScene && typeof window.notifyParentTopologyChanged === 'function') {
      window.notifyParentTopologyChanged();
    }
  };

  const isTouchLowPower = Boolean(
    (typeof window !== 'undefined' && window.innerWidth <= 900) ||
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 && typeof window !== 'undefined' && window.innerWidth <= 1180)
  );
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isTouchLowPower ? 1.25 : 1.5));
  renderer.shadowMap.enabled = !isTouchLowPower;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:none;outline:none;';
  hostEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1.5, 0.1, 65);
  camera.position.set(0, 5.2, 7.6);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.085;
  controls.minDistance = 2.0;
  controls.maxDistance = 22.0;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.touches = {
    ONE: THREE.TOUCH.ROTATE,
    TWO: THREE.TOUCH.DOLLY_PAN,
  };
  controls.target.set(0, 0.45, 0);
  controls.update();

  // Studio 3-point workbench lighting so clear RJ45 plugs, gold pins, and ports look crisp
  const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.28);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.68);
  keyLight.position.set(4.5, 8.8, 5.5);
  keyLight.castShadow = !isTouchLowPower;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 26;
  const sc = 8.5;
  keyLight.shadow.camera.left = -sc;
  keyLight.shadow.camera.right = sc;
  keyLight.shadow.camera.top = sc;
  keyLight.shadow.camera.bottom = -sc;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xbae6fd, 0.78);
  fillLight.position.set(-5.0, 4.0, -5.0);
  scene.add(fillLight);

  const rearPortLight = new THREE.DirectionalLight(0xffffff, 0.85);
  rearPortLight.position.set(0.0, 3.2, -7.8);
  scene.add(rearPortLight);

  // Sculpted 3D Workbench Tabletop + Grid + Desk Mat
  const tableGeo = new THREE.CylinderGeometry(10.0, 10.2, 0.16, 48);
  const tableMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.78, metalness: 0.04 });
  const tableMesh = new THREE.Mesh(tableGeo, tableMat);
  tableMesh.position.y = -0.09;
  tableMesh.receiveShadow = true;
  scene.add(tableMesh);

  let gridHelper = new THREE.GridHelper(16, 24, 0x94a3b8, 0xcbd5e1);
  gridHelper.position.y = -0.004;
  scene.add(gridHelper);

  const nodesGroup = new THREE.Group();
  const portsOverlayGroup = new THREE.Group();
  const linksGroup = new THREE.Group();
  const animGroup = new THREE.Group();
  scene.add(nodesGroup);
  scene.add(portsOverlayGroup);
  scene.add(linksGroup);
  scene.add(animGroup);

  const st = {
    active: false,
    paused: false,
    board,
    hostEl,
    labelsEl,
    sheetEl,
    cableSheetEl,
    handBannerEl,
    renderer,
    scene,
    camera,
    controls,
    tableMat,
    gridHelper,
    nodesGroup,
    portsOverlayGroup,
    linksGroup,
    animGroup,
    nodeEntries: new Map(), // nodeId -> { node, group, ringMat, assembly, ... , portsMap }
    portRegistry: new Map(), // `${nodeId}::${portId}` -> portDescriptor+world+ringMat+chipEl
    linkEntries: [],        // { link, srcActor, tgtActor, cableMesh, tubeMat, beadMesh, curve, ... }
    selectedNodeId: null,
    selectedLinkId: null,
    hoveredPortKey: null,
    hoveredLinkId: null,
    showAllPortLabels: false,
    currentCamMode: 'iso',
    targetCamPos: null,
    targetLookAt: null,
    plugInAnims: new Map(), // `${linkId}:${side}` -> { startMs, durationMs }
    transientGhosts: [],    // unplugged-and-delete fading plug+cord animations
    handCarry: null,        // { anchorNodeId, anchorPortId, cableType, kind, colorHex, speed, worldPos, ... }
    rafId: 0,
    clock: new THREE.Clock(),
    resizeObserver: null,
  };

  const applyThemeColors = () => {
    const dark = isDarkTheme();
    scene.background = new THREE.Color(dark ? 0x0b1220 : 0xe8eff8);
    tableMat.color.setHex(dark ? 0x131d31 : 0xf1f5f9);
    scene.remove(st.gridHelper);
    st.gridHelper = new THREE.GridHelper(
      16,
      24,
      dark ? 0x334155 : 0x94a3b8,
      dark ? 0x1e293b : 0xdbe3ee
    );
    st.gridHelper.position.y = -0.003;
    scene.add(st.gridHelper);
    board.classList.toggle('m3d-dark', dark);
  };

  const getObstacles = (excludeIds = []) => {
    const ex = new Set(excludeIds);
    const list = [];
    st.nodeEntries.forEach((entry, id) => {
      if (ex.has(id)) return;
      list.push({
        id,
        x: entry.group.position.x,
        z: entry.group.position.z,
        radius: entry.radius || 0.92,
      });
    });
    return list;
  };

  const findLinkOnPort = (nodeId, portId) => {
    const links = (window.studioState && window.studioState.links) || [];
    const entry = st.nodeEntries.get(nodeId);
    const candidates = entry ? new Set(entry.portsMap.keys()) : new Set();
    return links.find((l) => {
      if (l.srcId === nodeId && matchCatalogPortId(l.srcPort, candidates) === portId) return true;
      if (l.tgtId === nodeId && matchCatalogPortId(l.tgtPort, candidates) === portId) return true;
      return false;
    }) || null;
  };

  const selectLink = (linkId) => {
    st.selectedLinkId = linkId || null;
    if (st.selectedLinkId) {
      st.selectedNodeId = null;
      if (window.studioState) window.studioState.selectedLinkId = st.selectedLinkId;
    }

    st.nodeEntries.forEach((entry, id) => {
      const sel = id === st.selectedNodeId;
      entry.ringMat.color.setHex(sel ? 0x38bdf8 : (entry.node.power === false ? 0xef4444 : 0x22c55e));
      entry.ringMat.emissive.setHex(sel ? 0x0284c7 : 0x000000);
      entry.ringMat.emissiveIntensity = sel ? 0.9 : 0.15;
      if (entry.labelEl) entry.labelEl.classList.toggle('selected', sel);
    });

    st.linkEntries.forEach((le) => {
      const isSel = le.link.id === st.selectedLinkId;
      if (le.tubeMat) {
        le.tubeMat.emissiveIntensity = isSel ? 0.85 : (le.up ? (le.isWifi ? 0.78 : 0.25) : 0.12);
      }
      if (le.labelEl) le.labelEl.classList.toggle('selected', isSel);
      [le.srcActor, le.tgtActor].forEach((act) => {
        if (act && act.collarMat) {
          act.collarMat.emissive.setHex(isSel ? 0x38bdf8 : 0x000000);
          act.collarMat.emissiveIntensity = isSel ? 1.4 : 0;
        }
      });
    });

    if (st.selectedLinkId) {
      sheetEl.style.display = 'none';
      delete sheetEl.dataset.nodeId;
      delete sheetEl.dataset.catalogKey;
      const le = st.linkEntries.find((x) => x.link.id === st.selectedLinkId);
      if (le) {
        const sNode = st.nodeEntries.get(le.link.srcId)?.node;
        const tNode = st.nodeEntries.get(le.link.tgtId)?.node;
        const sName = sNode ? sNode.name : le.link.srcId;
        const tName = tNode ? tNode.name : le.link.tgtId;
        const spdTxt = le.link.speed >= 1000 ? `${le.link.speed / 1000}G` : `${le.link.speed}M`;
        cableSheetEl.style.display = 'flex';
        cableSheetEl.dataset.linkId = le.link.id;
        cableSheetEl.querySelector('#m3d-cable-name').textContent = `🔌 ${sName} [${le.link.srcPort}] ⇄ ${tName} [${le.link.tgtPort}]`;
        cableSheetEl.querySelector('#m3d-cable-spd').textContent = spdTxt;
        cableSheetEl.querySelector('#m3d-cable-dot').style.background = le.up ? '#22c55e' : '#ef4444';
        const shortLabel = (n) => (n && n.model) || (n && n.name) || '';
        const sBtnLabel = shortLabel(sNode) || sName;
        const tBtnLabel = shortLabel(tNode) || tName;
        const btnPullTgt = cableSheetEl.querySelector('#m3d-btn-pull-tgt');
        const btnPullSrc = cableSheetEl.querySelector('#m3d-btn-pull-src');
        if (btnPullTgt) btnPullTgt.textContent = `✋ Rút ${tBtnLabel}`;
        if (btnPullSrc) btnPullSrc.textContent = `✋ Rút ${sBtnLabel}`;
      }
    } else {
      cableSheetEl.style.display = 'none';
      delete cableSheetEl.dataset.linkId;
    }
    emitTopologyUiChanged();
  };

  const renderDevicePortChipsInSheet = (entry) => {
    const row = sheetEl.querySelector('#m3d-device-ports-row');
    if (!row || !entry) return;
    row.innerHTML = '';
    const dev = getDeviceCatalog(entry.catalogKey);
    const ports = (dev && dev.ports) || [];
    const allowWifiPill = isFreeExploreMode();
    ports.filter((p) => allowWifiPill || getPortKind(p) !== 'wifi').forEach((p) => {
      const link = findLinkOnPort(entry.node.id, p.id);
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'm3d-dev-port-pill' + (link ? ' occupied' : '');
      pill.dataset.nodeId = entry.node.id;
      pill.dataset.portId = p.id;
      pill.innerHTML = link
        ? `<span>${p.short || p.id}</span><em>✋ Rút</em>`
        : `<span>${p.short || p.id}</span><em>➕ Cắm</em>`;
      pill.onclick = (ev) => {
        ev.stopPropagation();
        if (link) {
          const endSide = link.srcId === entry.node.id ? 'src' : 'tgt';
          startUnplugAndHold(link.id, endSide);
        } else {
          beginHandCarryFromPort(entry.node.id, p.id);
        }
      };
      row.appendChild(pill);
    });
  };

  const selectNode = (nodeId) => {
    if (nodeId) {
      st.selectedLinkId = null;
      cableSheetEl.style.display = 'none';
      delete cableSheetEl.dataset.linkId;
    }
    st.selectedNodeId = nodeId || null;
    if (window.studioState) {
      window.studioState.selectedNodeId = st.selectedNodeId;
    }

    st.nodeEntries.forEach((entry, id) => {
      const sel = id === st.selectedNodeId;
      entry.ringMat.color.setHex(sel ? 0x38bdf8 : (entry.node.power === false ? 0xef4444 : 0x22c55e));
      entry.ringMat.emissive.setHex(sel ? 0x0284c7 : 0x000000);
      entry.ringMat.emissiveIntensity = sel ? 0.9 : 0.15;
      if (entry.labelEl) entry.labelEl.classList.toggle('selected', sel);
    });

    const selectedEntry = st.selectedNodeId ? st.nodeEntries.get(st.selectedNodeId) : null;
    if (selectedEntry) {
      const n = selectedEntry.node;
      sheetEl.style.display = 'flex';
      sheetEl.dataset.nodeId = n.id;
      sheetEl.dataset.catalogKey = selectedEntry.catalogKey || '';
      sheetEl.querySelector('#m3d-sheet-name').textContent = n.name;
      sheetEl.querySelector('#m3d-sheet-ip').textContent = n.ip || '';
      const dot = sheetEl.querySelector('#m3d-sheet-dot');
      if (dot) dot.style.background = n.power === false ? '#ef4444' : '#22c55e';
      renderDevicePortChipsInSheet(selectedEntry);
    } else {
      sheetEl.style.display = 'none';
      delete sheetEl.dataset.nodeId;
      delete sheetEl.dataset.catalogKey;
    }
    emitTopologyUiChanged();
  };

  const computeSceneBounds = () => {
    const box = new THREE.Box3();
    if (st.nodeEntries.size === 0) {
      box.set(new THREE.Vector3(-2.5, 0, -1.5), new THREE.Vector3(2.5, 1.8, 1.5));
      return box;
    }
    st.nodeEntries.forEach((entry) => {
      const p = entry.group.position;
      box.expandByPoint(new THREE.Vector3(p.x - 1.15, 0, p.z - 0.95));
      box.expandByPoint(new THREE.Vector3(p.x + 1.15, entry.height || 1.6, p.z + 0.95));
    });
    return box;
  };

  const fitCameraToPreset = (camMode = 'iso', immediate = false, focusNodeId = null) => {
    st.currentCamMode = camMode;
    board.querySelectorAll('.m3d-cam-btn').forEach((btn) => {
      const mode = btn.dataset.m3dCam;
      btn.classList.toggle('active', mode === camMode || (camMode === 'fit' && mode === 'iso'));
    });

    const focusEntry = focusNodeId ? st.nodeEntries.get(focusNodeId) : null;
    const box = computeSceneBounds();
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);

    const aspect = Math.max(0.45, camera.aspect || 1.0);
    const vFovRad = THREE.MathUtils.degToRad(camera.fov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);

    let dir;
    if (camMode === 'top') {
      dir = new THREE.Vector3(0, 1.0, 0.24).normalize();
    } else if (camMode === 'front') {
      dir = new THREE.Vector3(0, 0.44, 1.0).normalize();
    } else if (camMode === 'ports' || camMode === 'rear') {
      // Ergonomic 3/4 rear angle (~22 deg offset) shows BOTH flat & tower router ports simultaneously
      dir = new THREE.Vector3(-0.34, 0.48, -1.0).normalize();
    } else {
      dir = aspect < 0.9
        ? new THREE.Vector3(0.32, 0.72, 1.0).normalize()
        : new THREE.Vector3(0.34, 0.56, 1.0).normalize();
    }

    const spanW = focusEntry ? 2.8 : Math.max(3.2, size.x + 1.1);
    const spanH = focusEntry ? 1.8 : Math.max(1.8, size.y + 0.9);
    const spanD = focusEntry ? 2.2 : Math.max(2.2, size.z + 1.1);

    const distForW = (spanW * 0.56) / Math.tan(hFovRad / 2);
    const distForD = (spanD * 0.56) / Math.tan(vFovRad / 2);
    const distForH = (spanH * 0.65) / Math.tan(vFovRad / 2);
    const baseDist = focusEntry
      ? Math.max(3.6, Math.min(5.2, distForW))
      : Math.max(4.6, distForW, distForD, distForH);

    const isCompactViewport = (hostEl.clientHeight || window.innerHeight) <= 520 || aspect < 0.85;
    const baseCenter = focusEntry ? focusEntry.group.position.clone() : center;
    const targetY = isCompactViewport ? (size.y * 0.22 - 0.14) : (center.y * 0.72);
    const target = new THREE.Vector3(baseCenter.x, focusEntry ? (focusEntry.height * 0.42) : targetY, baseCenter.z);
    const pos = target.clone().add(dir.multiplyScalar(baseDist));

    if (immediate) {
      camera.position.copy(pos);
      controls.target.copy(target);
      controls.update();
      st.targetCamPos = null;
      st.targetLookAt = null;
    } else {
      st.targetCamPos = pos;
      st.targetLookAt = target;
    }
  };

  /** Clear & rebuild handCarry UI + 3D actors */
  const disposeHandCarryMeshes = () => {
    if (!st.handCarry) return;
    [
      st.handCarry.anchorPlug && st.handCarry.anchorPlug.group,
      st.handCarry.handPlug && st.handCarry.handPlug.group,
      st.handCarry.cableMesh,
      st.handCarry.snapHalo,
    ].forEach((m) => {
      if (m) {
        animGroup.remove(m);
        disposeObjectSubtree(m);
      }
    });
    st.handCarry = null;
  };

  const updateHandBannerUi = () => {
    if (!st.handCarry) {
      handBannerEl.style.display = 'none';
      return;
    }
    const hc = st.handCarry;
    const anchorNode = st.nodeEntries.get(hc.anchorNodeId)?.node;
    const anchorName = anchorNode ? anchorNode.name : hc.anchorNodeId;

    handBannerEl.style.display = 'flex';
    const textEl = handBannerEl.querySelector('#m3d-hand-text');
    const targetsEl = handBannerEl.querySelector('#m3d-hand-targets');
    const snapPort = hc.snapPortKey ? st.portRegistry.get(hc.snapPortKey) : null;

    if (snapPort) {
      const tNode = st.nodeEntries.get(snapPort.nodeId)?.node;
      textEl.textContent = `🧲 Chạm để cắm vào ${tNode ? tNode.name : snapPort.nodeId} [${snapPort.short}]`;
    } else {
      textEl.textContent = `✋ Đang cầm dây từ ${anchorName} [${hc.anchorPortId}] ➔ Chạm cổng trống để cắm`;
    }

    // Build 1-tap Target Port chips (especially vital on Mobile touch screens!)
    targetsEl.innerHTML = '';
    const freeExplore = isFreeExploreMode();
    const targetCandidates = [];
    st.portRegistry.forEach((pInfo, key) => {
      if (pInfo.nodeId === hc.anchorNodeId) return;
      if (!freeExplore && pInfo.kind !== hc.kind) return;
      if (pInfo.isVirtualWifi && !freeExplore) return;
      const tNode = st.nodeEntries.get(pInfo.nodeId)?.node;
      if (!tNode) return;
      targetCandidates.push({ key, pInfo, tNode });
    });
    targetCandidates.sort((a, b) => {
      const aMatch = a.pInfo.kind === hc.kind ? 0 : 1;
      const bMatch = b.pInfo.kind === hc.kind ? 0 : 1;
      return aMatch - bMatch;
    });
    targetCandidates.forEach(({ key, pInfo, tNode }) => {
      const occupied = findLinkOnPort(pInfo.nodeId, pInfo.portId);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'm3d-hand-chip' + (hc.snapPortKey === key ? ' snapped' : '') + (occupied ? ' occupied' : '');
      chip.dataset.nodeId = pInfo.nodeId;
      chip.dataset.portId = pInfo.portId;
      chip.dataset.portKind = pInfo.kind || 'eth';
      chip.textContent = `${tNode.name} • ${pInfo.short || pInfo.portId}${occupied ? ' (Đổi)' : ''}`;
      chip.onclick = (ev) => {
        ev.stopPropagation();
        completeHandCarryToPort(pInfo.nodeId, pInfo.portId);
      };
      targetsEl.appendChild(chip);
    });
  };

  const cancelHandCarry = (silent = false) => {
    disposeHandCarryMeshes();
    updateHandBannerUi();
    if (!silent) {
      if (typeof window.showToast === 'function') {
        window.showToast('🖐️ Đã thả đầu dây cáp');
      }
      emitTopologyUiChanged();
    }
  };

  const beginHandCarryFromPort = (anchorNodeId, anchorPortId, initOpts = {}) => {
    cancelHandCarry(true);
    selectNode(null);
    selectLink(null);

    const pKey = `${anchorNodeId}::${anchorPortId}`;
    const anchorPort = st.portRegistry.get(pKey);
    if (!anchorPort) return;

    const kind = initOpts.kind || anchorPort.kind || 'eth';
    const cableType = initOpts.cableType || (kind === 'fiber' ? 'FIBER_SC' : ((window.studioState && window.studioState.currentCableType !== 'AUTO' && window.studioState.currentCableType) || 'ETH_CAT6A'));
    const colorHex = initOpts.colorHex || (kind === 'fiber' ? LINK_COLOR_MAP.FIBER_SC : (cableType === 'ETH_CAT5E' ? LINK_COLOR_MAP.ETH_CAT5E : LINK_COLOR_MAP.ETH_CAT6A_FAST));

    // Anchor plug seated in anchorPort + loose plug held in hand
    const anchorPlug = createRealisticPlugActor(kind, colorHex, { stageHandAnchor: true });
    anchorPlug.group.position.copy(anchorPort.worldPos);
    orientPlugGroup(anchorPlug.group, anchorPort.worldNormal, anchorPort.roll);
    animGroup.add(anchorPlug.group);

    const handPlug = createRealisticPlugActor(kind, colorHex, { stageHandLoose: true });
    const startWorld = initOpts.startWorldPos
      ? initOpts.startWorldPos.clone()
      : anchorPort.worldPos.clone().addScaledVector(anchorPort.worldNormal, 0.58);
    if (!initOpts.startWorldPos) startWorld.y = Math.max(0.72, startWorld.y + 0.42);
    handPlug.group.position.copy(startWorld);
    animGroup.add(handPlug.group);

    const snapHaloMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
    const snapHalo = new THREE.Mesh(new THREE.RingGeometry(0.085, 0.125, 24), snapHaloMat);
    snapHalo.visible = false;
    animGroup.add(snapHalo);

    const tubeMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.25,
      roughness: 0.34,
      metalness: 0.08,
    });
    const cableMesh = new THREE.Mesh(new THREE.BufferGeometry(), tubeMat);
    cableMesh.castShadow = true;
    animGroup.add(cableMesh);

    // If pulled from an occupied port, smoothly slide from flush (0) -> lifted hover!
    const now = performance.now();
    st.handCarry = {
      anchorNodeId,
      anchorPortId,
      anchorPort,
      cableType,
      kind,
      colorHex,
      anchorPlug,
      handPlug,
      snapHalo,
      cableMesh,
      tubeMat,
      extractStartMs: initOpts.animateExtract ? now : 0,
      extractDurMs: 420,
      extractFromPos: initOpts.extractFromPos ? initOpts.extractFromPos.clone() : null,
      extractNormal: initOpts.extractNormal ? initOpts.extractNormal.clone() : null,
      cursorWorld: startWorld.clone(),
      currentWorld: startWorld.clone(),
      snapPortKey: null,
    };

    if (!initOpts.animateExtract) {
      // Newly started from free port -> subtle anchor insert animation
      st.handCarry.anchorInsertStartMs = now;
    }

    updateHandBannerUi();
    emitTopologyUiChanged();
    // Automatically tilt to rear/ports view if on iso so user can see all ports clearly
    if (st.currentCamMode === 'front' && kind !== 'wifi') {
      fitCameraToPreset('ports', false);
    }
  };

  const startUnplugAndHold = (linkId, pullSide = 'tgt') => {
    const links = (window.studioState && window.studioState.links) || [];
    const link = links.find((l) => l.id === linkId);
    if (!link) return;

    const srcEntry = st.nodeEntries.get(link.srcId);
    const tgtEntry = st.nodeEntries.get(link.tgtId);
    const srcPortId = srcEntry ? matchCatalogPortId(link.srcPort, new Set(srcEntry.portsMap.keys())) : link.srcPort;
    const tgtPortId = tgtEntry ? matchCatalogPortId(link.tgtPort, new Set(tgtEntry.portsMap.keys())) : link.tgtPort;

    const keepNodeId = pullSide === 'src' ? link.tgtId : link.srcId;
    const keepPortId = pullSide === 'src' ? tgtPortId : srcPortId;
    const pullNodeId = pullSide === 'src' ? link.srcId : link.tgtId;
    const pullPortId = pullSide === 'src' ? srcPortId : tgtPortId;
    const pulledPort = st.portRegistry.get(`${pullNodeId}::${pullPortId}`);

    const kind = link.cableType === 'FIBER_SC' ? 'fiber' : 'eth';
    const colorHex = getLinkColor(link, new Map(Array.from(st.nodeEntries.entries()).map(([k, v]) => [k, v.node])));

    // Record exact world socket from where plug pulls out BEFORE removing link
    const extractFromPos = pulledPort ? pulledPort.worldPos.clone() : new THREE.Vector3(0, 0.35, 0);
    const extractNormal = pulledPort ? pulledPort.worldNormal.clone() : new THREE.Vector3(0, 0.3, -1).normalize();
    const restHoverPos = extractFromPos.clone().addScaledVector(extractNormal, 0.56);
    restHoverPos.y = Math.max(0.68, restHoverPos.y + 0.36);

    selectLink(null);
    if (typeof window.removeLinkById === 'function') {
      window.removeLinkById(linkId, { skipStageRefresh: true });
    }
    rebuildScene();

    if (link.cableType === 'WIFI_MESH') {
      if (typeof window.showToast === 'function') window.showToast('📶 Đã ngắt liên kết Wi-Fi Mesh');
      return;
    }

    beginHandCarryFromPort(keepNodeId, keepPortId, {
      cableType: link.cableType,
      kind,
      colorHex,
      animateExtract: true,
      extractFromPos,
      extractNormal,
      startWorldPos: restHoverPos,
    });

    if (typeof window.showToast === 'function') {
      const pullNodeName = st.nodeEntries.get(pullNodeId)?.node?.name || pullNodeId;
      window.showToast(`✋ Đã rút đầu dây khỏi ${pullNodeName} [${pullPortId}] — Chạm cổng khác để cắm lại!`);
    }
  };

  const startUnplugAndDelete = (linkId) => {
    const le = st.linkEntries.find((x) => x.link.id === linkId);
    const snapshot = le ? {
      isWifi: le.isWifi,
      kind: le.kind,
      colorHex: le.colorHex,
      srcPos: le.srcPort.worldPos.clone(),
      srcNorm: le.srcPort.worldNormal.clone(),
      srcRoll: le.srcPort.roll,
      tgtPos: le.tgtPort.worldPos.clone(),
      tgtNorm: le.tgtPort.worldNormal.clone(),
      tgtRoll: le.tgtPort.roll,
      excludeIds: [le.link.srcId, le.link.tgtId],
    } : null;

    selectLink(null);
    if (typeof window.removeLinkById === 'function') {
      window.removeLinkById(linkId, { skipStageRefresh: true });
    }
    rebuildScene();

    if (snapshot && !snapshot.isWifi) {
      const srcActor = createRealisticPlugActor(snapshot.kind, snapshot.colorHex, {});
      const tgtActor = createRealisticPlugActor(snapshot.kind, snapshot.colorHex, {});
      const tubeMat = new THREE.MeshStandardMaterial({
        color: snapshot.colorHex,
        roughness: 0.35,
        transparent: true,
        opacity: 1.0,
      });
      const cableMesh = new THREE.Mesh(new THREE.BufferGeometry(), tubeMat);
      animGroup.add(srcActor.group);
      animGroup.add(tgtActor.group);
      animGroup.add(cableMesh);
      st.transientGhosts.push({
        startMs: performance.now(),
        durationMs: 480,
        snapshot,
        srcActor,
        tgtActor,
        cableMesh,
        tubeMat,
      });
    }

    if (typeof window.showToast === 'function') {
      window.showToast('✂️ Đã rút tháo bỏ dây cáp hoàn toàn');
    }
  };

  const completeHandCarryToPort = (tgtNodeId, tgtPortId) => {
    const hc = st.handCarry;
    if (!hc || tgtNodeId === hc.anchorNodeId) return;

    const srcNode = st.nodeEntries.get(hc.anchorNodeId)?.node;
    const tgtNode = st.nodeEntries.get(tgtNodeId)?.node;
    const srcDev = srcNode ? getDeviceCatalog(srcNode.catalogKey) : null;
    const tgtDev = tgtNode ? getDeviceCatalog(tgtNode.catalogKey) : null;
    const srcPortObj = (srcDev && srcDev.ports || []).find((p) => p.id === hc.anchorPortId);
    const tgtPortObj = (tgtDev && tgtDev.ports || []).find((p) => p.id === tgtPortId);

    const p1Speed = (srcPortObj && srcPortObj.speed) || 1000;
    const p2Speed = (tgtPortObj && tgtPortObj.speed) || 1000;
    let speed = Math.min(p1Speed, p2Speed);
    let finalCable = hc.cableType || 'ETH_CAT6A';
    const srcKind = hc.kind || getPortKind(srcPortObj || hc.anchorPortId);
    const tgtKind = getPortKind(tgtPortObj || tgtPortId);
    const mixedMedia = srcKind !== tgtKind;
    if (srcKind === 'wifi' || tgtKind === 'wifi') {
      finalCable = 'WIFI_MESH';
    } else if (srcKind === 'fiber' || tgtKind === 'fiber') {
      finalCable = (srcKind === 'fiber' && tgtKind === 'fiber')
        ? 'FIBER_SC'
        : (finalCable === 'FIBER_SC' ? 'FIBER_SC' : 'ETH_CAT6A');
    } else if (finalCable === 'ETH_CAT5E' && speed > 1000) {
      speed = 1000;
    }

    cancelHandCarry(true);

    if (typeof window.createLink === 'function') {
      const created = window.createLink(hc.anchorNodeId, hc.anchorPortId, tgtNodeId, tgtPortId, finalCable, speed);
      if (created && created.id) {
        st.plugInAnims.set(`${created.id}:tgt`, {
          startMs: performance.now(),
          durationMs: 390,
        });
      }
      if (typeof window.renderCanvas === 'function') {
        window.renderCanvas();
      } else {
        rebuildScene();
      }
      if (typeof window.syncZteBackend === 'function') window.syncZteBackend();
      if (typeof window.showToast === 'function') {
        const spdTxt = speed >= 1000 ? `${speed / 1000} Gbps` : `${speed} Mbps`;
        const mixNote = mixedMedia ? ' (nối tự do đa chuẩn)' : '';
        window.showToast(`✅ Đã cắm chắc vào ${tgtNode ? tgtNode.name : tgtNodeId} [${tgtPortId}] (${spdTxt})${mixNote}`);
      }
    }
  };

  /**
   * Build 3D tabletop Black 12V DC power cord sweeping smoothly from router's barrel jack onto desk
   */
  const addGroundedDcCord = (nodeRoot, dcPos, dcNorm, isPowered) => {
    if (!isPowered || !dcPos) return;
    const start = dcPos.clone().addScaledVector(dcNorm, 0.14);
    const mid = dcPos.clone().addScaledVector(dcNorm, 0.34);
    mid.y = Math.max(0.022, start.y * 0.42);
    const floor1 = dcPos.clone().addScaledVector(dcNorm, 0.62);
    floor1.y = 0.020;
    const floor2 = new THREE.Vector3(floor1.x - 0.18, 0.020, Math.min(-0.88, floor1.z - 0.25));
    const curve = new THREE.CatmullRomCurve3([start, mid, floor1, floor2]);
    const cordMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6, metalness: 0.05 });
    const cord = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.015, 8, false), cordMat);
    cord.castShadow = true;
    nodeRoot.add(cord);
  };

  const rebuildScene = () => {
    isRebuildingScene = true;
    try {
    applyThemeColors();
    const nodes = (window.studioState && Array.isArray(window.studioState.nodes)) ? window.studioState.nodes : [];
    const links = (window.studioState && Array.isArray(window.studioState.links)) ? window.studioState.links : [];
    const nodesById = new Map(nodes.map((n) => [n.id, n]));
    const isPortrait = (hostEl.clientWidth || window.innerWidth) < 560;
    const layoutMap = computeDevice3DLayout(nodes, isPortrait);

    // Clear previous scene groups safely without erasing handCarry / active animations
    while (nodesGroup.children.length) {
      const ch = nodesGroup.children[0];
      nodesGroup.remove(ch);
      disposeObjectSubtree(ch);
    }
    while (portsOverlayGroup.children.length) {
      const ch = portsOverlayGroup.children[0];
      portsOverlayGroup.remove(ch);
      disposeObjectSubtree(ch);
    }
    while (linksGroup.children.length) {
      const ch = linksGroup.children[0];
      linksGroup.remove(ch);
      disposeObjectSubtree(ch);
    }
    st.nodeEntries.clear();
    st.portRegistry.clear();
    st.linkEntries = [];
    labelsEl.innerHTML = '';

    const hintPill = board.querySelector('#m3d-hint-pill');
    if (hintPill) {
      hintPill.textContent = nodes.length === 0
        ? '👇 Chọn thiết bị ở kệ bên dưới để thêm lên Bảng 3D!'
        : (isPortrait ? '☝️ Vuốt xoay • Chạm cổng/cáp' : '☝️ Kéo xoay 360° • Click cổng hoặc dây cáp để rút/cắm');
    }

    const padGeo = new THREE.CylinderGeometry(1.12, 1.18, 0.036, 36);
    const padMatBase = new THREE.MeshStandardMaterial({
      color: isDarkTheme() ? 0x1e293b : 0xffffff,
      roughness: 0.48,
      metalness: 0.08,
    });
    const ringGeo = new THREE.TorusGeometry(1.15, 0.022, 10, 40);
    ringGeo.rotateX(Math.PI / 2);

    nodes.forEach((node) => {
      const dev = getDeviceCatalog(node.catalogKey);
      const pos2d = layoutMap.get(node.id) || { x: 0, z: 0 };

      const nodeRoot = new THREE.Group();
      nodeRoot.position.set(pos2d.x, 0, pos2d.z);

      const pad = new THREE.Mesh(padGeo, padMatBase);
      pad.position.y = 0.018;
      pad.receiveShadow = true;
      nodeRoot.add(pad);

      const ringMat = new THREE.MeshStandardMaterial({
        color: node.power === false ? 0xef4444 : 0x22c55e,
        emissive: 0x000000,
        emissiveIntensity: 0.2,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.038;
      nodeRoot.add(ring);

      let assembly = null;
      let isFull3d = false;
      let devHeight = 1.45;
      let devPortZ = -0.64;
      let devRadius = 0.96;
      let portDescMap = { ports: {}, dcPower: null };

      if (window.FtcMesh3D && typeof window.FtcMesh3D.createAssembly === 'function' && window.FtcMesh3D.supportsDevice(node.catalogKey)) {
        const created = window.FtcMesh3D.createAssembly(node.catalogKey);
        if (created && created.assembly) {
          assembly = created.assembly;
          isFull3d = true;
          assembly.root.position.y = TABLE_SURFACE_Y;
          nodeRoot.add(assembly.root);
          window.FtcMesh3D.syncAssembly(node.catalogKey, assembly, node, links, 0, { stageMode: true });
          if (typeof window.FtcMesh3D.getPortDescriptors === 'function') {
            portDescMap = window.FtcMesh3D.getPortDescriptors(node.catalogKey, assembly, (dev && dev.ports) || []);
          }

          const b = new THREE.Box3().setFromObject(assembly.root);
          const s = new THREE.Vector3();
          b.getSize(s);
          devHeight = Math.max(0.9, s.y + 0.15);
          devPortZ = -(s.z * 0.48);
          devRadius = Math.max(s.x, s.z) * 0.56;

          if (portDescMap.dcPower) {
            const dcWorldInNode = portDescMap.dcPower.localPos.clone().add(new THREE.Vector3(0, TABLE_SURFACE_Y, 0));
            addGroundedDcCord(nodeRoot, dcWorldInNode, portDescMap.dcPower.normal, node.power !== false);
          }
        }
      }

      if (!assembly) {
        const generic = createGenericDeviceGroup(node, dev);
        generic.root.position.y = TABLE_SURFACE_Y;
        nodeRoot.add(generic.root);
        devHeight = generic.height;
        devPortZ = generic.portZ;
        devRadius = generic.radius || 0.90;
        portDescMap = generic.portDescriptors || { ports: {}, dcPower: null };
        if (node.power === false && generic.ledMat) {
          generic.ledMat.color.setHex(0xef4444);
          generic.ledMat.emissive.setHex(0xef4444);
        }
        if (portDescMap.dcPower) {
          const dcWorldInNode = portDescMap.dcPower.localPos.clone().add(new THREE.Vector3(0, TABLE_SURFACE_Y, 0));
          addGroundedDcCord(nodeRoot, dcWorldInNode, portDescMap.dcPower.normal, node.power !== false);
        }
      }

      // Stamp click userData on chassis meshes & update matrices so world port coords are exact
      nodeRoot.traverse((ch) => {
        if (ch.isMesh) ch.userData.stageNodeId = node.id;
      });
      nodesGroup.add(nodeRoot);
      nodeRoot.updateMatrixWorld(true);

      // Register Interactive Port Bezel Rings, Hitboxes & Projected HTML Port Badges
      const portsMap = new Map();
      const catalogPorts = (dev && dev.ports) || [];
      Object.entries(portDescMap.ports || {}).forEach(([portId, pDesc]) => {
        const catPort = catalogPorts.find((p) => p.id === portId) || {};
        const worldPos = pDesc.localPos.clone();
        worldPos.y += TABLE_SURFACE_Y;
        worldPos.add(nodeRoot.position);
        const worldNormal = pDesc.normal.clone().normalize();
        const channelWorld = Array.isArray(pDesc.channelExit)
          ? pDesc.channelExit.map((wp) => wp.clone().add(new THREE.Vector3(nodeRoot.position.x, TABLE_SURFACE_Y, nodeRoot.position.z)))
          : null;

        // Visible Interactive Bezel Halo Ring on port face
        const ringColor = pDesc.kind === 'fiber' ? 0x22c55e : (String(portId).includes('WAN') ? 0x38bdf8 : 0x94a3b8);
        const socketRingMat = new THREE.MeshBasicMaterial({
          color: ringColor,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
        });
        const socketRing = new THREE.Mesh(new THREE.RingGeometry(0.056, 0.072, 20), socketRingMat);
        socketRing.position.copy(worldPos).addScaledVector(worldNormal, 0.008);
        socketRing.quaternion.setFromUnitVectors(V_FWD, worldNormal);
        portsOverlayGroup.add(socketRing);

        // Generous invisible collider for Mouse + Touch finger precision
        const portHit = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 0.16, 0.18),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        portHit.position.copy(worldPos).addScaledVector(worldNormal, 0.04);
        portHit.quaternion.setFromUnitVectors(V_FWD, worldNormal);
        portHit.userData = {
          stageNodeId: node.id,
          stagePortId: portId,
          stagePortKey: `${node.id}::${portId}`,
        };
        portsOverlayGroup.add(portHit);

        // Mini projected HTML port chip
        const shortChipText = formatShortPortLabel(portId, catPort);
        const chipEl = document.createElement('button');
        chipEl.type = 'button';
        chipEl.className = 'm3d-port-chip';
        chipEl.dataset.nodeId = node.id;
        chipEl.dataset.portId = portId;
        chipEl.textContent = shortChipText;
        chipEl.onclick = (ev) => {
          ev.stopPropagation();
          onPortClicked(node.id, portId);
        };
        labelsEl.appendChild(chipEl);

        const isHorizBank = !pDesc.roll && pDesc.kind === 'eth';
        const isVertBank = Boolean(pDesc.roll) && pDesc.kind === 'eth';
        const ethIdx = (isHorizBank || isVertBank) ? portsMap.size : 0;
        const pRec = {
          nodeId: node.id,
          portId,
          short: shortChipText,
          name: catPort.name || portId,
          kind: pDesc.kind || getPortKind(portId),
          roll: pDesc.roll || 0,
          chipOffsetX: isVertBank ? (ethIdx % 2 === 0 ? -22 : 22) : 0,
          chipOffsetY: isHorizBank ? (ethIdx % 2 === 0 ? 13 : -15) : 0,
          worldPos,
          worldNormal,
          channelWorld,
          socketRing,
          socketRingMat,
          chipEl,
        };
        portsMap.set(portId, pRec);
        st.portRegistry.set(`${node.id}::${portId}`, pRec);
      });

      // In Free Lab Sandbox, also register Wi-Fi Mesh / WLAN ports so any wireless link works in 3D
      if (isFreeExploreMode()) {
        catalogPorts.filter((cp) => getPortKind(cp) === 'wifi' && !portsMap.has(cp.id)).forEach((wp) => {
          const wWorld = new THREE.Vector3(nodeRoot.position.x, TABLE_SURFACE_Y + Math.max(0.75, devHeight * 0.72), nodeRoot.position.z);
          const wNorm = new THREE.Vector3(0, 1, 0);
          const dummyMat = new THREE.MeshBasicMaterial({ visible: false });
          const dummyRing = new THREE.Object3D();
          const wChip = document.createElement('button');
          wChip.type = 'button';
          wChip.className = 'm3d-port-chip';
          wChip.dataset.nodeId = node.id;
          wChip.dataset.portId = wp.id;
          wChip.textContent = formatShortPortLabel(wp.id, wp);
          wChip.onclick = (ev) => {
            ev.stopPropagation();
            onPortClicked(node.id, wp.id);
          };
          labelsEl.appendChild(wChip);
          const wRec = {
            nodeId: node.id,
            portId: wp.id,
            short: wp.short || wp.id,
            name: wp.name || wp.id,
            kind: 'wifi',
            isVirtualWifi: true,
            roll: 0,
            chipOffsetX: 0,
            chipOffsetY: -18,
            worldPos: wWorld,
            worldNormal: wNorm,
            channelWorld: null,
            socketRing: dummyRing,
            socketRingMat: dummyMat,
            chipEl: wChip,
          };
          portsMap.set(wp.id, wRec);
          st.portRegistry.set(`${node.id}::${wp.id}`, wRec);
        });
      }

      // Projected Node Nameplate Pill
      const labelEl = document.createElement('button');
      labelEl.type = 'button';
      labelEl.className = 'm3d-node-label' + (node.power === false ? ' power-off' : '');
      labelEl.dataset.nodeId = node.id;
      labelEl.dataset.catalogKey = node.catalogKey || '';
      labelEl.innerHTML = `
        <span class="m3d-lbl-dot"></span>
        <span class="m3d-lbl-name">${node.name}</span>
        <span class="m3d-lbl-ip">${node.ip || ''}</span>
      `;
      labelEl.onclick = (ev) => {
        ev.stopPropagation();
        if (st.handCarry) {
          // Clicking router label while carrying picks best compatible port automatically!
          const bestFree = findBestFreeTargetPort(node.id, st.handCarry.kind);
          if (bestFree) {
            completeHandCarryToPort(node.id, bestFree.portId);
            return;
          }
        }
        if (window.studioState && window.studioState.currentTool === 'wire' && typeof window.handleWireToolNodeClick === 'function') {
          window.handleWireToolNodeClick(node.id, ev);
          return;
        }
        selectNode(node.id);
      };
      labelsEl.appendChild(labelEl);

      st.nodeEntries.set(node.id, {
        node,
        group: nodeRoot,
        ringMat,
        assembly,
        isFull3d,
        catalogKey: node.catalogKey,
        labelEl,
        height: devHeight,
        portZ: devPortZ,
        radius: devRadius,
        portsMap,
      });
    });

    // Build Real End-to-End 3D Connectors + Grounded Tabletop Cables for EVERY Link
    links.forEach((link, idx) => {
      const srcEntry = st.nodeEntries.get(link.srcId);
      const tgtEntry = st.nodeEntries.get(link.tgtId);
      if (!srcEntry || !tgtEntry) return;

      const colorHex = getLinkColor(link, nodesById);
      const isUp = colorHex !== LINK_COLOR_MAP.DOWN;
      const isWifi = link.cableType === 'WIFI_MESH';
      const isFiber = link.cableType === 'FIBER_SC';
      const kind = isFiber ? 'fiber' : 'eth';

      const srcPid = matchCatalogPortId(link.srcPort, new Set(srcEntry.portsMap.keys()));
      const tgtPid = matchCatalogPortId(link.tgtPort, new Set(tgtEntry.portsMap.keys()));
      const srcPort = srcEntry.portsMap.get(srcPid);
      const tgtPort = tgtEntry.portsMap.get(tgtPid);

      let srcActor = null;
      let tgtActor = null;
      let curve;
      const curveBias = (idx % 2 === 0 ? 1 : -1) * (1 + Math.floor(idx / 2) * 0.65);

      if (isWifi || !srcPort || !tgtPort) {
        const sp = srcEntry.group.position;
        const tp = tgtEntry.group.position;
        const startPt = new THREE.Vector3(sp.x, isWifi ? srcEntry.height * 0.72 : 0.25, sp.z);
        const endPt = new THREE.Vector3(tp.x, isWifi ? tgtEntry.height * 0.72 : 0.25, tp.z);
        const midPt = startPt.clone().lerp(endPt, 0.5);
        midPt.y += isWifi ? 0.85 : 0.40;
        curve = new THREE.QuadraticBezierCurve3(startPt, midPt, endPt);
      } else {
        srcActor = createRealisticPlugActor(kind, colorHex, {
          stageLinkId: link.id,
          stageLinkSide: 'src',
          stagePortKey: `${link.srcId}::${srcPid}`,
          stageNodeId: link.srcId,
          stagePortId: srcPid,
        });
        tgtActor = createRealisticPlugActor(kind, colorHex, {
          stageLinkId: link.id,
          stageLinkSide: 'tgt',
          stagePortKey: `${link.tgtId}::${tgtPid}`,
          stageNodeId: link.tgtId,
          stagePortId: tgtPid,
        });

        srcActor.group.position.copy(srcPort.worldPos);
        orientPlugGroup(srcActor.group, srcPort.worldNormal, srcPort.roll);
        tgtActor.group.position.copy(tgtPort.worldPos);
        orientPlugGroup(tgtActor.group, tgtPort.worldNormal, tgtPort.roll);

        linksGroup.add(srcActor.group);
        linksGroup.add(tgtActor.group);

        const srcBoot = srcPort.worldPos.clone().addScaledVector(srcPort.worldNormal, srcActor.plugExitZ);
        const tgtBoot = tgtPort.worldPos.clone().addScaledVector(tgtPort.worldNormal, tgtActor.plugExitZ);
        curve = buildGroundedPatchCurve(srcBoot, srcPort.worldNormal, tgtBoot, tgtPort.worldNormal, getObstacles([link.srcId, link.tgtId]), {
          isFiber,
          curveBias,
          srcChannelWorld: srcPort.channelWorld,
          tgtChannelWorld: tgtPort.channelWorld,
        });
      }

      const radius = isWifi ? 0.014 : (isFiber ? 0.013 : 0.021);
      const segments = isWifi ? 24 : 38;
      const tubeGeo = new THREE.TubeGeometry(curve, segments, radius, 10, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: isUp ? (isWifi ? 0.78 : 0.24) : 0.12,
        roughness: isWifi ? 0.3 : 0.34,
        metalness: 0.08,
        transparent: isWifi,
        opacity: isWifi ? 0.80 : 1.0,
      });
      const cableMesh = new THREE.Mesh(tubeGeo, tubeMat);
      cableMesh.castShadow = !isWifi;
      cableMesh.userData = { stageLinkId: link.id };
      linksGroup.add(cableMesh);

      let beadMesh = null;
      if (isUp) {
        beadMesh = new THREE.Mesh(
          new THREE.SphereGeometry(isWifi ? 0.040 : (isFiber ? 0.028 : 0.032), 10, 10),
          new THREE.MeshBasicMaterial({ color: 0xffffff })
        );
        linksGroup.add(beadMesh);
      }

      const spdText = link.speed >= 1000 ? `${link.speed / 1000}G` : `${link.speed || 100}M`;
      const iconText = isWifi ? '📶' : (isFiber ? '🔦' : '🔌');
      const linkLabelEl = document.createElement('button');
      linkLabelEl.type = 'button';
      linkLabelEl.className = 'm3d-link-label' + (isUp ? '' : ' down');
      linkLabelEl.dataset.linkId = link.id;
      linkLabelEl.textContent = `${iconText} ${spdText}`;
      linkLabelEl.onclick = (ev) => {
        ev.stopPropagation();
        if (!st.handCarry) selectLink(link.id);
      };
      labelsEl.appendChild(linkLabelEl);

      st.linkEntries.push({
        link,
        isWifi,
        isFiber,
        kind,
        colorHex,
        radius,
        segments,
        curveBias,
        srcPort,
        tgtPort,
        srcActor,
        tgtActor,
        cableMesh,
        tubeMat,
        curve,
        beadMesh,
        labelEl: linkLabelEl,
        up: isUp,
      });
    });

    if (st.selectedLinkId && st.linkEntries.some((x) => x.link.id === st.selectedLinkId)) {
      selectLink(st.selectedLinkId);
    } else if (st.selectedNodeId && st.nodeEntries.has(st.selectedNodeId)) {
      selectNode(st.selectedNodeId);
    } else {
      st.selectedLinkId = null;
      st.selectedNodeId = null;
      sheetEl.style.display = 'none';
      cableSheetEl.style.display = 'none';
    }
    updateHandBannerUi();
    st.labelVersion += 1;
    if (renderer.shadowMap.enabled) {
      renderer.shadowMap.needsUpdate = true;
    }
    } finally {
      isRebuildingScene = false;
    }
  };

  const findBestFreeTargetPort = (nodeId, kind) => {
    const entry = st.nodeEntries.get(nodeId);
    if (!entry) return null;
    const allPorts = Array.from(entry.portsMap.values());
    const sameKind = allPorts.filter((p) => p.kind === kind);
    const candidates = sameKind.length > 0 ? sameKind : (isFreeExploreMode() ? allPorts : []);
    const freePreferred = candidates.find((p) => !findLinkOnPort(nodeId, p.portId) && (p.portId.includes('LAN1') || p.portId.includes('WAN')));
    return freePreferred || candidates.find((p) => !findLinkOnPort(nodeId, p.portId)) || candidates[0] || null;
  };

  const onPortClicked = (nodeId, portId) => {
    const pRec = st.portRegistry.get(`${nodeId}::${portId}`);
    if (!pRec) return;

    // Case A: User is currently holding a loose connector end -> plug straight into this target port!
    if (st.handCarry) {
      if (nodeId === st.handCarry.anchorNodeId && portId === st.handCarry.anchorPortId) {
        cancelHandCarry();
        return;
      }
      if (nodeId === st.handCarry.anchorNodeId) {
        if (typeof window.showToast === 'function') window.showToast('⚠️ Hãy chọn cổng trên thiết bị còn lại để nối dây!');
        return;
      }
      if (!isFreeExploreMode() && pRec.kind !== st.handCarry.kind) {
        if (typeof window.showToast === 'function') window.showToast('⚠️ Cổng Quang (PON) và Cổng Mạng (RJ45) không cắm chung dây được!');
        return;
      }
      completeHandCarryToPort(nodeId, portId);
      return;
    }

    // Case B: Occupied port clicked -> select cable & offer instant Unplug & Carry!
    const existing = findLinkOnPort(nodeId, portId);
    if (existing) {
      selectLink(existing.id);
      return;
    }

    // Case C: Empty port clicked -> immediately pick up new cable plugged into this port!
    beginHandCarryFromPort(nodeId, portId);
    if (typeof window.showToast === 'function') {
      const nName = st.nodeEntries.get(nodeId)?.node?.name || nodeId;
      window.showToast(`🔌 Đã cầm đầu dây từ ${nName} [${pRec.short}] ➔ Chạm cổng trên thiết bị đích để cắm!`);
    }
  };

  // Hover plane raycasting for Desktop smooth "Cầm đầu dây" motion & magnetic snap
  const hoverPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.68);
  const hoverRaycaster = new THREE.Raycaster();
  const hoverPointer = new THREE.Vector2();
  const hoverHitPt = new THREE.Vector3();
  let isStagePointerDown = false;
  let lastStageHoverMs = 0;

  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!st.active) return;
    if (isStagePointerDown && !st.handCarry) return;
    if (!st.handCarry) {
      const now = performance.now();
      if (now - lastStageHoverMs < 40) return;
      lastStageHoverMs = now;
    }
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    hoverPointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    hoverPointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    hoverRaycaster.setFromCamera(hoverPointer, camera);

    // Highlight hovered 3D port ring
    const portHits = hoverRaycaster.intersectObjects(portsOverlayGroup.children, false);
    const nextHoverKey = (portHits[0] && portHits[0].object.userData && portHits[0].object.userData.stagePortKey) || null;
    if (nextHoverKey !== st.hoveredPortKey) {
      st.hoveredPortKey = nextHoverKey;
      st.labelVersion += 1;
    }

    const freeExplore = isFreeExploreMode();
    if (st.handCarry) {
      let snappedKey = null;
      if (st.hoveredPortKey) {
        const hp = st.portRegistry.get(st.hoveredPortKey);
        if (hp && hp.nodeId !== st.handCarry.anchorNodeId && (freeExplore || hp.kind === st.handCarry.kind)) {
          snappedKey = st.hoveredPortKey;
        }
      }
      if (hoverRaycaster.ray.intersectPlane(hoverPlane, hoverHitPt)) {
        st.handCarry.cursorWorld.copy(hoverHitPt);
        // Also check proximity snap within 0.68 units of any valid compatible target port!
        if (!snappedKey) {
          let bestDist = 0.68;
          st.portRegistry.forEach((pInfo, key) => {
            if (pInfo.nodeId === st.handCarry.anchorNodeId) return;
            if (!freeExplore && pInfo.kind !== st.handCarry.kind) return;
            const d = pInfo.worldPos.distanceTo(hoverHitPt);
            if (d < bestDist) {
              bestDist = d;
              snappedKey = key;
            }
          });
        }
      }
      if (snappedKey !== st.handCarry.snapPortKey) {
        st.handCarry.snapPortKey = snappedKey;
        st.labelVersion += 1;
        updateHandBannerUi();
      }
      if (hoverTipEl) hoverTipEl.style.display = 'none';
      return;
    }

    if (hoverTipEl && e.pointerType !== 'touch' && !isStagePointerDown) {
      let tipHtml = '';
      if (st.hoveredPortKey) {
        const hp = st.portRegistry.get(st.hoveredPortKey);
        if (hp) {
          const hNode = st.nodeEntries.get(hp.nodeId)?.node;
          const hLink = findLinkOnPort(hp.nodeId, hp.portId);
          tipHtml = `<strong>🔌 ${(hNode && hNode.name) || hp.nodeId} • ${hp.name || hp.short}</strong><span>${hLink ? 'Đang cắm dây (Click để chọn / rút)' : 'Cổng trống (Click để cầm đầu dây)'}</span>`;
        }
      } else {
        const linkHits = hoverRaycaster.intersectObjects(linksGroup.children, true);
        const linkHitObj = linkHits[0] && linkHits[0].object;
        const linkId = linkHitObj && linkHitObj.userData && linkHitObj.userData.stageLinkId;
        const le = linkId ? st.linkEntries.find((x) => x.link.id === linkId) : null;
        if (le) {
          const sN = st.nodeEntries.get(le.link.srcId)?.node;
          const tN = st.nodeEntries.get(le.link.tgtId)?.node;
          const spdTxt = le.link.speed >= 1000 ? `${le.link.speed / 1000} Gbps` : `${le.link.speed || 100} Mbps`;
          tipHtml = `<strong>🔗 ${(sN && sN.name) || le.link.srcId} [${le.link.srcPort}] ⇄ ${(tN && tN.name) || le.link.tgtId} [${le.link.tgtPort}]</strong><span>${le.link.cableType || 'ETH'} • ${spdTxt} (Click để rút/tháo)</span>`;
        } else {
          const nodeHits = hoverRaycaster.intersectObjects(nodesGroup.children, true);
          let hitId = null;
          for (const h of nodeHits) {
            if (h.object && h.object.userData && h.object.userData.stageNodeId) {
              hitId = h.object.userData.stageNodeId;
              break;
            }
          }
          if (hitId) {
            const ent = st.nodeEntries.get(hitId);
            if (ent && ent.node) {
              const dev = getDeviceCatalog(ent.catalogKey);
              tipHtml = `<strong>📡 ${ent.node.name}</strong><span>${(dev && dev.roleLabel) || ent.node.roleLabel || 'Thiết bị mạng'} • Click chọn / Double-click mở cấu hình</span>`;
            }
          }
        }
      }
      if (tipHtml) {
        hoverTipEl.innerHTML = tipHtml;
        hoverTipEl.style.display = 'block';
        const tx = Math.min(Math.max(12, e.clientX - rect.left + 14), Math.max(12, rect.width - 256));
        const ty = Math.min(Math.max(46, e.clientY - rect.top - 42), Math.max(46, rect.height - 68));
        hoverTipEl.style.left = `${tx.toFixed(0)}px`;
        hoverTipEl.style.top = `${ty.toFixed(0)}px`;
      } else {
        hoverTipEl.style.display = 'none';
      }
    }
  });

  renderer.domElement.addEventListener('pointerleave', () => {
    st.hoveredPortKey = null;
    if (hoverTipEl) hoverTipEl.style.display = 'none';
  });

  renderer.domElement.addEventListener('dblclick', (e) => {
    if (!st.active || st.handCarry) return;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const nodeHits = raycaster.intersectObjects(nodesGroup.children, true);
    for (const h of nodeHits) {
      const hid = h.object && h.object.userData && h.object.userData.stageNodeId;
      if (hid) {
        if (typeof window.openDeviceWindow === 'function') {
          window.openDeviceWindow(hid);
        }
        return;
      }
    }
  });

  // Pointer click / tap raycaster: Cable / Plug / Port / Device
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downPt = null;

  renderer.domElement.addEventListener('pointerdown', (e) => {
    downPt = { x: e.clientX, y: e.clientY };
    isStagePointerDown = true;
    st.targetCamPos = null;
    st.targetLookAt = null;
    if (hoverTipEl) hoverTipEl.style.display = 'none';
  });

  renderer.domElement.addEventListener('pointercancel', () => {
    isStagePointerDown = false;
    downPt = null;
  });

  renderer.domElement.addEventListener('pointerup', (e) => {
    isStagePointerDown = false;
    if (!downPt) return;
    const moved = Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y);
    downPt = null;
    if (moved > 8) return;

    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);

    // 1. Direct hit on 3D Port Socket Hitboxes
    const portHits = raycaster.intersectObjects(portsOverlayGroup.children, false);
    if (portHits.length > 0) {
      const ud = portHits[0].object.userData || {};
      if (ud.stageNodeId && ud.stagePortId) {
        onPortClicked(ud.stageNodeId, ud.stagePortId);
        return;
      }
    }

    // 2. Direct hit on 3D Cable / Connector Plugs
    const linkHits = raycaster.intersectObjects(linksGroup.children, true);
    if (linkHits.length > 0) {
      const ud = linkHits[0].object.userData || {};
      if (st.handCarry && ud.stageNodeId && ud.stagePortId) {
        onPortClicked(ud.stageNodeId, ud.stagePortId);
        return;
      }
      if (ud.stageLinkId && !st.handCarry) {
        selectLink(ud.stageLinkId);
        return;
      }
    }

    // 3. Direct hit on Router Chassis
    const nodeHits = raycaster.intersectObjects(nodesGroup.children, true);
    let hitId = null;
    for (const h of nodeHits) {
      if (h.object && h.object.userData && h.object.userData.stageNodeId) {
        hitId = h.object.userData.stageNodeId;
        break;
      }
    }

    if (st.handCarry) {
      if (hitId && hitId !== st.handCarry.anchorNodeId) {
        const bestFree = findBestFreeTargetPort(hitId, st.handCarry.kind);
        if (bestFree) {
          completeHandCarryToPort(hitId, bestFree.portId);
          return;
        }
      }
      if (!hitId) {
        cancelHandCarry();
        return;
      }
    }

    if (hitId && window.studioState && window.studioState.currentTool === 'wire' && typeof window.handleWireToolNodeClick === 'function') {
      window.handleWireToolNodeClick(hitId, e);
      return;
    }
    selectNode(hitId);
  });

  // Escape key cancels hand carry cleanly
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && st.active && st.handCarry) {
      cancelHandCarry();
    }
  });

  // Wire HUD, Cable Sheet, Selected Sheet & Camera Dock clicks
  board.addEventListener('click', (e) => {
    const camBtn = e.target.closest('[data-m3d-cam]');
    if (camBtn) {
      fitCameraToPreset(camBtn.dataset.m3dCam, false);
      emitTopologyUiChanged();
      return;
    }

    const actBtn = e.target.closest('[data-m3d-action]');
    if (!actBtn) return;
    const action = actBtn.dataset.m3dAction;

    if (action === 'back2d' && typeof window.setWorkspaceMode === 'function') {
      cancelHandCarry(true);
      window.setWorkspaceMode('logical');
      return;
    }
    if (action === 'togglePortLabels') {
      st.showAllPortLabels = !st.showAllPortLabels;
      actBtn.classList.toggle('active', st.showAllPortLabels);
      emitTopologyUiChanged();
      return;
    }
    if (action === 'cancelHand') {
      cancelHandCarry();
      return;
    }
    if (action === 'deselect') {
      selectNode(null);
      return;
    }
    if (action === 'deselectCable') {
      selectLink(null);
      return;
    }

    // Cable Sheet actions
    if (st.selectedLinkId) {
      if (action === 'pullTgt') {
        startUnplugAndHold(st.selectedLinkId, 'tgt');
        return;
      }
      if (action === 'pullSrc') {
        startUnplugAndHold(st.selectedLinkId, 'src');
        return;
      }
      if (action === 'inspectCable' && typeof window.openCableInspector === 'function') {
        window.openCableInspector(st.selectedLinkId);
        return;
      }
      if (action === 'deleteCable') {
        startUnplugAndDelete(st.selectedLinkId);
        return;
      }
    }

    const sid = st.selectedNodeId;
    if (!sid) return;

    if (action === 'openConfig' && typeof window.openDeviceWindow === 'function') {
      window.openDeviceWindow(sid);
    } else if (action === 'focusRearDevice') {
      st.showAllPortLabels = true;
      const lblBtn = board.querySelector('#m3d-ports-toggle-btn');
      if (lblBtn) lblBtn.classList.add('active');
      fitCameraToPreset('ports', false, sid);
    } else if (action === 'wireFrom') {
      const entry = st.nodeEntries.get(sid);
      const prefKind = (window.studioState && window.studioState.currentCableType === 'FIBER_SC')
        ? 'fiber'
        : ((window.studioState && window.studioState.currentCableType === 'WIFI_MESH') ? 'wifi' : 'eth');
      const bestPort = entry && (findBestFreeTargetPort(sid, prefKind) || Array.from(entry.portsMap.values())[0]);
      if (bestPort) {
        beginHandCarryFromPort(sid, bestPort.portId);
      } else if (typeof window.startWiringFromNode === 'function') {
        window.startWiringFromNode(sid, e);
      }
    } else if (action === 'deleteNode') {
      if (typeof window.deleteNode === 'function') {
        selectNode(null);
        window.deleteNode(sid);
      }
    } else if (action === 'togglePower' && window.studioState) {
      const targetNode = (window.studioState.nodes || []).find((n) => n.id === sid);
      if (targetNode) {
        targetNode.power = targetNode.power === false ? true : !targetNode.power;
        if (typeof window.propagateFirmwareStateAcrossLinks === 'function') {
          window.propagateFirmwareStateAcrossLinks(true);
        }
        if (typeof window.renderCanvas === 'function') {
          window.renderCanvas();
        }
        rebuildScene();
        if (typeof window.showToast === 'function') {
          window.showToast(`⚡ ${targetNode.name}: Nguồn 12V ${targetNode.power ? 'BẬT' : 'TẮT'}`);
        }
      }
    }
  });

  const resize = () => {
    const w = hostEl.clientWidth;
    const h = hostEl.clientHeight;
    if (w > 20 && h > 20) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }
  };

  if (typeof ResizeObserver !== 'undefined') {
    st.resizeObserver = new ResizeObserver(() => {
      if (!st.active) return;
      resize();
    });
    st.resizeObserver.observe(board);
  }

  const projectVec = new THREE.Vector3();
  const updateProjectedLabels = () => {
    const w = hostEl.clientWidth;
    const h = hostEl.clientHeight;
    if (!w || !h) return;

    st.nodeEntries.forEach((entry) => {
      const gp = entry.group.position;
      projectVec.set(gp.x, entry.height + 0.14, gp.z);
      projectVec.project(camera);
      if (projectVec.z > 1) {
        entry.labelEl.style.display = 'none';
        return;
      }
      const x = Math.max(56, Math.min(w - 56, (projectVec.x * 0.5 + 0.5) * w));
      const y = Math.max(46, Math.min(h - 70, (-projectVec.y * 0.5 + 0.5) * h));
      entry.labelEl.style.display = 'inline-flex';
      entry.labelEl.style.left = `${x.toFixed(1)}px`;
      entry.labelEl.style.top = `${y.toFixed(1)}px`;
    });

    // Precompute occupied ports once per label update instead of O(P*L) per frame
    const occupiedPortKeys = new Set();
    const curLinks = (window.studioState && Array.isArray(window.studioState.links)) ? window.studioState.links : [];
    curLinks.forEach((l) => {
      const sEntry = st.nodeEntries.get(l.srcId);
      if (sEntry) {
        const sp = matchCatalogPortId(l.srcPort, new Set(sEntry.portsMap.keys()));
        if (sp) occupiedPortKeys.add(`${l.srcId}::${sp}`);
      }
      const tEntry = st.nodeEntries.get(l.tgtId);
      if (tEntry) {
        const tp = matchCatalogPortId(l.tgtPort, new Set(tEntry.portsMap.keys()));
        if (tp) occupiedPortKeys.add(`${l.tgtId}::${tp}`);
      }
    });

    // Show interactive port chips when inspecting ports / carrying wire / device selected
    const showPortsGlobal = st.showAllPortLabels || st.currentCamMode === 'ports' || Boolean(st.handCarry);
    const freeExplore = isFreeExploreMode();
    st.portRegistry.forEach((pInfo, pKey) => {
      const isSelectedDev = st.selectedNodeId === pInfo.nodeId;
      const isSameKind = Boolean(st.handCarry && pInfo.kind === st.handCarry.kind);
      const isCompatTarget = Boolean(st.handCarry && pInfo.nodeId !== st.handCarry.anchorNodeId && (freeExplore || isSameKind));
      const shouldShow = pInfo.isVirtualWifi
        ? (freeExplore && (isSelectedDev || isCompatTarget))
        : (showPortsGlobal || isSelectedDev);
      const isOccupied = occupiedPortKeys.has(pKey);

      // Update 3D port ring color & opacity cleanly
      if (st.handCarry) {
        if (st.handCarry.snapPortKey === pKey) {
          pInfo.socketRingMat.color.setHex(0x22c55e);
          pInfo.socketRingMat.opacity = 1.0;
          pInfo.socketRing.scale.setScalar(1.38);
        } else if (isCompatTarget) {
          pInfo.socketRingMat.color.setHex(isSameKind ? 0x38bdf8 : 0xa855f7);
          pInfo.socketRingMat.opacity = 0.92;
          pInfo.socketRing.scale.setScalar(1.16);
        } else {
          pInfo.socketRingMat.color.setHex(0x475569);
          pInfo.socketRingMat.opacity = 0.25;
          pInfo.socketRing.scale.setScalar(1.0);
        }
      } else if (st.hoveredPortKey === pKey) {
        pInfo.socketRingMat.color.setHex(0x38bdf8);
        pInfo.socketRingMat.opacity = 0.95;
        pInfo.socketRing.scale.setScalar(1.22);
      } else {
        pInfo.socketRingMat.color.setHex(isOccupied ? 0x22c55e : (pInfo.kind === 'fiber' ? 0x16a34a : 0x64748b));
        pInfo.socketRingMat.opacity = isOccupied ? 0.72 : 0.42;
        pInfo.socketRing.scale.setScalar(1.0);
      }

      if (!shouldShow) {
        pInfo.chipEl.style.display = 'none';
        return;
      }

      projectVec.copy(pInfo.worldPos).addScaledVector(pInfo.worldNormal, 0.14);
      projectVec.project(camera);
      if (projectVec.z > 1) {
        pInfo.chipEl.style.display = 'none';
        return;
      }
      if (st.handCarry && pInfo.nodeId === st.handCarry.anchorNodeId && pInfo.portId !== st.handCarry.anchorPortId) {
        pInfo.chipEl.style.display = 'none';
        return;
      }

      const x = Math.max(26, Math.min(w - 26, (projectVec.x * 0.5 + 0.5) * w + (pInfo.chipOffsetX || 0)));
      const y = Math.max(42, Math.min(h - 74, (-projectVec.y * 0.5 + 0.5) * h + (pInfo.chipOffsetY || 0)));
      pInfo.chipEl.style.display = 'inline-flex';
      pInfo.chipEl.style.left = `${x.toFixed(1)}px`;
      pInfo.chipEl.style.top = `${y.toFixed(1)}px`;
      pInfo.chipEl.classList.toggle('occupied', isOccupied);
      pInfo.chipEl.classList.toggle('target-compat', isCompatTarget);
      pInfo.chipEl.classList.toggle('snapped', Boolean(st.handCarry && st.handCarry.snapPortKey === pKey));
    });

    st.linkEntries.forEach((le) => {
      le.curve.getPoint(0.5, projectVec);
      projectVec.project(camera);
      if (projectVec.z > 1) {
        le.labelEl.style.display = 'none';
        return;
      }
      const x = Math.max(36, Math.min(w - 36, (projectVec.x * 0.5 + 0.5) * w));
      const y = Math.max(42, Math.min(h - 66, (-projectVec.y * 0.5 + 0.5) * h));
      le.labelEl.style.display = 'inline-flex';
      le.labelEl.style.left = `${x.toFixed(1)}px`;
      le.labelEl.style.top = `${y.toFixed(1)}px`;
    });
  };

  /** Drive smooth 60fps plug-in, unplug-extract, handheld cable curve & delete fade animations */
  const updateDynamicAnimations = (nowMs, dt) => {
    // 1. Plug-In Animations (newly plugged cables slide smoothly from outer pullback into socket + latch click!)
    st.linkEntries.forEach((le) => {
      if (le.isWifi || !le.srcPort || !le.tgtPort || !le.srcActor || !le.tgtActor) return;

      let srcPull = 0;
      let tgtPull = 0;
      let needsCableRebuild = false;

      const srcAnim = st.plugInAnims.get(`${le.link.id}:src`);
      if (srcAnim) {
        const u = (nowMs - srcAnim.startMs) / srcAnim.durationMs;
        if (u >= 1) {
          st.plugInAnims.delete(`${le.link.id}:src`);
        } else {
          const e = easeOutCubic(u);
          // Slight -0.015 detent bounce near u=0.86 as RJ45 latch clicks home
          srcPull = (1 - e) * 0.38 - (u > 0.78 ? Math.sin(((u - 0.78) / 0.22) * Math.PI) * 0.018 : 0);
          if (le.srcActor.latchGroup) le.srcActor.latchGroup.rotation.x = -(1 - e) * 0.24;
          needsCableRebuild = true;
        }
      }

      const tgtAnim = st.plugInAnims.get(`${le.link.id}:tgt`);
      if (tgtAnim) {
        const u = (nowMs - tgtAnim.startMs) / tgtAnim.durationMs;
        if (u >= 1) {
          st.plugInAnims.delete(`${le.link.id}:tgt`);
          if (le.tgtActor.latchGroup) le.tgtActor.latchGroup.rotation.x = 0;
        } else {
          const e = easeOutCubic(u);
          tgtPull = (1 - e) * 0.40 - (u > 0.78 ? Math.sin(((u - 0.78) / 0.22) * Math.PI) * 0.018 : 0);
          if (le.tgtActor.latchGroup) le.tgtActor.latchGroup.rotation.x = -(1 - e) * 0.26;
          needsCableRebuild = true;
        }
      }

      if (needsCableRebuild || le._hadActiveAnim) {
        le.srcActor.group.position.copy(le.srcPort.worldPos).addScaledVector(le.srcPort.worldNormal, srcPull);
        le.tgtActor.group.position.copy(le.tgtPort.worldPos).addScaledVector(le.tgtPort.worldNormal, tgtPull);
        const srcBoot = le.srcPort.worldPos.clone().addScaledVector(le.srcPort.worldNormal, le.srcActor.plugExitZ + srcPull);
        const tgtBoot = le.tgtPort.worldPos.clone().addScaledVector(le.tgtPort.worldNormal, le.tgtActor.plugExitZ + tgtPull);
        le.curve = buildGroundedPatchCurve(srcBoot, le.srcPort.worldNormal, tgtBoot, le.tgtPort.worldNormal, getObstacles([le.link.srcId, le.link.tgtId]), {
          isFiber: le.isFiber,
          curveBias: le.curveBias,
          srcChannelWorld: le.srcPort.channelWorld,
          tgtChannelWorld: le.tgtPort.channelWorld,
        });
        const newGeo = new THREE.TubeGeometry(le.curve, le.segments, le.radius, 10, false);
        le.cableMesh.geometry.dispose();
        le.cableMesh.geometry = newGeo;
        le._hadActiveAnim = needsCableRebuild;
      }
    });

    // 2. Active Hand-Carry Loose Connector ("Đang cầm đầu dây") + Smooth Extract Phase
    if (st.handCarry) {
      const hc = st.handCarry;
      let anchorPull = 0;
      if (hc.anchorInsertStartMs) {
        const ua = (nowMs - hc.anchorInsertStartMs) / 280;
        if (ua >= 1) {
          hc.anchorInsertStartMs = 0;
        } else {
          anchorPull = (1 - easeOutCubic(ua)) * 0.26;
        }
      }
      hc.anchorPlug.group.position.copy(hc.anchorPort.worldPos).addScaledVector(hc.anchorPort.worldNormal, anchorPull);
      orientPlugGroup(hc.anchorPlug.group, hc.anchorPort.worldNormal, hc.anchorPort.roll);

      // Desired target pose of carried plug
      let desiredPos;
      let desiredDir;
      let latchVal = 0;
      const snappedPort = hc.snapPortKey ? st.portRegistry.get(hc.snapPortKey) : null;

      if (hc.extractStartMs) {
        const ue = (nowMs - hc.extractStartMs) / hc.extractDurMs;
        if (ue >= 1) {
          hc.extractStartMs = 0;
          if (hc.handPlug.latchGroup) hc.handPlug.latchGroup.rotation.x = 0;
        } else {
          // Stage A (0..0.28): depress RJ45 release latch; Stage B (0.18..1.0): pull axially out -> lift to hand height!
          latchVal = ue < 0.35 ? Math.min(1, ue / 0.22) : Math.max(0, 1 - (ue - 0.35) / 0.35);
          const pullPhase = easeOutCubic(Math.max(0, (ue - 0.14) / 0.86));
          const pulledOutPos = hc.extractFromPos.clone().addScaledVector(hc.extractNormal, 0.42);
          pulledOutPos.y = Math.max(pulledOutPos.y + 0.12, 0.42);
          if (ue < 0.55) {
            const p1 = easeOutCubic(ue / 0.55);
            desiredPos = new THREE.Vector3().lerpVectors(hc.extractFromPos, pulledOutPos, p1);
          } else {
            const p2 = easeInOutQuad((ue - 0.55) / 0.45);
            desiredPos = new THREE.Vector3().lerpVectors(pulledOutPos, hc.cursorWorld, p2);
          }
          desiredDir = hc.extractNormal.clone().lerp(new THREE.Vector3(0, 0.38, 0.92).normalize(), pullPhase * 0.55).normalize();
        }
      }

      if (!desiredPos) {
        if (snappedPort) {
          // Magnetically align plug nose-first just outside compatible port cavity!
          desiredPos = snappedPort.worldPos.clone().addScaledVector(snappedPort.worldNormal, 0.24);
          desiredDir = snappedPort.worldNormal.clone();
          hc.snapHalo.visible = true;
          hc.snapHalo.position.copy(snappedPort.worldPos).addScaledVector(snappedPort.worldNormal, 0.015);
          hc.snapHalo.quaternion.setFromUnitVectors(V_FWD, snappedPort.worldNormal);
        } else {
          desiredPos = hc.cursorWorld.clone();
          desiredDir = new THREE.Vector3().subVectors(hc.anchorPort.worldPos, desiredPos);
          desiredDir.y = 0;
          if (desiredDir.lengthSq() < 0.01) desiredDir.set(0, 0, 1);
          desiredDir.normalize().negate();
          desiredDir.y = 0.42;
          desiredDir.normalize();
          hc.snapHalo.visible = false;
        }
      } else {
        hc.snapHalo.visible = false;
      }

      const prevX = hc.currentWorld.x;
      const prevY = hc.currentWorld.y;
      const prevZ = hc.currentWorld.z;
      hc.currentWorld.lerp(desiredPos, Math.min(1, dt * 16));
      hc.handPlug.group.position.copy(hc.currentWorld);
      orientPlugGroup(hc.handPlug.group, desiredDir, snappedPort ? snappedPort.roll : 0);
      if (hc.handPlug.latchGroup) hc.handPlug.latchGroup.rotation.x = -0.26 * latchVal;

      const movedDistSq =
        (hc.currentWorld.x - prevX) ** 2 +
        (hc.currentWorld.y - prevY) ** 2 +
        (hc.currentWorld.z - prevZ) ** 2;
      if (!hc._geoInit || movedDistSq > 1e-6 || anchorPull > 1e-4) {
        hc._geoInit = true;
        const srcBoot = hc.anchorPort.worldPos.clone().addScaledVector(hc.anchorPort.worldNormal, hc.anchorPlug.plugExitZ + anchorPull);
        const handBoot = hc.handPlug.group.position.clone().addScaledVector(desiredDir, hc.handPlug.plugExitZ);
        const liveCurve = buildGroundedPatchCurve(srcBoot, hc.anchorPort.worldNormal, handBoot, desiredDir, getObstacles([hc.anchorNodeId]), {
          isFiber: hc.kind === 'fiber',
          tgtFloating: true,
          srcChannelWorld: hc.anchorPort.channelWorld,
        });
        const liveGeo = new THREE.TubeGeometry(liveCurve, 28, hc.kind === 'fiber' ? 0.013 : 0.021, 8, false);
        hc.cableMesh.geometry.dispose();
        hc.cableMesh.geometry = liveGeo;
      }
    }

    // 3. Transient Delete Ghosts (both plugs slide out & cord settles/fades away gracefully)
    for (let i = st.transientGhosts.length - 1; i >= 0; i--) {
      const g = st.transientGhosts[i];
      const u = (nowMs - g.startMs) / g.durationMs;
      if (u >= 1) {
        animGroup.remove(g.srcActor.group);
        animGroup.remove(g.tgtActor.group);
        animGroup.remove(g.cableMesh);
        disposeObjectSubtree(g.srcActor.group);
        disposeObjectSubtree(g.tgtActor.group);
        disposeObjectSubtree(g.cableMesh);
        st.transientGhosts.splice(i, 1);
        continue;
      }
      const s = g.snapshot;
      const e = easeOutCubic(u);
      const pullDist = e * 0.38;
      const dropY = Math.max(0, (e - 0.3) * 0.28);
      const sp = s.srcPos.clone().addScaledVector(s.srcNorm, pullDist);
      sp.y = Math.max(0.03, sp.y - dropY);
      const tp = s.tgtPos.clone().addScaledVector(s.tgtNorm, pullDist);
      tp.y = Math.max(0.03, tp.y - dropY);

      g.srcActor.group.position.copy(sp);
      orientPlugGroup(g.srcActor.group, s.srcNorm, s.srcRoll);
      g.tgtActor.group.position.copy(tp);
      orientPlugGroup(g.tgtActor.group, s.tgtNorm, s.tgtRoll);

      const srcBoot = sp.clone().addScaledVector(s.srcNorm, g.srcActor.plugExitZ);
      const tgtBoot = tp.clone().addScaledVector(s.tgtNorm, g.tgtActor.plugExitZ);
      const c = buildGroundedPatchCurve(srcBoot, s.srcNorm, tgtBoot, s.tgtNorm, getObstacles(s.excludeIds), {
        isFiber: s.kind === 'fiber',
      });
      const ng = new THREE.TubeGeometry(c, 26, s.kind === 'fiber' ? 0.013 : 0.021, 8, false);
      g.cableMesh.geometry.dispose();
      g.cableMesh.geometry = ng;
      g.tubeMat.opacity = Math.max(0, 1 - Math.pow(u, 1.5));
    }
  };

  let lastLabelSig = '';
  st.labelVersion = 0;
  st.lastSceneSig = '';

  const computeSceneSignature = () => {
    const nodes = (window.studioState && Array.isArray(window.studioState.nodes)) ? window.studioState.nodes : [];
    const links = (window.studioState && Array.isArray(window.studioState.links)) ? window.studioState.links : [];
    const dark = isDarkTheme() ? '1' : '0';
    const isPortrait = (hostEl.clientWidth || window.innerWidth) < 560 ? 'P' : 'L';
    const nSig = nodes.map((n) => `${n.id}:${n.catalogKey}:${Math.round(n.x || 0)},${Math.round(n.y || 0)}:${n.power === false ? 0 : 1}:${n.name || ''}:${n.ip || ''}`).join('|');
    const lSig = links.map((l) => `${l.id}:${l.srcId}.${l.srcPort}>${l.tgtId}.${l.tgtPort}:${l.cableType}:${l.speed}`).join('|');
    const loadedSig = nodes.map((n) => (window.FtcMesh3D && typeof window.FtcMesh3D.isDeviceLoaded === 'function' && window.FtcMesh3D.isDeviceLoaded(n.catalogKey) ? '1' : '0')).join('');
    return `${dark}|${isPortrait}|${loadedSig}|${nSig}||${lSig}`;
  };

  const renderLoop = () => {
    st.rafId = 0;
    if (!st.active || st.paused || board.offsetParent === null || document.hidden) return;

    const dt = Math.min(0.05, st.clock.getDelta());
    const t = st.clock.elapsedTime;
    const nowMs = performance.now();

    if (st.targetCamPos && st.targetLookAt) {
      camera.position.lerp(st.targetCamPos, Math.min(1, dt * 7.5));
      controls.target.lerp(st.targetLookAt, Math.min(1, dt * 7.5));
      if (camera.position.distanceTo(st.targetCamPos) < 0.02) {
        camera.position.copy(st.targetCamPos);
        controls.target.copy(st.targetLookAt);
        st.targetCamPos = null;
        st.targetLookAt = null;
      }
    }

    const hasDynAnim = Boolean(
      st.handCarry ||
      (st.plugInAnims && st.plugInAnims.size > 0) ||
      (st.transientGhosts && st.transientGhosts.length > 0)
    );
    if (hasDynAnim) {
      updateDynamicAnimations(nowMs, dt);
      if (renderer.shadowMap.enabled) {
        renderer.shadowMap.needsUpdate = true;
      }
    }

    const links = (window.studioState && Array.isArray(window.studioState.links)) ? window.studioState.links : [];
    st.linkEntries.forEach((le, idx) => {
      if (le.beadMesh && le.up) {
        const u = (t * 0.45 + idx * 0.27) % 1;
        le.curve.getPoint(u, le.beadMesh.position);
      }
    });

    if (window.FtcMesh3D && typeof window.FtcMesh3D.syncAssembly === 'function') {
      st.nodeEntries.forEach((entry) => {
        if (entry.isFull3d && entry.node && entry.node.wpsActive) {
          window.FtcMesh3D.syncAssembly(entry.catalogKey, entry.assembly, entry.node, links, t, { stageMode: true });
        }
      });
    }

    controls.update();
    renderer.render(scene, camera);

    const w = hostEl.clientWidth;
    const h = hostEl.clientHeight;
    const labelSig = `${w}x${h}|${st.labelVersion}|${st.selectedNodeId || ''}|${st.selectedLinkId || ''}|${st.hoveredPortKey || ''}|${st.handCarry ? (st.handCarry.snapPortKey || 'hc') : ''}|${st.currentCamMode}|${camera.position.x.toFixed(3)},${camera.position.y.toFixed(3)},${camera.position.z.toFixed(3)}|${controls.target.x.toFixed(3)},${controls.target.y.toFixed(3)},${controls.target.z.toFixed(3)}|${st.showAllPortLabels ? 1 : 0}`;
    if (labelSig !== lastLabelSig) {
      lastLabelSig = labelSig;
      updateProjectedLabels();
    }

    st.rafId = requestAnimationFrame(renderLoop);
  };

  const ensureStageLoop = () => {
    if (!st.active || st.paused || document.hidden) return;
    if (!st.rafId) {
      st.clock.getDelta();
      st.rafId = requestAnimationFrame(renderLoop);
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && st.active && !st.paused) ensureStageLoop();
  });

  const wrappedRebuild = (force = false) => {
    const sig = computeSceneSignature();
    if (!force && sig === st.lastSceneSig && st.nodeEntries.size === ((window.studioState && window.studioState.nodes) || []).length) {
      // Topology unchanged: sync hardware LEDs without expensive full scene teardown/recreation
      const links = (window.studioState && Array.isArray(window.studioState.links)) ? window.studioState.links : [];
      if (window.FtcMesh3D && typeof window.FtcMesh3D.syncAssembly === 'function') {
        st.nodeEntries.forEach((entry) => {
          if (entry.isFull3d && entry.node) {
            window.FtcMesh3D.syncAssembly(entry.catalogKey, entry.assembly, entry.node, links, 0, { stageMode: true });
          }
        });
      }
      ensureStageLoop();
      return;
    }
    st.lastSceneSig = sig;
    rebuildScene();
    st.labelVersion += 1;
    ensureStageLoop();
  };

  st.applyThemeColors = () => {
    applyThemeColors();
    st.lastSceneSig = '';
    if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
    ensureStageLoop();
  };
  st.rebuildScene = wrappedRebuild;
  st.fitCameraToPreset = (...args) => {
    fitCameraToPreset(...args);
    ensureStageLoop();
  };
  st.resize = () => {
    resize();
    st.labelVersion += 1;
    ensureStageLoop();
  };
  st.selectLink = (id) => {
    selectLink(id);
    st.labelVersion += 1;
    ensureStageLoop();
  };
  st.startUnplugAndHold = (...args) => {
    startUnplugAndHold(...args);
    st.labelVersion += 1;
    ensureStageLoop();
  };
  st.startUnplugAndDelete = (...args) => {
    startUnplugAndDelete(...args);
    st.labelVersion += 1;
    ensureStageLoop();
  };
  st.beginHandCarryFromPort = (...args) => {
    beginHandCarryFromPort(...args);
    st.labelVersion += 1;
    ensureStageLoop();
  };
  st.completeHandCarryToPort = (...args) => {
    completeHandCarryToPort(...args);
    st.labelVersion += 1;
    ensureStageLoop();
  };
  st.projectLabelsNow = () => {
    camera.updateMatrixWorld();
    updateProjectedLabels();
    st.lastProjectedVersion = st.labelVersion;
  };
  st.requestRender = ensureStageLoop;
  st.startLoop = () => {
    st.clock.start();
    ensureStageLoop();
  };
  return st;
}

function preloadActiveStage3DModels() {
  if (!window.FtcMesh3D || typeof window.FtcMesh3D.ensureDevicesLoaded !== 'function') {
    return Promise.resolve(false);
  }
  const nodes = (window.studioState && Array.isArray(window.studioState.nodes)) ? window.studioState.nodes : [];
  const keys = Array.from(new Set(nodes.map((n) => n && n.catalogKey).filter(Boolean)));
  const unloaded = keys.filter((k) =>
    window.FtcMesh3D.supportsDevice(k) &&
    !(typeof window.FtcMesh3D.isDeviceLoaded === 'function' && window.FtcMesh3D.isDeviceLoaded(k))
  );
  if (!unloaded.length) return Promise.resolve(false);
  return window.FtcMesh3D.ensureDevicesLoaded(unloaded).then(() => true).catch(() => false);
}

window.FtcMeshStage3D = {
  __real: true,
  setActive(enabled) {
    if (!enabled) {
      if (stage) {
        stage.active = false;
        if (stage.rafId) {
          cancelAnimationFrame(stage.rafId);
          stage.rafId = 0;
        }
        stage.board.style.display = 'none';
      }
      return;
    }

    if (!stage) {
      stage = createStageInstance();
    }
    if (!stage) return;

    stage.active = true;
    stage.board.style.display = 'block';
    stage.resize();
    stage.rebuildScene(false);
    stage.fitCameraToPreset(stage.currentCamMode || 'iso', true);
    if (typeof stage.projectLabelsNow === 'function') stage.projectLabelsNow();
    stage.startLoop();
    if (typeof window.notifyParentTopologyChanged === 'function') window.notifyParentTopologyChanged();

    preloadActiveStage3DModels().then((loadedNew) => {
      if (!loadedNew || !stage || !stage.active) return;
      stage.rebuildScene(true);
      stage.fitCameraToPreset(stage.currentCamMode || 'iso', true);
      if (typeof stage.projectLabelsNow === 'function') stage.projectLabelsNow();
      if (typeof window.notifyParentTopologyChanged === 'function') window.notifyParentTopologyChanged();
    });
  },
  refresh() {
    if (!stage || !stage.active) return;
    preloadActiveStage3DModels().then((loadedNew) => {
      if (!stage || !stage.active) return;
      stage.rebuildScene(Boolean(loadedNew));
      if (typeof stage.projectLabelsNow === 'function') stage.projectLabelsNow();
      if (loadedNew && typeof window.notifyParentTopologyChanged === 'function') window.notifyParentTopologyChanged();
    });
  },
  fit() {
    if (!stage || !stage.active) return;
    stage.resize();
    stage.fitCameraToPreset(stage.currentCamMode || 'iso', true);
  },
  focusPorts(nodeId = null) {
    if (!stage || !stage.active) return;
    stage.showAllPortLabels = true;
    stage.fitCameraToPreset('ports', false, nodeId);
  },
  unplugCable(linkId, pullSide = 'tgt') {
    if (!stage || !stage.active) return;
    stage.startUnplugAndHold(linkId, pullSide);
  },
  plugNewFromPort(nodeId, portId) {
    if (!stage || !stage.active) return;
    stage.beginHandCarryFromPort(nodeId, portId);
  },
  resize() {
    if (!stage || !stage.active) return;
    stage.resize();
  },
  pause(paused) {
    if (stage) {
      stage.paused = Boolean(paused);
      if (!stage.paused && stage.active && typeof stage.requestRender === 'function') {
        stage.requestRender(4);
      }
    }
  },
};

if (window.studioState && window.studioState.workspaceMode === '3d') {
  window.FtcMeshStage3D.setActive(true);
}
