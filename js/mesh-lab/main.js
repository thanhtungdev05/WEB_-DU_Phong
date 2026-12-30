    // 12. BACKEND ZTE ENGINE SYNC & PORTAL MESH LESSON EMBED CONTEXT
    window.__canvasZoom = 1.0;
    window.setMeshZoomLevel = function(scale) {
      window.__canvasZoom = 1.0;
      document.body.style.zoom = 1.0;
      if (typeof renderCanvas === 'function') {
        renderCanvas();
      }
    };

    (function initEmbeddedPortalContext() {
      try {
        const sp = new URLSearchParams(window.location.search || '');
        window._isEmbeddedPortalLesson = (sp.get('embed') === '1' || Boolean(sp.get('lab')));
        window._meshLabInitInProgress = Boolean(window._isEmbeddedPortalLesson);
        if (document.body && document.body.classList) {
          document.body.classList.toggle('mesh-dock-loading', window._meshLabInitInProgress);
        }
        window._embeddedPortalLabId = (sp.get('lab') || '').trim();
        window._embeddedPortalDeviceId = (sp.get('device') || '').trim();
        window._embeddedPortalMode = (sp.get('mode') || '').trim().toLowerCase();
        let grantParam = (sp.get('grant') || '').trim();
        if (grantParam && window._embeddedPortalLabId) {
          try { sessionStorage.setItem('ftc_mesh_grant:' + window._embeddedPortalLabId, grantParam); } catch (_) {}
        } else if (!grantParam && window._embeddedPortalLabId) {
          try { grantParam = (sessionStorage.getItem('ftc_mesh_grant:' + window._embeddedPortalLabId) || '').trim(); } catch (_) {}
        }
        window._meshLabGrant = grantParam;
        const labScenarioFallbackMap = {
          LAB_AX3000CV2_07: 'p3_mesh_ax3000cv2',
          LAB_AX3000HV2_07: 'p3_mesh_ax3000hv2',
          LAB_AX3000HV2_08: 'p3_mesh_ax3000hv2_ap',
          LAB_AX3000S_07: 'p3_mesh_ax3000s_ap',
          LAB_AX3000S_08: 'p3_mesh_ax3000s_ap',
          LAB_AX3000GZV3_07: 'p3_mesh_ax3000gzv3',
          LAB_BE12000_07: 'p3_mesh_zte',
          LAB_ONT_BE6500C_07: 'p3_mesh_ont_be6500c'
        };
        window._embeddedPortalScenario = (sp.get('scenario') || labScenarioFallbackMap[window._embeddedPortalLabId] || '').trim();
        if (window._isEmbeddedPortalLesson) {
          document.body.classList.add('portal-lesson-embed');
          if (window._embeddedPortalMode === 'practice') {
            document.body.classList.add('portal-lesson-practice');
          }
          const topbar = document.querySelector('.lab-topbar');
          if (topbar) topbar.style.display = 'none';
          const sel = document.getElementById('preset-select');
          if (sel && window._embeddedPortalScenario) {
            sel.value = window._embeddedPortalScenario;
          }
        } else {
          const sel = document.getElementById('preset-select');
          if (sel && (!sel.value || sel.value === 'blank')) {
            sel.value = 'blank';
            document.body.classList.add('mesh-sandbox-mode');
          }
        }
        window.__canvasZoom = 1.0;
        document.body.style.zoom = 1.0;
        try { localStorage.removeItem('ftc_mesh_zoom'); } catch (_) {}
      } catch (_) {}
    })();

    async function syncZteBackend(options = {}) {
      const skipTopologyFallback = Boolean(options && options.skipTopologyFallback);
      const skipMissions = Boolean(options && options.skipMissions);
      const ontNode = studioState.nodes.find(n => n.catalogKey === 'be12000' && n.category === 'gateway') ||
                      studioState.nodes.find(n => n.catalogKey === 'be12000');
      const apNode = studioState.nodes.find(n => n.catalogKey === 'be15000');
      if (!ontNode || !apNode) {
        if (!skipTopologyFallback && typeof syncTopologyNodesToBackend === 'function') {
          await syncTopologyNodesToBackend(null, true);
        } else if (!skipMissions) {
          fetchMissions();
        }
        return;
      }

      const backhaulLink = studioState.links.find(l =>
        (l.srcId === ontNode.id && l.tgtId === apNode.id) ||
        (l.srcId === apNode.id && l.tgtId === ontNode.id)
      );

      const callMeshFetch = (p, opts) => (typeof meshLabFetch === 'function')
        ? meshLabFetch(p, opts)
        : fetch((typeof buildScopedMeshApiUrl === 'function') ? buildScopedMeshApiUrl(p) : p, Object.assign({
            credentials: 'include',
            headers: (typeof getMeshLabRequestHeaders === 'function')
              ? getMeshLabRequestHeaders((opts && opts.headers) || {})
              : Object.assign({}, (opts && opts.headers) || {}, window._meshLabGrant ? { 'X-Mesh-Grant': window._meshLabGrant } : {})
          }, opts || {}));
      try {
        if (!backhaulLink) {
          const res = await callMeshFetch('/api/mesh-lab/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link_type: 'NONE' }) });
          if (res.ok) backendZteState = await res.json();
        } else if (backhaulLink.cableType === 'WIFI_MESH') {
          const res = await callMeshFetch('/api/mesh-lab/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link_type: 'WIFI' }) });
          if (res.ok) backendZteState = await res.json();
        } else {
          let ontPort = backhaulLink.srcId === ontNode.id ? backhaulLink.srcPort : backhaulLink.tgtPort;
          let apPort = backhaulLink.srcId === ontNode.id ? backhaulLink.tgtPort : backhaulLink.srcPort;
          if (apPort === 'LAN1_1GE') apPort = 'LAN_1GE';
          const cType = backhaulLink.cableType === 'ETH_CAT5E' ? 'CAT5E' : 'CAT6A';
          const res = await callMeshFetch('/api/mesh-lab/connect-ports', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ont_port: ontPort, ap_port: apPort, cable_type: cType })
          });
          if (res.ok) backendZteState = await res.json();
        }
        if (backendZteState && ontNode && !_isRestoringWorkspace) {
          if (!ontNode.firmwareConfig) ontNode.firmwareConfig = { customFieldMap: {} };
          let changedFromBackend = false;
          if (backendZteState.ont_lan_ip && backendZteState.ont_lan_ip !== '192.168.1.1' && ontNode.firmwareConfig.lanIp !== backendZteState.ont_lan_ip) {
            ontNode.ip = backendZteState.ont_lan_ip;
            ontNode.firmwareConfig.lanIp = backendZteState.ont_lan_ip;
            ontNode.firmwareConfig.hasKtvCustomConfig = true;
            changedFromBackend = true;
          }
          if (backendZteState.ont_dhcp_start && backendZteState.ont_dhcp_start !== '192.168.1.2' &&
              (ontNode.firmwareConfig.dhcpStartIp !== backendZteState.ont_dhcp_start || ontNode.firmwareConfig.dhcpStart !== backendZteState.ont_dhcp_start)) {
            ontNode.firmwareConfig.dhcpStartIp = backendZteState.ont_dhcp_start;
            ontNode.firmwareConfig.dhcpStart = backendZteState.ont_dhcp_start;
            ontNode.firmwareConfig.hasKtvCustomConfig = true;
            changedFromBackend = true;
          }
          if (backendZteState.ont_dhcp_end && backendZteState.ont_dhcp_end !== '192.168.1.254' &&
              (ontNode.firmwareConfig.dhcpEndIp !== backendZteState.ont_dhcp_end || ontNode.firmwareConfig.dhcpEnd !== backendZteState.ont_dhcp_end)) {
            ontNode.firmwareConfig.dhcpEndIp = backendZteState.ont_dhcp_end;
            ontNode.firmwareConfig.dhcpEnd = backendZteState.ont_dhcp_end;
            ontNode.firmwareConfig.hasKtvCustomConfig = true;
            changedFromBackend = true;
          }
          if (backendZteState.ont_primary_dns && (ontNode.firmwareConfig.primaryDns !== backendZteState.ont_primary_dns || ontNode.firmwareConfig.dns1 !== backendZteState.ont_primary_dns)) {
            ontNode.firmwareConfig.primaryDns = backendZteState.ont_primary_dns;
            ontNode.firmwareConfig.dns1 = backendZteState.ont_primary_dns;
            changedFromBackend = true;
          }
          if (backendZteState.ont_subnet_mask && (ontNode.firmwareConfig.subnetMask !== backendZteState.ont_subnet_mask || ontNode.firmwareConfig.netmask !== backendZteState.ont_subnet_mask)) {
            ontNode.firmwareConfig.subnetMask = backendZteState.ont_subnet_mask;
            ontNode.firmwareConfig.netmask = backendZteState.ont_subnet_mask;
            changedFromBackend = true;
          }
          if (typeof normalizeFirmwareConfigFields === 'function') {
            normalizeFirmwareConfigFields(ontNode.firmwareConfig, ontNode.ip);
          }
          if (changedFromBackend) {
            if (typeof updateNodeNetworkStackFromConfig === 'function') {
              updateNodeNetworkStackFromConfig(ontNode);
            }
            propagateFirmwareStateAcrossLinks(true);
            renderCanvas();
            const activeNode = studioState.nodes.find(n => n.id === studioState.activeDeviceWindowNodeId);
            const iframe = document.getElementById('device-sim-iframe');
            if (activeNode) {
              injectLinkedStateIntoFirmwareDom(iframe, activeNode);
              renderFwLinkSyncOverlay(activeNode);
            }
          }
        }
        updateHudTelemetry();
        if (!skipMissions) fetchMissions();
      } catch (e) {}
    }

    function updateHudTelemetry() {
      const hudLink = document.getElementById('hud-link');
      const hudPing = document.getElementById('hud-ping');
      const hudSpeed = document.getElementById('hud-speed');
      const hudTraffic = document.getElementById('hud-traffic');
      const st = backendZteState;
      if (!st || !st.link_type) return;

      if (!st.ont_power || !st.ap_power) {
        hudLink.innerHTML = '<span class="hud-dot"></span> Mất nguồn'; hudLink.className = 'hud-chip bad';
        hudSpeed.innerHTML = '<span class="hud-dot"></span> 0 Mbps'; hudSpeed.className = 'hud-chip bad';
      } else if (st.link_type === 'ETH') {
        if (st.is_optimal_wiring) {
          hudLink.innerHTML = '<span class="hud-dot"></span> ETH 2.5G (Tối ưu)'; hudLink.className = 'hud-chip good';
          hudSpeed.innerHTML = '<span class="hud-dot"></span> 2.35 Gbps'; hudSpeed.className = 'hud-chip good';
        } else {
          hudLink.innerHTML = '<span class="hud-dot"></span> ETH 1G (Nghẽn)'; hudLink.className = 'hud-chip warn';
          hudSpeed.innerHTML = '<span class="hud-dot"></span> 940 Mbps'; hudSpeed.className = 'hud-chip warn';
        }
      } else if (st.link_type === 'WIFI') {
        hudLink.innerHTML = '<span class="hud-dot"></span> Wi-Fi MLO'; hudLink.className = 'hud-chip warn';
        hudSpeed.innerHTML = '<span class="hud-dot"></span> 1.15 Gbps'; hudSpeed.className = 'hud-chip good';
      } else {
        hudLink.innerHTML = '<span class="hud-dot"></span> Đứt cáp'; hudLink.className = 'hud-chip bad';
        hudSpeed.innerHTML = '<span class="hud-dot"></span> 0 Mbps'; hudSpeed.className = 'hud-chip bad';
      }

      hudPing.innerHTML = `<span class="hud-dot"></span> ${st.latency_ms < 900 ? `${st.latency_ms} ms` : 'Timeout'}`;
      hudPing.className = st.latency_ms < 5 ? 'hud-chip good' : 'hud-chip bad';
      hudTraffic.innerHTML = `<span class="hud-dot"></span> ${st.client_internet ? 'Online' : 'Offline'}`;
      hudTraffic.className = st.client_internet ? 'hud-chip good' : 'hud-chip bad';
    }

    // 13. MISSIONS & GRADING (PHASE 3 TECHNICAL STANDARDS & 4-STEP BINARY MESH GRADING)
    function getCurrentScenarioKey() {
      if (window._isEmbeddedPortalLesson && window._embeddedPortalScenario) {
        return window._embeddedPortalScenario;
      }
      const sel = document.getElementById('preset-select');
      const fallbackDefault = window._isEmbeddedPortalLesson ? 'p3_mesh' : 'blank';
      const val = (sel && sel.value) || (typeof studioState !== 'undefined' && studioState.currentScenario) || fallbackDefault;
      const valid = {
        blank: 1,
        p3_mesh: 1,
        p3_mesh_ax3000cv2: 1,
        p3_mesh_ax3000gzv2: 1,
        p3_mesh_ax3000gzv3: 1,
        p3_mesh_ax3000hv2: 1,
        p3_mesh_ax3000hv2_ap: 1,
        p3_mesh_ax1800gz: 1,
        p3_mesh_ax3000s: 1,
        p3_mesh_ax3000s_ap: 1,
        p3_mesh_zte: 1,
        p3_mesh_ont_be6500c: 1,
        p3_dhcp: 1,
        p3_bridge: 1,
        p3_static: 1
      };
      return valid[val] ? val : fallbackDefault;
    }

    function syncSandboxUiMode(scenarioKey) {
      const sk = String(scenarioKey || getCurrentScenarioKey() || '').trim();
      const isSandbox = !window._isEmbeddedPortalLesson && sk === 'blank';
      if (document.body && document.body.classList) {
        document.body.classList.toggle('mesh-sandbox-mode', isSandbox);
      }
      if (isSandbox) {
        const card = document.getElementById('mesh-config-spec-card');
        const pill = document.getElementById('mesh-config-spec-pill');
        if (card) {
          card.style.display = 'none';
          if (card.classList) card.classList.add('minimized');
        }
        if (pill) pill.style.display = 'none';
      }
      return isSandbox;
    }
    window.syncSandboxUiMode = syncSandboxUiMode;

    function is4StepBinaryGradingScenario(scenarioKey) {
      const sk = String(scenarioKey || getCurrentScenarioKey() || '');
      return Boolean(window._isEmbeddedPortalLesson || window._embeddedPortalLabId || sk.startsWith('p3_mesh_'));
    }

    async function fetchMissions() {
      try {
        const scenario = getCurrentScenarioKey();
        if (!window._isEmbeddedPortalLesson && scenario === 'blank') {
          return;
        }
        const labId = window._embeddedPortalLabId || '';
        const gMode = is4StepBinaryGradingScenario(scenario) ? '4step' : '';
        const q = `/api/mesh-lab/missions?scenario=${encodeURIComponent(scenario)}&lab_id=${encodeURIComponent(labId)}&grading_mode=${encodeURIComponent(gMode)}`;
        const res = (typeof meshLabFetch === 'function')
          ? await meshLabFetch(q)
          : await fetch((typeof buildScopedMeshApiUrl === 'function') ? buildScopedMeshApiUrl(q) : q, {
              credentials: 'include',
              headers: (typeof getMeshLabRequestHeaders === 'function') ? getMeshLabRequestHeaders() : {}
            });
        if (!res.ok) return;
        const data = await res.json();
        const topCount = document.getElementById('topbar-mission-count');
        if (topCount) topCount.textContent = `${data.completed_count}/${data.total}`;
        const progText = document.getElementById('mission-progress-text');
        if (progText) progText.textContent = `${data.completed_count}/${data.total} (${data.progress_percent}%)`;

        if (data.scenario) {
          const badge = document.getElementById('scenario-badge');
          if (badge) badge.textContent = data.scenario.badge || 'BÀI THỰC HÀNH';
          const pair = document.getElementById('scenario-pair-text');
          if (pair) pair.textContent = 'Thiết bị: ' + (data.scenario.device_pair || 'ONT + AP');
          const summary = document.getElementById('scenario-summary-text');
          if (summary) summary.textContent = data.scenario.summary || '';
          const standard = document.getElementById('scenario-standard-text');
          if (standard) standard.innerHTML = '<b>Tiêu chuẩn kỹ thuật FPT:</b> ' + (data.scenario.standard || '');
          const title = document.getElementById('mission-modal-title');
          if (title) title.textContent = data.scenario.title || 'BÀI THỰC HÀNH KTV';
        }

        const list = document.getElementById('missions-list');
        if (list) {
          list.innerHTML = '';
          data.missions.forEach(m => {
            const item = document.createElement('div');
            item.style.cssText = `padding:8px 10px;background:${m.completed ? 'rgba(16,185,129,0.12)' : '#1e293b'};border:1px solid ${m.completed ? '#10b981' : '#334155'};border-radius:6px;display:flex;align-items:flex-start;gap:8px;`;
            item.innerHTML = `
              <span style="font-weight:700;color:${m.completed ? '#34d399' : '#94a3b8'};font-size:14px;line-height:1.2;">${m.completed ? '✓' : m.step}</span>
              <div style="flex:1;">
                <div style="font-weight:700;font-size:11.5px;color:#f8fafc;display:flex;align-items:center;justify-content:space-between;">
                  <span>${m.title}</span>
                  <span style="font-size:10px;color:${m.completed ? '#34d399' : '#94a3b8'};font-family:var(--font-mono);">${m.badge || ''}</span>
                </div>
                <div style="font-size:10.5px;color:#94a3b8;margin-top:2px;line-height:1.35;">${m.instruction}</div>
              </div>`;
            list.appendChild(item);
          });
        }
      } catch (e) {}
    }

    function openMissionsModal() { fetchMissions(); document.getElementById('missions-modal').style.display = 'flex'; }
    function closeMissionsModal() { document.getElementById('missions-modal').style.display = 'none'; }

    window.reloadCurrentScenarioPair = function() {
      const scenario = getCurrentScenarioKey();
      closeMissionsModal();
      if (typeof loadPresetTopology === 'function') {
        loadPresetTopology(scenario);
      }
    };

    document.getElementById('btn-grade-lab').addEventListener('click', async () => {
      try {
        const scenario = getCurrentScenarioKey();
        const labId = window._embeddedPortalLabId || '';
        const gMode = is4StepBinaryGradingScenario(scenario) ? '4step' : '';
        const wsPayload = (typeof studioState !== 'undefined') ? {
          nodes: studioState.nodes.map(n => (typeof serializeNodeForBackend === 'function') ? serializeNodeForBackend(n) : n),
          links: studioState.links.map(l => (typeof serializeLinkForBackend === 'function') ? serializeLinkForBackend(l) : l)
        } : null;
        const url = (typeof buildScopedMeshApiUrl === 'function') ? buildScopedMeshApiUrl('/api/mesh-lab/grade') : '/api/mesh-lab/grade';
        const hdrs = (typeof getMeshLabRequestHeaders === 'function')
          ? getMeshLabRequestHeaders({ 'Content-Type': 'application/json' })
          : { 'Content-Type': 'application/json', 'X-Mesh-Portal-Lab': labId || (window._isEmbeddedPortalLesson ? 'embed' : '') };
        const res = await fetch(url, {
          method: 'POST',
          credentials: 'include',
          headers: hdrs,
          body: JSON.stringify({ scenario: scenario, lab_id: labId, grading_mode: gMode, workspace: wsPayload })
        });
        if (res.ok) {
          const gData = await res.json();
          if (gData && gData.grading_mode === '4step_binary') {
            window.__lastGrading4Step = gData;
            window.__grading4StepDirty = false;
          }
          renderGradingModal(gData);
        }
      } catch (e) {}
    });

    // Synchronous / Cached 4-Step Mesh Grading Bridge for Portal's evaluateLesson()
    window.evaluatePortalMeshLessonSync = function (labId, forceFresh = false) {
      const targetLabId = String(labId || window._embeddedPortalLabId || 'LAB_AX3000CV2_07').trim();
      const scenario = getCurrentScenarioKey();
      let parentForceFresh = false;
      try {
        parentForceFresh = Boolean(window.parent && window.parent._forceFreshMeshGrade);
      } catch (_) {}
      if (forceFresh || parentForceFresh || !window.__lastGrading4Step || window.__grading4StepDirty) {
        try {
          const wsPayload = (typeof studioState !== 'undefined') ? {
            nodes: studioState.nodes.map(n => (typeof serializeNodeForBackend === 'function') ? serializeNodeForBackend(n) : n),
            links: studioState.links.map(l => (typeof serializeLinkForBackend === 'function') ? serializeLinkForBackend(l) : l)
          } : { nodes: [], links: [] };
          const url = (typeof buildScopedMeshApiUrl === 'function') ? buildScopedMeshApiUrl('/api/mesh-lab/grade') : '/api/mesh-lab/grade';
          const xhr = new XMLHttpRequest();
          xhr.open('POST', url, false);
          xhr.withCredentials = true;
          xhr.setRequestHeader('Content-Type', 'application/json');
          xhr.setRequestHeader('X-Mesh-Portal-Lab', targetLabId || (window._isEmbeddedPortalLesson ? 'embed' : ''));
          if (window._meshLabGrant) {
            xhr.setRequestHeader('X-Mesh-Grant', String(window._meshLabGrant).trim());
          }
          xhr.send(JSON.stringify({
            scenario: scenario,
            lab_id: targetLabId,
            grading_mode: '4step',
            workspace: wsPayload
          }));
          if (xhr.status >= 200 && xhr.status < 300 && xhr.responseText) {
            window.__lastGrading4Step = JSON.parse(xhr.responseText);
            window.__grading4StepDirty = false;
          }
        } catch (_) {}
      }
      const g4 = window.__lastGrading4Step;
      if (!g4 || !Array.isArray(g4.rules)) {
        return {
          gradable: true,
          passed: false,
          passedCount: 0,
          totalRules: 4,
          details: [{
            id: 'mesh_not_ready',
            name: 'Thiết bị trên Canvas',
            expected: 'Kéo thả đúng 2 thiết bị theo bài học lên Canvas',
            actual: 'Chưa kéo thiết bị lên Canvas',
            passed: false,
            message: 'Vui lòng kéo thả đúng thiết bị thuộc phần cấu hình đã chọn lên Canvas.'
          }]
        };
      }
      const rawDetails = (Array.isArray(g4.details) && g4.details.length > 0) ? g4.details : g4.rules;
      const details = rawDetails.map((d, idx) => ({
        id: d.id || ('mesh_step_' + (idx + 1)),
        name: d.name || d.label || ('Bước ' + (idx + 1)),
        label: d.label || d.name || ('Bước ' + (idx + 1)),
        expected: d.expected,
        actual: d.actual,
        passed: Boolean(d.passed),
        message: d.message || d.feedback || ''
      }));
      const passedCount = details.filter(d => d.passed).length;
      return {
        gradable: true,
        passed: Boolean(g4.passed),
        passedCount: passedCount,
        totalRules: details.length,
        details: details,
        status_label: g4.status_label || (g4.passed ? 'ĐẠT' : 'CHƯA ĐẠT'),
        device_pair_valid: g4.device_pair_valid !== false,
        device_pair_error: g4.device_pair_error || ''
      };
    };

    window.syncMeshGradingStateForSubmit = async function (labId) {
      const targetLabId = String(labId || window._embeddedPortalLabId || 'LAB_AX300CV2_07').trim();
      const scenario = (typeof getCurrentScenarioKey === 'function') ? getCurrentScenarioKey() : 'p3_mesh';
      try {
        const hasPendingSync = (typeof hasPendingTopologySync === 'function') ? hasPendingTopologySync() : false;
        if (
          !hasPendingSync &&
          !window.__grading4StepDirty &&
          window.__lastGrading4Step &&
          Array.isArray(window.__lastGrading4Step.rules)
        ) {
          return true;
        }
        const grantStale = !window._meshLabGrant ||
          (typeof isMeshGrantExpired === 'function' && isMeshGrantExpired(window._meshLabGrant));
        if (window._isEmbeddedPortalLesson && grantStale && typeof refreshMeshLabGrantToken === 'function') {
          await refreshMeshLabGrantToken(false);
        }
        if (typeof triggerAutoCrossDeviceSync === 'function') {
          await triggerAutoCrossDeviceSync(false, 'submit_grade');
        } else if (typeof syncTopologyNodesToBackend === 'function') {
          await syncTopologyNodesToBackend(null, true);
        }
        const hasZtePair = (typeof studioState !== 'undefined' && Array.isArray(studioState.nodes))
          ? (studioState.nodes.some(n => n.catalogKey === 'be12000') && studioState.nodes.some(n => n.catalogKey === 'be15000'))
          : false;
        if (
          !hasZtePair &&
          !window.__grading4StepDirty &&
          window.__lastGrading4Step &&
          Array.isArray(window.__lastGrading4Step.rules)
        ) {
          return true;
        }
        const wsPayload = (typeof studioState !== 'undefined') ? {
          nodes: studioState.nodes.map(n => (typeof serializeNodeForBackend === 'function') ? serializeNodeForBackend(n) : n),
          links: studioState.links.map(l => (typeof serializeLinkForBackend === 'function') ? serializeLinkForBackend(l) : l)
        } : { nodes: [], links: [] };
        const res = await ((typeof meshLabFetch === 'function')
          ? meshLabFetch('/api/mesh-lab/grade', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                scenario: scenario,
                lab_id: targetLabId,
                grading_mode: '4step',
                workspace: wsPayload
              })
            })
          : fetch((typeof buildScopedMeshApiUrl === 'function') ? buildScopedMeshApiUrl('/api/mesh-lab/grade') : '/api/mesh-lab/grade', {
              method: 'POST',
              credentials: 'include',
              headers: (typeof getMeshLabRequestHeaders === 'function')
                ? getMeshLabRequestHeaders({ 'Content-Type': 'application/json' })
                : { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                scenario: scenario,
                lab_id: targetLabId,
                grading_mode: '4step',
                workspace: wsPayload
              })
            }));
        if (res && res.ok) {
          const gData = await res.json();
          if (gData && Array.isArray(gData.rules)) {
            window.__lastGrading4Step = gData;
            window.__grading4StepDirty = false;
            return true;
          }
        }
      } catch (err) {
        console.warn('[MeshLab] syncMeshGradingStateForSubmit fallback:', err);
      }
      return false;
    };

    function renderGradingModal(data) {
      if (typeof studioState !== 'undefined') {
        studioState.gradedResult = data;
        if (typeof renderCanvas === 'function') renderCanvas();
      }

      const isBinary4Step = (data && data.grading_mode === '4step_binary');
      const isPassed = Boolean(data && data.passed);
      document.getElementById('grade-score').textContent = isBinary4Step
        ? (isPassed ? 'ĐẠT' : 'CHƯA ĐẠT')
        : (data.score + '/100');
      const statusText = document.getElementById('grade-status-text');
      statusText.textContent = isPassed ? '🎉 ĐẠT TIÊU CHUẨN KTV FPT' : '⚠️ CHƯA ĐẠT TIÊU CHUẨN';
      statusText.style.color = isPassed ? '#34d399' : '#f87171';
      const heroEl = document.getElementById('ml-grade-hero');
      const foxEl = document.getElementById('ml-grade-fox');
      const passBadgeEl = document.getElementById('ml-grade-pass-badge');
      if (heroEl) {
        heroEl.classList.toggle('is-pass', isPassed);
        heroEl.classList.toggle('is-retry', !isPassed);
      }
      if (foxEl) {
        foxEl.classList.toggle('is-pass', isPassed);
        foxEl.classList.toggle('is-retry', !isPassed);
      }
      if (passBadgeEl) {
        passBadgeEl.textContent = isBinary4Step ? 'ĐẠT CHUẨN KTV' : '100/100 ĐẠT CHUẨN';
      }
      const titleEl = document.getElementById('grade-scenario-title');
      if (titleEl && data.scenario_title) titleEl.textContent = data.scenario_title;
      const m = Math.floor(data.elapsed_seconds / 60), s = data.elapsed_seconds % 60;
      document.getElementById('grade-time-text').textContent = `Thời gian thực hiện: ${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;

      // 1. Render Mini Topology Card
      const cardEl = document.getElementById('grade-mini-topology-card');
      if (cardEl) {
        const mt = data.mini_topology;
        if (mt && mt.ont && mt.ap) {
          const isCablePass = mt.cable && mt.cable.is_correct;
          cardEl.innerHTML = `
            <div class="mt-node-box">
              <span class="mt-node-role">👑 CONTROLLER (CHÍNH)</span>
              <span class="mt-node-name">${mt.ont.name || mt.ont.model}</span>
              <span class="mt-node-ip">IP: ${mt.ont.ip} | Role: ${mt.ont.mesh_role || (mt.ont.dhcp_enable ? 'DHCP Bật' : 'Controller')}</span>
            </div>
            <div class="mt-wire-box">
              <span class="mt-wire-ports">${mt.cable.ont_port || 'Port'} ➔ ${mt.cable.ap_port || 'Port'}</span>
              <span class="mt-wire-status ${isCablePass ? 'pass' : 'fail'}">${isCablePass ? '✓ ĐÚNG CHUẨN FPT' : '⚠ SAI CỔNG CẮM'}</span>
              <span style="font-size:9.5px;color:#94a3b8;font-family:var(--font-mono);">${mt.cable.port_pair}</span>
            </div>
            <div class="mt-node-box">
              <span class="mt-node-role">📡 AGENT (PHỤ)</span>
              <span class="mt-node-name">${mt.ap.name || mt.ap.model}</span>
              <span class="mt-node-ip">IP: ${mt.ap.ip} | Role: ${mt.ap.mesh_role || (mt.ap.dhcp_enable ? 'DHCP Bật' : 'Agent')}</span>
            </div>
          `;
          cardEl.style.display = 'flex';
        } else {
          const errMsg = (data && data.device_pair_error)
            ? data.device_pair_error
            : 'CHƯA ĐỦ CẶP THIẾT BỊ: Hãy kéo đúng cặp thiết bị của bài học từ kệ thiết bị lên Canvas và cắm dây cáp!';
          cardEl.innerHTML = `
            <div style="width:100%;text-align:center;color:#f87171;padding:8px;font-size:12px;font-weight:700;">
              ⚠️ ${errMsg}
            </div>
          `;
          cardEl.style.display = 'flex';
        }
      }

      // 2. Render Checkpoint Chips
      const chipsEl = document.getElementById('grade-checkpoint-chips');
      if (chipsEl) {
        const chipLabels = isBinary4Step
          ? ['1️⃣ Mode Mesh', '2️⃣ PPPoE & Wi-Fi', '3️⃣ Đấu Nối Dây', '4️⃣ Topology Mesh']
          : ['🔌 Cáp Cổng', '⚙️ Chế Độ', '🌐 Lớp IP', '📡 DHCP', '📶 Sóng Wi-Fi'];
        let chipsHtml = '';
        (data.rules || []).forEach((r, idx) => {
          const lbl = chipLabels[idx] || r.name;
          const badgeRight = isBinary4Step
            ? (r.passed ? '✔ Đúng' : '✖ Sai')
            : `${r.points}/${r.max_points}đ`;
          chipsHtml += `
            <div class="checkpoint-chip ${r.passed ? 'pass' : 'fail'}">
              <span>${r.passed ? '✅' : '❌'} ${lbl}</span>
              <span class="chip-pts">${badgeRight}</span>
            </div>
          `;
        });
        chipsEl.innerHTML = chipsHtml;
      }

      // 3. Render Actionable Fix Box
      const actBox = document.getElementById('grade-actionable-box');
      if (actBox) {
        if (data.passed) {
          actBox.className = 'grade-actionable-box pass';
          actBox.innerHTML = `<b>🎉 KẾT QUẢ: ĐẠT</b><div style="margin-top:4px;">${data.actionable_fix || 'Đã thỏa mãn đầy đủ các quy chuẩn kỹ thuật đấu nối và dịch vụ mạng FPT Telecom.'}</div>`;
        } else {
          actBox.className = 'grade-actionable-box fail';
          const fixLines = (data.actionable_fix || 'Vui lòng kiểm tra lại cấu hình.')
            .split('\n')
            .map(line => `<div>${line}</div>`)
            .join('');
          actBox.innerHTML = `<b>🛠️ CHI TIẾT LỖI SAI CẦN KHẮC PHỤC:</b><div style="margin-top:4px;">${fixLines}</div>`;
        }
      }

      // 4. Render Rules List
      const listEl = document.getElementById('grade-rules-list');
      listEl.innerHTML = '';
      data.rules.forEach(r => {
        const rightStatus = isBinary4Step
          ? (r.passed ? '✔ Đúng' : '✖ Sai')
          : `${r.points}/${r.max_points}đ`;
        const item = document.createElement('div');
        item.style.cssText = `display:flex;flex-direction:column;padding:8px 10px;border-radius:6px;border:1px solid ${r.passed ? '#059669' : '#7f1d1d'};background:${r.passed ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)'};gap:4px;`;
        item.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div style="display:flex;align-items:center;gap:6px;">
              <span>${r.passed ? '✅' : '❌'}</span>
              <span style="font-size:12px;font-weight:700;color:#f8fafc;">${r.name}</span>
            </div>
            <span style="font-size:11.5px;font-weight:800;font-family:var(--font-mono);color:${r.passed ? '#34d399' : '#f87171'}">${rightStatus}</span>
          </div>
          <div style="font-size:10.5px;color:#94a3b8;margin-left:22px;"><b>Yêu cầu:</b> ${r.expected}</div>
          <div style="font-size:10.5px;color:#94a3b8;margin-left:22px;"><b>Thực tế:</b> ${r.actual}</div>
          <div style="font-size:10.5px;color:${r.passed ? '#34d399' : '#fb7185'};margin-left:22px;line-height:1.35;border-top:1px dashed ${r.passed ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'};padding-top:3px;margin-top:2px;">
            💡 ${r.feedback || ''}
          </div>`;
        listEl.appendChild(item);
      });
      document.getElementById('grade-modal').style.display = 'flex';
    }

    function closeGradeModal() { document.getElementById('grade-modal').style.display = 'none'; }

    function openFptMatrixModal() {
      const m = document.getElementById('fpt-matrix-modal');
      if (m) m.style.display = 'flex';
    }
    function closeFptMatrixModal() {
      const m = document.getElementById('fpt-matrix-modal');
      if (m) m.style.display = 'none';
    }
    window.openFptMatrixModal = openFptMatrixModal;
    window.closeFptMatrixModal = closeFptMatrixModal;

    let _workspaceReady = false;
    let _isRestoringWorkspace = false;
    let _saveWorkspaceTimer = null;
    window._meshLabSuppressAutosave = false;
    window.cancelMeshWorkspaceAutosave = function () {
      window._meshLabSuppressAutosave = true;
      _workspaceReady = false;
      if (_saveWorkspaceTimer) {
        clearTimeout(_saveWorkspaceTimer);
        _saveWorkspaceTimer = null;
      }
    };

    function getWorkspaceScopeId() {
      if (typeof getMeshLabKtvParam === 'function') {
        const q = getMeshLabKtvParam();
        if (q) return q.split('__mn_')[0];
      }
      try {
        const m = document.cookie.match(/(?:^|;\s*)ktv_client_id=([^;]+)/);
        if (m && m[1]) return decodeURIComponent(m[1]).split('__mn_')[0];
      } catch (_) {}
      return 'default';
    }

    function getWorkspaceCacheKey() {
      return 'fpt_mesh_ws_v1_' + getWorkspaceScopeId().replace(/[^A-Za-z0-9_-]/g, '_');
    }

    function buildWorkspacePayload() {
      return {
        nodes: studioState.nodes.map(n => (typeof serializeNodeForBackend === 'function') ? serializeNodeForBackend(n) : Object.assign({}, n)),
        links: studioState.links.map(l => (typeof serializeLinkForBackend === 'function') ? serializeLinkForBackend(l) : Object.assign({}, l)),
        pduList: Array.isArray(studioState.pduList) ? studioState.pduList.slice(0, 50) : [],
        activeDeviceWindowNodeId: studioState.activeDeviceWindowNodeId || null,
        isEmbeddedLesson: Boolean(window._isEmbeddedPortalLesson),
        labId: String(window._embeddedPortalLabId || ''),
        scenario: (typeof getCurrentScenarioKey === 'function') ? getCurrentScenarioKey() : 'blank',
        ts: Date.now()
      };
    }

    async function saveWorkspaceNow(useBeacon = false) {
      if (window._meshLabSuppressAutosave || !_workspaceReady || _isRestoringWorkspace) return;
      if (_saveWorkspaceTimer) {
        clearTimeout(_saveWorkspaceTimer);
        _saveWorkspaceTimer = null;
      }
      const payload = buildWorkspacePayload();
      const bodyStr = JSON.stringify(payload);
      try {
        localStorage.setItem(getWorkspaceCacheKey(), bodyStr);
      } catch (_) {}
      const url = (typeof buildScopedMeshApiUrl === 'function') ? buildScopedMeshApiUrl('/api/mesh-lab/workspace') : '/api/mesh-lab/workspace';
      try {
        if (useBeacon && navigator.sendBeacon) {
          let beaconUrl = (window._isEmbeddedPortalLesson && !url.includes('embed=1'))
            ? `${url}${url.includes('?') ? '&' : '?'}embed=1`
            : url;
          if (window._meshLabGrant && !beaconUrl.includes('grant=')) {
            beaconUrl += `${beaconUrl.includes('?') ? '&' : '?'}grant=${encodeURIComponent(window._meshLabGrant)}`;
          }
          navigator.sendBeacon(beaconUrl, new Blob([bodyStr], { type: 'application/json' }));
          return;
        }
        if (typeof meshLabFetch === 'function') {
          await meshLabFetch('/api/mesh-lab/workspace', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: bodyStr
          });
        } else {
          const hdrs = (typeof getMeshLabRequestHeaders === 'function')
            ? getMeshLabRequestHeaders({ 'Content-Type': 'application/json' })
            : { 'Content-Type': 'application/json' };
          await fetch(url, {
            method: 'POST',
            credentials: 'include',
            headers: hdrs,
            body: bodyStr
          });
        }
      } catch (_) {}
    }

    function scheduleSaveWorkspace(delayMs = 1200) {
      if (window._meshLabSuppressAutosave || !_workspaceReady || _isRestoringWorkspace) return;
      clearTimeout(_saveWorkspaceTimer);
      _saveWorkspaceTimer = setTimeout(() => {
        _saveWorkspaceTimer = null;
        saveWorkspaceNow(false);
      }, delayMs);
    }

    async function tryLoadSavedWorkspace() {
      const url = (typeof buildScopedMeshApiUrl === 'function') ? buildScopedMeshApiUrl('/api/mesh-lab/workspace') : '/api/mesh-lab/workspace';
      try {
        const res = (typeof meshLabFetch === 'function')
          ? await meshLabFetch('/api/mesh-lab/workspace', { cache: 'no-store' })
          : await fetch(url, { credentials: 'include', cache: 'no-store', headers: (typeof getMeshLabRequestHeaders === 'function') ? getMeshLabRequestHeaders() : {} });
        if (res.ok) {
          const data = await res.json();
          if (data && data.workspace && Array.isArray(data.workspace.nodes) && data.workspace.nodes.length > 0) {
            return data.workspace;
          }
          return null;
        }
      } catch (_) {}
      try {
        const cached = localStorage.getItem(getWorkspaceCacheKey());
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && Array.isArray(parsed.nodes) && parsed.nodes.length > 0) return parsed;
        }
      } catch (_) {}
      return null;
    }

    async function restoreWorkspaceFromBackend(ws) {
      if (!ws || !Array.isArray(ws.nodes) || ws.nodes.length === 0) return false;
      _isRestoringWorkspace = true;
      try {
        studioState.nodes = [];
        studioState.links = [];
        studioState.pduList = Array.isArray(ws.pduList) ? ws.pduList.slice(0, 50) : [];
        studioState.activeDeviceWindowNodeId = null;

        let maxNodeNum = 0;
        let maxLinkNum = 0;

        ws.nodes.forEach(rawN => {
          const dev = (typeof FPT_CATALOG !== 'undefined') ? FPT_CATALOG[rawN.catalogKey] : null;
          if (!dev) return;
          const mNum = String(rawN.id || '').match(/(\d+)$/);
          if (mNum) maxNodeNum = Math.max(maxNodeNum, parseInt(mNum[1], 10));

          const fwInit = Object.assign({
            hasKtvCustomConfig: false,
            initialDefaultSsid: 'FPT_Telecom_WiFi7',
            initialDefaultIp: dev.defaultIp,
            ssid: 'FPT_Telecom_WiFi7',
            wpaKey: '12345678',
            securityMode: 'WPA3-SAE / WPA2-PSK',
            channel: 'Auto (Ch.36 / 149)',
            bandwidth: dev.series === 'wifi7' ? '320MHz' : (dev.series === 'wifi6' ? '160MHz' : '80MHz'),
            wifiEnabled: true,
            lanIp: rawN.ip || dev.defaultIp,
            subnetMask: '255.255.255.0',
            wanMode: dev.category === 'gateway' ? 'PPPoE (VLAN 35)' : (dev.category === 'ap' ? 'EasyMesh Agent / DHCP' : 'DHCP Client'),
            dhcpEnabled: dev.category === 'gateway',
            customFieldMap: {}
          }, rawN.firmwareConfig || {});
          if (typeof normalizeFirmwareConfigFields === 'function') {
            normalizeFirmwareConfigFields(fwInit, rawN.ip || fwInit.lanIp || dev.defaultIp);
          }

          const node = {
            id: String(rawN.id || ('node-' + (++maxNodeNum))),
            catalogKey: rawN.catalogKey,
            simId: rawN.simId || dev.folder || '',
            name: rawN.name || dev.model,
            model: dev.model,
            svgType: dev.svgType,
            category: rawN.category || dev.category,
            role: rawN.role || dev.role,
            roleLabel: rawN.roleLabel || dev.roleLabel,
            ip: rawN.ip || fwInit.lanIp || dev.defaultIp,
            mac: rawN.mac || dev.macBase,
            x: typeof rawN.x === 'number' ? rawN.x : 300,
            y: typeof rawN.y === 'number' ? rawN.y : 175,
            power: rawN.power !== false,
            wpsActive: false,
            opMode: rawN.opMode || fwInit.opMode || '',
            meshRole: rawN.meshRole || fwInit.meshRole || '',
            hasInternet: !!rawN.hasInternet,
            isGateway: !!rawN.isGateway,
            firmwareConfig: fwInit,
            linkedReceivedState: { neighbors: [] }
          };

          if (typeof initNodeNetworkStack === 'function') {
            initNodeNetworkStack(node, dev);
          }
          if (typeof updateNodeNetworkStackFromConfig === 'function') {
            updateNodeNetworkStackFromConfig(node);
          }
          studioState.nodes.push(node);
        });

        (ws.links || []).forEach(rawL => {
          const srcId = rawL.srcId || rawL.fromNodeId;
          const tgtId = rawL.tgtId || rawL.toNodeId;
          const srcPort = rawL.srcPort || rawL.fromPort;
          const tgtPort = rawL.tgtPort || rawL.toPort;
          if (!srcId || !tgtId) return;
          const sNode = studioState.nodes.find(n => n.id === srcId);
          const tNode = studioState.nodes.find(n => n.id === tgtId);
          if (!sNode || !tNode) return;
          const lNum = String(rawL.id || '').match(/(\d+)$/);
          if (lNum) maxLinkNum = Math.max(maxLinkNum, parseInt(lNum[1], 10));
          const speed = rawL.speed || rawL.speedMbps || 1000;
          const link = {
            id: String(rawL.id || ('link-' + (++maxLinkNum))),
            srcId: srcId,
            srcPort: srcPort,
            tgtId: tgtId,
            tgtPort: tgtPort,
            cableType: rawL.cableType || 'ETH_CAT6A',
            speed: speed
          };
          studioState.links.push(link);
          if (sNode.networkStack && sNode.networkStack.interfaces && sNode.networkStack.interfaces[srcPort]) {
            sNode.networkStack.interfaces[srcPort].operUp = true;
            sNode.networkStack.interfaces[srcPort].speedMbps = speed;
          }
          if (tNode.networkStack && tNode.networkStack.interfaces && tNode.networkStack.interfaces[tgtPort]) {
            tNode.networkStack.interfaces[tgtPort].operUp = true;
            tNode.networkStack.interfaces[tgtPort].speedMbps = speed;
          }
        });

        nodeCounter = Math.max(nodeCounter, maxNodeNum + 1);
        linkCounter = Math.max(linkCounter, maxLinkNum + 1);

        if (typeof renderPduScenarioTable === 'function') renderPduScenarioTable();
        if (typeof propagateFirmwareStateAcrossLinks === 'function') propagateFirmwareStateAcrossLinks(true);
        renderCanvas();
        if (typeof showToast === 'function') {
          showToast('♻️ Đã khôi phục sơ đồ & cấu hình từ phiên làm việc trước F5!', 2600);
        }
        return true;
      } finally {
        _isRestoringWorkspace = false;
      }
    }

    function installWorkspaceAutosaveHooks() {
      if (typeof renderCanvas === 'function' && !renderCanvas.__fptAutosaveWrapped) {
        const origRenderCanvas = renderCanvas;
        renderCanvas = function() {
          const r = origRenderCanvas.apply(this, arguments);
          if (_workspaceReady && !_isRestoringWorkspace) {
            scheduleSaveWorkspace(1200);
          }
          return r;
        };
        renderCanvas.__fptAutosaveWrapped = true;
      }
      if (typeof loadPresetTopology === 'function' && !loadPresetTopology.__fptAutosaveWrapped) {
        const origLoadPreset = loadPresetTopology;
        loadPresetTopology = function(presetKey) {
          const r = origLoadPreset.apply(this, arguments);
          if (_workspaceReady && !_isRestoringWorkspace) {
            scheduleSaveWorkspace(600);
            if (typeof syncTopologyNodesToBackend === 'function') {
              syncTopologyNodesToBackend(null, false);
            }
          }
          return r;
        };
        loadPresetTopology.__fptAutosaveWrapped = true;
      }
      window.addEventListener('beforeunload', () => {
        if (!window._meshLabSuppressAutosave && _saveWorkspaceTimer && _workspaceReady && !_isRestoringWorkspace) {
          clearTimeout(_saveWorkspaceTimer);
          _saveWorkspaceTimer = null;
          saveWorkspaceNow(true);
        }
      });
    }

    document.getElementById('btn-reset-lab').addEventListener('click', async () => {
      if (confirm('Khôi phục lại bài Lab về trạng thái gốc?')) {
        _workspaceReady = false;
        clearTimeout(_saveWorkspaceTimer);
        try { localStorage.removeItem(getWorkspaceCacheKey()); } catch (_) {}
        try {
          const nodesPayload = studioState.nodes.map(n => (typeof serializeNodeForBackend === 'function')
            ? serializeNodeForBackend(n)
            : { id: n.id, simId: (typeof getNodeSimId === 'function') ? getNodeSimId(n) : '' });
          if (typeof meshLabFetch === 'function') {
            await meshLabFetch('/api/mesh-lab/reset', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ nodes: nodesPayload })
            });
          } else {
            const resetUrl = (typeof buildScopedMeshApiUrl === 'function') ? buildScopedMeshApiUrl('/api/mesh-lab/reset') : '/api/mesh-lab/reset';
            const hdrs = (typeof getMeshLabRequestHeaders === 'function')
              ? getMeshLabRequestHeaders({ 'Content-Type': 'application/json' })
              : { 'Content-Type': 'application/json' };
            await fetch(resetUrl, {
              method: 'POST',
              credentials: 'include',
              headers: hdrs,
              body: JSON.stringify({ nodes: nodesPayload })
            });
          }
        } catch (_) {}
        loadPresetTopology((typeof getCurrentScenarioKey === 'function' && getCurrentScenarioKey()) || 'p3_mesh');
        _workspaceReady = true; window._meshLabReady = true;
        if (typeof syncTopologyNodesToBackend === 'function') {
          await syncTopologyNodesToBackend(null, false);
        }
        await saveWorkspaceNow(false);
      }
    });

    document.getElementById('btn-open-missions').addEventListener('click', openMissionsModal);

    // 14. RBAC SESSION GUARD
    async function initWorkspaceAfterAuth() {
      populatePalette();
      installWorkspaceAutosaveHooks();
      const targetInitialScenario = (window._isEmbeddedPortalLesson && window._embeddedPortalScenario)
        ? window._embeddedPortalScenario
        : 'blank';
      syncSandboxUiMode(targetInitialScenario);
      const clearAllMeshWorkspaceCaches = () => {
        try { localStorage.removeItem(getWorkspaceCacheKey()); } catch (_) {}
        try {
          const toRm = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith('fpt_mesh_ws_v1_')) toRm.push(k);
          }
          toRm.forEach(k => localStorage.removeItem(k));
        } catch (_) {}
      };
      const resetBackendMeshLabState = async () => {
        try {
          if (typeof meshLabFetch === 'function') {
            await meshLabFetch('/api/mesh-lab/reset', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({})
            });
          } else {
            const resetUrl = (typeof buildScopedMeshApiUrl === 'function')
              ? buildScopedMeshApiUrl('/api/mesh-lab/reset')
              : '/api/mesh-lab/reset';
            const hdrs = (typeof getMeshLabRequestHeaders === 'function')
              ? getMeshLabRequestHeaders({ 'Content-Type': 'application/json' })
              : { 'Content-Type': 'application/json' };
            await fetch(resetUrl, {
              method: 'POST',
              credentials: 'include',
              headers: hdrs,
              body: JSON.stringify({})
            });
          }
        } catch (_) {}
      };
      if (window._isEmbeddedPortalLesson) {
        try {
          clearAllMeshWorkspaceCaches();
          await resetBackendMeshLabState();
          window.__lastGrading4Step = null;
          window.__grading4StepDirty = true;
          loadPresetTopology(targetInitialScenario);
          _workspaceReady = true; window._meshLabReady = true;
        } finally {
          window._meshLabInitInProgress = false;
          if (document.body && document.body.classList) {
            document.body.classList.remove('mesh-dock-loading');
          }
        }
        if (typeof syncTopologyNodesToBackend === 'function') {
          await syncTopologyNodesToBackend(null, false);
        }
        await saveWorkspaceNow(false);
        try { renderMeshConfigSpecCard(); } catch (err) { console.error('[MeshLab] renderMeshConfigSpecCard failed:', err); }
        return;
      }
      try {
        const sp = new URLSearchParams(window.location.search || '');
        const forceFreshSandbox = sp.get('fresh') === '1' || sp.get('fresh') === 'true';
        if (forceFreshSandbox && window.history && typeof window.history.replaceState === 'function') {
          try {
            sp.delete('fresh');
            const cleanQs = sp.toString();
            window.history.replaceState(null, '', window.location.pathname + (cleanQs ? '?' + cleanQs : '') + (window.location.hash || ''));
          } catch (_) {}
        }
        const savedWs = forceFreshSandbox ? null : await tryLoadSavedWorkspace();
        const isStaleLessonWorkspace = Boolean(
          savedWs && (savedWs.isEmbeddedLesson || savedWs.labId || (savedWs.scenario && savedWs.scenario !== 'blank'))
        );
        if (forceFreshSandbox || isStaleLessonWorkspace) {
          clearAllMeshWorkspaceCaches();
          await resetBackendMeshLabState();
          window.__lastGrading4Step = null;
          window.__grading4StepDirty = true;
          loadPresetTopology(targetInitialScenario);
          _workspaceReady = true; window._meshLabReady = true;
          if (typeof syncTopologyNodesToBackend === 'function') {
            await syncTopologyNodesToBackend(null, false);
          }
          await saveWorkspaceNow(false);
        } else if (savedWs && await restoreWorkspaceFromBackend(savedWs)) {
          _workspaceReady = true; window._meshLabReady = true;
          if (typeof syncTopologyNodesToBackend === 'function') {
            await syncTopologyNodesToBackend(null, false);
          }
        } else {
          loadPresetTopology(targetInitialScenario);
          _workspaceReady = true; window._meshLabReady = true;
          if (typeof syncTopologyNodesToBackend === 'function') {
            await syncTopologyNodesToBackend(null, false);
          }
          await saveWorkspaceNow(false);
        }
      } finally {
        window._meshLabInitInProgress = false;
        if (document.body && document.body.classList) {
          document.body.classList.remove('mesh-dock-loading');
        }
      }
    }

    async function checkAccessAndInit() {
      initTheme();
      try {
        const res = await fetch('/api/index.php/auth/session', { credentials: 'include', cache: 'no-store' });
        if (res.status === 401) {
          window._meshLabInitInProgress = false;
          if (document.body && document.body.classList) document.body.classList.remove('mesh-dock-loading');
          window.location.replace('/login/index.html?redirect=' + encodeURIComponent(window.location.pathname));
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (data && data.ktv_id) {
          window._ktvClientId = String(data.ktv_id);
          try { sessionStorage.setItem('ktv_client_id', window._ktvClientId); } catch (_) {}
        }
        const user = data && data.user;
        if (!user) {
          const isDbUnavailable = !res.ok && res.status >= 500 && data && data.error && data.error.code === 'db-connect-error';
          if (isDbUnavailable) {
            const probeUrl = (typeof buildScopedMeshApiUrl === 'function')
              ? buildScopedMeshApiUrl('/api/mesh-lab/status')
              : '/api/mesh-lab/status';
            const localProbe = await fetch(probeUrl, { credentials: 'include', cache: 'no-store' }).catch(() => null);
            if (localProbe && localProbe.ok) {
              window._meshLocalGuestMode = true;
              showAuthorizedBadge({ role: 'LOCAL GUEST' });
              await initWorkspaceAfterAuth();
              return;
            }
            window._meshLabInitInProgress = false;
            if (document.body && document.body.classList) document.body.classList.remove('mesh-dock-loading');
            showAccessRestrictedScreen({ displayName: 'Chưa kết nối Database (Local)', role: 'GUEST' });
            return;
          }
          window._meshLabInitInProgress = false;
          if (document.body && document.body.classList) document.body.classList.remove('mesh-dock-loading');
          window.location.replace('/login/index.html?redirect=' + encodeURIComponent(window.location.pathname));
          return;
        }
        const role = String(user.role || '').toUpperCase();
        const isSuperAdmin = Boolean(user.permissions?.manageDatabase || role === 'SUPER_ADMIN' || role === 'DEV');
        const isAuthorized = isSuperAdmin || Boolean(role && role !== 'GUEST') || Boolean(window._isEmbeddedPortalLesson && window._meshLabGrant);
        if (!isAuthorized) {
          window._meshLabInitInProgress = false;
          if (document.body && document.body.classList) document.body.classList.remove('mesh-dock-loading');
          showAccessRestrictedScreen(user);
          return;
        }
        showAuthorizedBadge(user);
        await initWorkspaceAfterAuth();
      } catch (err) {
        window._meshLabInitInProgress = false;
        if (document.body && document.body.classList) document.body.classList.remove('mesh-dock-loading');
        showAccessRestrictedScreen({ displayName: 'Chưa xác thực phiên', role: 'KTV' });
      }
    }

    function showAccessRestrictedScreen(user) {
      const ribbon = document.querySelector('.studio-ribbon');
      const studio = document.querySelector('.studio-container');
      const restrictedScreen = document.getElementById('access-restricted-screen');
      if (ribbon) ribbon.style.display = 'none';
      if (studio) studio.style.display = 'none';
      if (restrictedScreen) {
        document.getElementById('restricted-user-name').textContent = user.displayName || user.display_name || user.email || 'Kỹ thuật viên';
        document.getElementById('restricted-user-role').textContent = user.roleName || user.role_name || user.role || 'KTV';
        document.getElementById('restricted-user-empid').textContent = user.employeeId || user.employee_id || 'Chưa định danh';
        restrictedScreen.style.display = 'flex';
      }
    }

    function showAuthorizedBadge(user) {
      const badge = document.getElementById('user-role-badge');
      if (badge) {
        const displayName = String((user && (user.displayName || user.display_name || user.name || user.email)) || '').trim();
        const roleUpper = String((user && user.role) || '').toUpperCase();
        badge.textContent = (roleUpper === 'LOCAL GUEST')
          ? '💻 Local Demo'
          : (displayName ? `👤 ${displayName}` : '👤 Đã đăng nhập');
        badge.style.display = 'inline-flex';
      }
    }

    function renderMeshConfigSpecCard() {
      const card = document.getElementById('mesh-config-spec-card');
      const body = document.getElementById('mesh-spec-body');
      const titleEl = document.getElementById('mesh-spec-lesson-title');
      if (!card || !body) return;

      const sp = new URLSearchParams(window.location.search || '');
      const labId = (window._embeddedPortalLabId || sp.get('lab') || '').trim();
      const devId = (window._embeddedPortalDeviceId || sp.get('device') || '').trim();
      const scKey = (typeof getCurrentScenarioKey === 'function') ? String(getCurrentScenarioKey() || '').trim() : '';
      const isPracticeMode = Boolean(window._isEmbeddedPortalLesson && window._embeddedPortalMode === 'practice');
      const isOntBe6500c = (labId === 'LAB_ONT_BE6500C_07' || devId.toLowerCase() === 'ont_be6500c' || scKey === 'p3_mesh_ont_be6500c');
      const isBe12k = (!isOntBe6500c && (labId === 'LAB_BE12000_07' || devId === 'be12000' || scKey === 'p3_mesh_zte'));
      const isHv2Sap = (!isOntBe6500c && !isBe12k && (labId === 'LAB_AX3000HV2_08' || scKey === 'p3_mesh_ax3000hv2_ap'));
      const isSap = (!isOntBe6500c && !isBe12k && !isHv2Sap && (labId === 'LAB_AX3000S_07' || labId === 'LAB_AX3000S_08' || devId === 'ax3000s' || scKey === 'p3_mesh_ax3000s_ap'));
      const isGzv3 = (!isOntBe6500c && !isBe12k && !isHv2Sap && !isSap && (labId === 'LAB_AX3000GZV3_07' || devId === 'ax3000gzv3' || scKey === 'p3_mesh_ax3000gzv3'));
      const isHv2 = (!isOntBe6500c && !isBe12k && !isHv2Sap && !isSap && !isGzv3 && (labId === 'LAB_AX3000HV2_07' || devId === 'ax3000hv2' || scKey === 'p3_mesh_ax3000hv2'));
      const isCv2 = (!isOntBe6500c && !isBe12k && !isHv2Sap && !isSap && !isGzv3 && !isHv2 && (labId === 'LAB_AX3000CV2_07' || devId === 'ax3000c' || scKey === 'p3_mesh_ax3000cv2'));

      const badgeEl = document.querySelector('#mesh-config-spec-card .mesh-spec-badge');
      if (badgeEl) {
        badgeEl.textContent = isHv2Sap ? 'THÔNG SỐ BÀI 8' : 'THÔNG SỐ BÀI 7';
      }

      if (titleEl) {
        titleEl.textContent = isOntBe6500c
          ? 'Bài 7: ONT BE6500C ↔ AP BE6500C'
          : (isBe12k
            ? 'Bài 7: ONT BE12000Z ↔ AP BE15000Z'
            : (isHv2Sap
              ? 'Bài 8: ONT AX3000HV2 ↔ AP AX3000S'
              : (isSap
                ? 'Bài 7: ONT AX3000S ↔ AP AX3000S'
                : (isGzv3
                  ? 'Bài 7: ONT AX3000GZV3 ↔ AX3000CV2'
                  : (isHv2
                    ? 'Bài 7: ONT AX3000HV2 ↔ AX3000CV2'
                    : (isCv2 ? 'Bài 7: AX3000CV2 ↔ AX3000CV2' : 'Thông Số Cấu Hình Mesh'))))));
      }

      const dev1Name = isOntBe6500c
        ? 'ONT BE6500C (Chính)'
        : (isBe12k
          ? 'ONT BE12000Z (Chính)'
          : (isSap
            ? 'ONT AX3000S (Chính)'
            : (isGzv3 ? 'ONT AX3000GZV3 (Chính)' : ((isHv2 || isHv2Sap) ? 'ONT AX3000HV2 (Chính)' : 'AX3000CV2 thứ 1 (Chính)'))));
      const dev1RoleText = isOntBe6500c
        ? 'Mặc định Mesh Controller (EasyMesh: Bật)'
        : (isBe12k
          ? 'Local Network > WLAN > Mesh Wi-Fi ➔ Enable: On (Controller)'
          : (isGzv3
            ? 'Local Network > WLAN > Mesh Wi-Fi (LuCI F6201B) ➔ Enable: On (Controller)'
            : (isSap
              ? 'WLAN >> Mesh ➔ Enable: On, Role: Controller'
              : ((isHv2 || isHv2Sap) ? 'Mesh Setting ➔ Bật Mesh (Mesh Controller)' : 'EasyMesh: Bật • MeshRole = Controller'))));
      const dev2Name = isOntBe6500c
        ? 'AP BE6500C (Phụ)'
        : (isBe12k
          ? 'AP BE15000Z (Phụ)'
          : ((isSap || isHv2Sap) ? 'AP AX3000S (Phụ)' : ((isGzv3 || isHv2) ? 'AP AX3000CV2 (Phụ)' : 'AX3000CV2 thứ 2 (Phụ)')));
      const dev2RoleText = isHv2Sap
        ? 'WLAN > Mesh Wi-Fi ➔ Chỉnh tay Role: Agent (Save & Apply)'
        : (isSap
          ? 'Mặc định (WLAN >> Mesh ➔ Role: Agent)'
          : ((isOntBe6500c || isBe12k)
            ? 'Mặc định Mesh Agent (tự đồng bộ khi cắm LAN ➔ LAN)'
            : 'Mặc định (EasyMesh: Bật, Role: Agent)'));
      const wanConnRow = isOntBe6500c
        ? '<div class="mesh-spec-row"><span class="mesh-spec-key">Basics IP Mode:</span> <span class="mesh-spec-val active-tag">IPv4 &amp; IPv6 (PPPoE)</span></div>'
        : (isBe12k
          ? '<div class="mesh-spec-row"><span class="mesh-spec-key">Connection Name:</span> <span class="mesh-spec-val copyable" onclick="copySpecText(\'FPT\')" title="Click sao chép">FPT 📋</span></div>'
          : '');
      const pppoeUserVal = (isHv2 || isHv2Sap) ? 'sgfdl-210208-218' : ((isOntBe6500c || isBe12k) ? 'hnfdl-123456-789' : 'sgfdl-123456-789');
      const pppoePassVal = (isGzv3 || isHv2 || isHv2Sap) ? 'fpt12345' : 'd123456';
      const wifiPassVal = isBe12k ? '19006600' : 'fpt12345';
      const wifiSepText = isOntBe6500c
        ? '<div class="mesh-spec-row"><span class="mesh-spec-key">Tách tần số:</span> <span class="mesh-spec-val" style="color:#f59e0b;">Tắt "Use separate network"</span></div>'
        : (isCv2 ? '<div class="mesh-spec-row"><span class="mesh-spec-key">Tách tần số:</span> <span class="mesh-spec-val" style="color:#f59e0b;">Tắt "Use separate SSID"</span></div>' : '');
      const diagramSrc = isOntBe6500c
        ? '/assets/mesh_ont_be6500c_ap_be6500c_diagram.jpg?v=b687cd02e52e9d22'
        : (isBe12k
          ? '/assets/mesh_be12000_be15000_diagram.jpg?v=bc2ea4a59d17a1c1'
          : (isHv2Sap
            ? '/assets/mesh_ax3000hv2_ap_ax3000s_diagram.jpg?v=634274b5bee3f1d4'
            : (isSap
              ? '/assets/mesh_ax3000s_ap_diagram.jpg?v=a77e7a0c950b3d83'
              : (isGzv3
                ? '/assets/mesh_ax3000gzv3_cv2_diagram.jpg?v=2006d6a7d8f836bf'
                : (isHv2 ? '/assets/mesh_ax3000hv2_cv2_diagram.jpg?v=416b064ea73cadc2' : '/assets/mesh_ax3000cv2_pair_diagram.jpg?v=5e330828098037dd')))));
      const wiringPortsText = isOntBe6500c
        ? 'LAN 1/2/3 (ONT BE6500C) ➔ LAN 1 (AP BE6500C)'
        : (isBe12k
          ? 'LAN 1 (BE12000Z) ➔ LAN (BE15000Z)'
          : (isHv2Sap ? 'LAN 1 (ONT AX3000HV2) ➔ LAN 1 (AP AX3000S)' : 'LAN 1 (Chính) ➔ LAN 1 (Phụ)'));

      const guideStepsHtml = isPracticeMode
        ? ''
        : `
        <div class="mesh-spec-sec highlight" style="border-color:#10b981;background:rgba(16,185,129,0.08);">
          <div class="mesh-spec-sec-head" style="color:#34d399;">🔌 3. Đấu Nối Cáp Mạng (Backhaul LAN-LAN)</div>
          <div class="mesh-spec-row">
            <span class="mesh-spec-key">Công cụ nối cáp:</span>
            <span class="mesh-spec-val">Nối Cáp Mạng (CAT.6A)</span>
          </div>
          <div class="mesh-spec-row">
            <span class="mesh-spec-key">Đấu nối cổng:</span>
            <span class="mesh-spec-val active-tag" style="color:#34d399;">${wiringPortsText}</span>
          </div>
        </div>

        <div class="mesh-spec-sec">
          <div class="mesh-spec-sec-head" style="color:#cbd5e1;">🗺️ 4. Kiểm Tra Topology & Nộp Bài</div>
          <div class="mesh-spec-row">
            <span class="mesh-spec-key">Xác nhận:</span>
            <span class="mesh-spec-val">Trang Topology hiển thị Agent kết nối</span>
          </div>
        </div>`;

      body.innerHTML = `
        <div style="text-align:center;margin-bottom:4px;background:#0b1120;border-radius:6px;padding:4px;border:1px solid #334155;">
          <img src="${diagramSrc}" alt="Sơ đồ Bài 7" style="max-width:100%;height:auto;border-radius:4px;cursor:pointer;display:block;margin:0 auto;box-shadow:0 2px 8px rgba(0,0,0,0.4);" onclick="if(window.parent&&typeof window.parent._ftcMoXemAnh==='function'){window.parent._ftcMoXemAnh(this.src);}else if(typeof window._ftcMoXemAnh==='function'){window._ftcMoXemAnh(this.src);}" title="Nhấp vào để phóng to toàn màn hình">
          <div style="font-size:10px;color:#94a3b8;margin-top:3px;cursor:pointer;" onclick="if(window.parent&&typeof window.parent._ftcMoXemAnh==='function'){window.parent._ftcMoXemAnh('${diagramSrc}');}else if(typeof window._ftcMoXemAnh==='function'){window._ftcMoXemAnh('${diagramSrc}');}">
            🔍 <i>Nhấp ảnh để phóng to toàn màn hình</i>
          </div>
        </div>
        <div class="mesh-spec-sec highlight">
          <div class="mesh-spec-sec-head">🖥️ 1. Thiết Bị 1: ${dev1Name}</div>
          <div class="mesh-spec-row">
            <span class="mesh-spec-key">Chế độ Mesh:</span>
            <span class="mesh-spec-val active-tag">${isPracticeMode ? 'Controller' : dev1RoleText}</span>
          </div>
          ${wanConnRow}
          <div class="mesh-spec-row">
            <span class="mesh-spec-key">PPPoE User:</span>
            <span class="mesh-spec-val copyable" onclick="copySpecText('${pppoeUserVal}')" title="Click sao chép">${pppoeUserVal} 📋</span>
          </div>
          <div class="mesh-spec-row">
            <span class="mesh-spec-key">PPPoE Pass:</span>
            <span class="mesh-spec-val copyable" onclick="copySpecText('${pppoePassVal}')" title="Click sao chép">${pppoePassVal} 📋</span>
          </div>
          ${wifiSepText}
          <div class="mesh-spec-row">
            <span class="mesh-spec-key">Wi-Fi SSID:</span>
            <span class="mesh-spec-val copyable" onclick="copySpecText('FPT Telecom')" title="Click sao chép">FPT Telecom 📋</span>
          </div>
          <div class="mesh-spec-row">
            <span class="mesh-spec-key">Mật khẩu Wi-Fi:</span>
            <span class="mesh-spec-val copyable" onclick="copySpecText('${wifiPassVal}')" title="Click sao chép">${wifiPassVal} 📋</span>
          </div>
        </div>

        <div class="mesh-spec-sec">
          <div class="mesh-spec-sec-head">📡 2. Thiết Bị 2: ${dev2Name}</div>
          <div class="mesh-spec-row">
            <span class="mesh-spec-key">Chế độ Mesh:</span>
            <span class="mesh-spec-val">${isPracticeMode ? 'Agent' : dev2RoleText}</span>
          </div>
        </div>
        ${guideStepsHtml}
      `;

      if (!window._isEmbeddedPortalLesson && scKey === 'blank') {
        closeMeshConfigSpecCard();
      } else if (window._isEmbeddedPortalLesson) {
        if (!isPracticeMode && window.innerWidth >= 768 && window.innerHeight > 500) {
          openMeshConfigSpecCard();
        } else {
          closeMeshConfigSpecCard();
        }
      }
      initMeshSpecDraggable();
    }

    function isAnyMeshDeviceWindowOpen() {
      const w1 = document.getElementById('cisco-device-window');
      const w2 = document.getElementById('cisco-device-window-2');
      const open1 = Boolean(w1 && w1.style && w1.style.display === 'flex' && (!w1.classList || !w1.classList.contains('minimized')));
      const open2 = Boolean(w2 && w2.style && w2.style.display === 'flex' && (!w2.classList || !w2.classList.contains('minimized')));
      return open1 || open2;
    }

    function syncMeshWindowSpecUiState() {
      const card = document.getElementById('mesh-config-spec-card');
      const pill = document.getElementById('mesh-config-spec-pill');
      const hasWin = isAnyMeshDeviceWindowOpen();
      if (document.body && document.body.classList) {
        document.body.classList.toggle('mesh-device-window-open', hasWin);
      }
      if (card && !hasWin) {
        card.style.zIndex = '';
      }
      if (pill && window._isEmbeddedPortalLesson) {
        const cardHidden = !card || card.style.display === 'none' || (card.classList && card.classList.contains('minimized'));
        pill.style.display = (cardHidden && !hasWin) ? 'inline-flex' : 'none';
      }
    }
    window.syncMeshWindowSpecUiState = syncMeshWindowSpecUiState;

    function toggleMeshConfigSpecCard(e) {
      if (e) e.stopPropagation();
      const card = document.getElementById('mesh-config-spec-card');
      if (!card) return;
      const isHidden = (card.style.display === 'none' || (card.classList && card.classList.contains('minimized')));
      if (isHidden) {
        openMeshConfigSpecCard();
      } else {
        closeMeshConfigSpecCard();
      }
    }

    function openMeshConfigSpecCard(e) {
      if (e) e.stopPropagation();
      const card = document.getElementById('mesh-config-spec-card');
      const pill = document.getElementById('mesh-config-spec-pill');
      if (card) {
        if (window.innerWidth <= 900 || window.innerHeight <= 500) {
          card.style.left = '';
          card.style.top = '';
          card.style.right = '';
          card.style.bottom = '';
        }
        card.style.zIndex = isAnyMeshDeviceWindowOpen() ? '520' : '';
        card.style.display = 'flex';
        if (card.classList) card.classList.remove('minimized');
      }
      if (pill) pill.style.display = 'none';
    }

    function closeMeshConfigSpecCard(e) {
      if (e) e.stopPropagation();
      const card = document.getElementById('mesh-config-spec-card');
      const pill = document.getElementById('mesh-config-spec-pill');
      if (card) {
        card.style.display = 'none';
        card.style.zIndex = '';
        if (card.classList) card.classList.add('minimized');
      }
      if (pill && window._isEmbeddedPortalLesson) {
        pill.style.display = isAnyMeshDeviceWindowOpen() ? 'none' : 'inline-flex';
      }
    }

    function copySpecText(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        if (typeof showToast === 'function') {
          showToast('📋 Đã sao chép: ' + text, 1500);
        }
      } catch (_) {}
    }

    function initMeshSpecDraggable() {
      const card = document.getElementById('mesh-config-spec-card');
      const handle = document.getElementById('mesh-spec-drag-handle');
      if (!card || !handle || handle._hasDragInit) return;
      handle._hasDragInit = true;
      let isDragging = false, startX = 0, startY = 0, origLeft = 0, origTop = 0;

      function getPoint(e) {
        if (e.touches && e.touches[0]) return e.touches[0];
        return e;
      }

      function beginDrag(e) {
        if (e.target.closest('button')) return;
        if (window.innerWidth <= 900 || window.innerHeight <= 500) return;
        const pt = getPoint(e);
        if (!pt) return;
        isDragging = true;
        startX = pt.clientX;
        startY = pt.clientY;
        const rect = card.getBoundingClientRect();
        origLeft = rect.left;
        origTop = rect.top;
        card.style.right = 'auto';
        card.style.bottom = 'auto';
        card.style.left = origLeft + 'px';
        card.style.top = origTop + 'px';
        if (e.cancelable) e.preventDefault();
      }

      function moveDrag(e) {
        if (!isDragging) return;
        const pt = getPoint(e);
        if (!pt) return;
        const dx = pt.clientX - startX;
        const dy = pt.clientY - startY;
        card.style.left = Math.max(10, Math.min(window.innerWidth - card.offsetWidth - 10, origLeft + dx)) + 'px';
        card.style.top = Math.max(10, Math.min(window.innerHeight - card.offsetHeight - 10, origTop + dy)) + 'px';
        if (e.cancelable) e.preventDefault();
      }

      function endDrag() {
        isDragging = false;
        document.removeEventListener('mousemove', moveDrag);
        document.removeEventListener('mouseup', endDrag);
        document.removeEventListener('touchmove', moveDrag);
        document.removeEventListener('touchend', endDrag);
        document.removeEventListener('touchcancel', endDrag);
      }

      function startPointerOrTouchDrag(e) {
        beginDrag(e);
        if (!isDragging) return;
        document.addEventListener('mousemove', moveDrag);
        document.addEventListener('mouseup', endDrag);
        document.addEventListener('touchmove', moveDrag, { passive: false });
        document.addEventListener('touchend', endDrag);
        document.addEventListener('touchcancel', endDrag);
      }

      handle.addEventListener('mousedown', startPointerOrTouchDrag);
      handle.addEventListener('touchstart', startPointerOrTouchDrag, { passive: false });
    }

    window.toggleMeshConfigSpecCard = toggleMeshConfigSpecCard;
    window.openMeshConfigSpecCard = openMeshConfigSpecCard;
    window.closeMeshConfigSpecCard = closeMeshConfigSpecCard;
    window.copySpecText = copySpecText;
    window.renderMeshConfigSpecCard = renderMeshConfigSpecCard;

    (function installMobileVisualViewportKeyboardGuard() {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      let _inputFocusedHint = false;
      let _lastLayoutWidth = 0;
      let _baselineTopH = 0;
      let _baselineSelfH = 0;
      let _baselineFrameOffset = 0;
      function resetViewportBaselines() {
        _lastLayoutWidth = 0;
        _baselineTopH = 0;
        _baselineSelfH = 0;
        _baselineFrameOffset = 0;
      }
      function syncVisualViewportHeight(focusedHint) {
        if (typeof focusedHint === 'boolean') {
          _inputFocusedHint = focusedHint;
        }
        const root = document.documentElement;
        if (!root) return;
        const selfInnerW = window.innerWidth || 0;
        const selfInnerH = window.innerHeight || 0;
        const isTouchTablet = Boolean(
          (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 && selfInnerW <= 1366) ||
          (root.classList && root.classList.contains('tablet-device-mode'))
        );
        const isCompact = (selfInnerW <= 900 || selfInnerH <= 500 || isTouchTablet || (root.classList && root.classList.contains('mobile-device-mode')));
        if (!isCompact) {
          root.style.removeProperty('--mesh-vv-height');
          resetViewportBaselines();
          if (document.body && document.body.classList) document.body.classList.remove('mesh-kb-open');
          return;
        }
        if (selfInnerW && selfInnerW !== _lastLayoutWidth) {
          resetViewportBaselines();
          _lastLayoutWidth = selfInnerW;
        }

        let topWin = null;
        let hasTopVv = false;
        try {
          if (window.top && window.top !== window && typeof window.top.innerHeight === 'number') {
            topWin = window.top;
            hasTopVv = Boolean(topWin.visualViewport && typeof topWin.visualViewport.height === 'number');
          }
        } catch (_) {
          topWin = null;
        }

        let vvDrop = 0;
        let usableH = selfInnerH;
        if (topWin && hasTopVv) {
          const topInnerH = topWin.innerHeight || selfInnerH;
          const topVvH = topWin.visualViewport.height;
          const frameOffset = Math.max(0, Math.round(topInnerH - selfInnerH));
          if (!_baselineTopH || (!_inputFocusedHint && topInnerH > _baselineTopH)) {
            _baselineTopH = topInnerH;
          }
          if (!_inputFocusedHint || !_baselineFrameOffset) {
            _baselineFrameOffset = frameOffset;
          }
          vvDrop = Math.max(0, Math.round(_baselineTopH - topVvH));
          if (!_inputFocusedHint && vvDrop <= 20) {
            _baselineTopH = Math.max(_baselineTopH, topInnerH);
            _baselineFrameOffset = frameOffset;
          }
          usableH = vvDrop > 20
            ? Math.round(topVvH - _baselineFrameOffset)
            : selfInnerH;
        } else {
          const selfVvH = (window.visualViewport && typeof window.visualViewport.height === 'number')
            ? window.visualViewport.height
            : selfInnerH;
          if (!_baselineSelfH || (!_inputFocusedHint && selfInnerH > _baselineSelfH)) {
            _baselineSelfH = selfInnerH;
          }
          vvDrop = Math.max(0, Math.round(_baselineSelfH - selfVvH));
          usableH = Math.round(selfVvH);
        }

        const h = Math.max(240, usableH || selfInnerH);
        root.style.setProperty('--mesh-vv-height', h + 'px');
        const kbOpen = Boolean(vvDrop > 120 || (_inputFocusedHint && vvDrop > 40));
        if (document.body && document.body.classList) {
          document.body.classList.toggle('mesh-kb-open', kbOpen);
        }
      }
      window.__syncMeshMobileKeyboardState = syncVisualViewportHeight;
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', () => syncVisualViewportHeight());
        window.visualViewport.addEventListener('scroll', () => syncVisualViewportHeight());
      }
      try {
        if (window.top && window.top !== window && window.top.visualViewport) {
          window.top.visualViewport.addEventListener('resize', () => syncVisualViewportHeight());
        }
      } catch (_) {}
      window.addEventListener('orientationchange', function () {
        resetViewportBaselines();
        setTimeout(() => syncVisualViewportHeight(), 80);
      });
      document.addEventListener('focusin', function (ev) {
        const target = ev && ev.target;
        if (!target || !target.closest) return;
        const win = target.closest('.cisco-dev-window');
        if (!win) return;
        if (/^(INPUT|TEXTAREA|SELECT)$/i.test(target.tagName) || target.isContentEditable) {
          syncVisualViewportHeight(true);
          setTimeout(function () {
            try {
              target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            } catch (_) {}
          }, 120);
        }
      }, true);
      document.addEventListener('focusout', function () {
        setTimeout(() => syncVisualViewportHeight(false), 100);
      }, true);
    })();

    document.addEventListener('DOMContentLoaded', function () {
      if (window._isEmbeddedPortalLesson) {
        try { renderMeshConfigSpecCard(); } catch (err) { console.error('[MeshLab] renderMeshConfigSpecCard failed:', err); }
      }
    });

    checkAccessAndInit();
