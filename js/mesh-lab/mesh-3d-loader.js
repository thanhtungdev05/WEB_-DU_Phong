/**
 * Lazy ES-module loader for FPT NetLab 3D viewers & 3D Topology Stage.
 * Keeps initial 2D page load fast (zero Three.js or 3D model downloads until the user
 * actually opens a device's 3D Physical view or clicks "Bảng 3D").
 */
(function () {
  'use strict';

  const MESH_3D_LOADER_REV = '2026-12-30-smooth-3d-v2';

  const SUPPORTED_3D_KEYS = new Set([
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

  let device3dPromise = null;
  let stage3dPromise = null;
  let device3dLoaded = false;
  let stage3dLoaded = false;
  const pendingRenderSlots = new Map();

  const loaderVer = (() => {
    try {
      const s = document.currentScript && document.currentScript.src;
      if (s && s.includes('?v=')) return '?' + s.split('?')[1];
    } catch (_) {}
    return '';
  })();

  function loadDevice3DModule() {
    if (device3dLoaded && window.FtcMesh3D && window.FtcMesh3D.__real) {
      return Promise.resolve(window.FtcMesh3D);
    }
    if (!device3dPromise) {
      device3dPromise = import('/js/mesh-lab/device-3d-ax3000hv2.js' + loaderVer)
        .then(() => {
          device3dLoaded = true;
          return window.FtcMesh3D;
        })
        .catch((err) => {
          device3dPromise = null;
          throw err;
        });
    }
    return device3dPromise;
  }

  function loadStage3DModule() {
    if (stage3dLoaded && window.FtcMeshStage3D && window.FtcMeshStage3D.__real) {
      return Promise.resolve(window.FtcMeshStage3D);
    }
    if (!stage3dPromise) {
      stage3dPromise = Promise.all([
        loadDevice3DModule(),
        import('/js/mesh-lab/stage-3d.js' + loaderVer),
      ])
        .then(() => {
          stage3dLoaded = true;
          return window.FtcMeshStage3D;
        })
        .catch((err) => {
          stage3dPromise = null;
          throw err;
        });
    }
    return stage3dPromise;
  }

  if (!window.FtcMesh3D) {
    window.FtcMesh3D = {
      __lazyStub: true,
      supportsDevice(catalogKey) {
        return SUPPORTED_3D_KEYS.has(String(catalogKey || ''));
      },
      isDeviceLoaded() {
        return false;
      },
      render(containerEl, node, dev, slot = 1) {
        const catalogKey = (dev && dev.key) || (node && node.catalogKey);
        if (!containerEl || !node || !dev || !SUPPORTED_3D_KEYS.has(catalogKey)) return false;
        const s = Number(slot) === 2 ? 2 : 1;
        const token = Symbol('render3d');
        pendingRenderSlots.set(s, token);

        containerEl.innerHTML =
          '<div class="hv2-3d-host" style="position:relative;width:100%;height:100%;min-height:320px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 48%,#1a2842 0%,#0d1526 62%,#070b14 100%);color:#94a3b8;font-size:12px;font-weight:700;">⏳ Đang nạp mô hình 3D...</div>';

        loadDevice3DModule()
          .then((api) => {
            if (pendingRenderSlots.get(s) !== token) return;
            if (api && typeof api.ensureDeviceSpec === 'function') {
              return api.ensureDeviceSpec(catalogKey).then(() => api);
            }
            return api;
          })
          .then((api) => {
            if (!api || pendingRenderSlots.get(s) !== token) return;
            if (!containerEl.isConnected) return;
            api.render(containerEl, node, dev, s);
          })
          .catch((err) => {
            console.warn('[FtcMesh3D] Lazy 3D module load failed:', err);
          });
        return true;
      },
      ensureDeviceSpec(catalogKey) {
        return loadDevice3DModule().then((api) =>
          api && typeof api.ensureDeviceSpec === 'function' ? api.ensureDeviceSpec(catalogKey) : null
        );
      },
      ensureDevicesLoaded(keys) {
        return loadDevice3DModule().then((api) =>
          api && typeof api.ensureDevicesLoaded === 'function' ? api.ensureDevicesLoaded(keys) : null
        );
      },
      mountCanvasNodeThumb() {
        return false;
      },
      refreshCanvasNodes3D() {},
      applyPaletteThumbs() {},
      sync() {},
      resize() {},
      pause() {},
      zoom() {
        return false;
      },
      unmount(slot = 1) {
        if (slot === 'all') {
          pendingRenderSlots.clear();
        } else {
          pendingRenderSlots.delete(Number(slot) === 2 ? 2 : 1);
        }
      },
    };
  }

  if (!window.FtcMeshStage3D) {
    let desiredActive = false;
    window.FtcMeshStage3D = {
      __lazyStub: true,
      setActive(enabled) {
        desiredActive = Boolean(enabled);
        if (!desiredActive) return;
        loadStage3DModule()
          .then((stageApi) => {
            if (!desiredActive || !stageApi || !stageApi.__real) return;
            const curMode = window.studioState && window.studioState.workspaceMode;
            if (curMode !== '3d') return;
            stageApi.setActive(true);
            if (typeof window.notifyParentTopologyChanged === 'function') {
              window.notifyParentTopologyChanged();
            }
          })
          .catch((err) => {
            console.warn('[FtcMeshStage3D] Lazy stage-3d load failed:', err);
          });
      },
      refresh() {},
      fit() {},
      focusPorts() {},
      unplugCable() {},
      plugNewFromPort() {},
      resize() {},
      pause() {},
    };
  }
})();
