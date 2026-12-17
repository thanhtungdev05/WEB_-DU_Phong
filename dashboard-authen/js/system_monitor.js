/**
 * FTC Virtual Devices — System Resource Usage Monitor Widget
 * Giám sát trực quan dung lượng Neon DB và trạng thái Web Server Render.
 */
(function () {
    'use strict';

    async function fetchSystemUsageData() {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 15_000);
        try {
            const response = await fetch('/api/system/usage', {
                headers: { 'Accept': 'application/json' },
                cache: 'no-store',
                credentials: 'same-origin',
                signal: controller.signal,
            });
            if (!response.ok) {
                console.warn(`System usage request failed with HTTP ${response.status}.`);
                return null;
            }
            const result = await response.json();
            return result?.data || null;
        } catch (e) {
            console.debug('System usage fetch failed:', e);
            return null;
        } finally {
            window.clearTimeout(timeoutId);
        }
    }

    function formatBytes(bytes) {
        const value = Number(bytes) || 0;
        if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
        if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(0)} MB`;
        if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
        return `${Math.round(value)} B`;
    }

    function system_usage_status_js(pct) {
        if (pct >= 92) return 'CRITICAL';
        if (pct >= 80) return 'WARNING';
        return 'OK';
    }

    function updateProgress(element, percent, status = 'OK') {
        if (!element) return;
        const normalized = Number.isFinite(Number(percent)) ? Number(percent) : 0;
        element.style.width = normalized > 0 ? `${Math.min(100, Math.max(2, normalized))}%` : '0';
        element.className = 'system-progress-fill' +
            (status === 'CRITICAL' ? ' is-critical' : status === 'WARNING' ? ' is-warning' : '');
    }

    function updateSystemUsageUI(data) {
        if (!data || !data.storage) return;

        const storage = data.storage;
        const isFallback = data.activeTier === 'fallback';
        const usagePct = storage.usagePercent == null ? null : Number(storage.usagePercent);
        const sizeMb = storage.databaseSizeMb || 0;
        const parsedLimitMb = Number(storage.neonLimitMb);
        const limitMb = Number.isFinite(parsedLimitMb) && parsedLimitMb > 0 ? parsedLimitMb : null;
        const status = storage.status || 'OK';
        const neonActualMb = storage.neonActualMb != null ? Number(storage.neonActualMb) : null;

        // Summary Trigger
        const dot = document.getElementById('systemStatusDot');
        const label = document.getElementById('systemUsageTier');
        const tierBadge = document.getElementById('systemTierBadge');

        // Ưu tiên hiển thị số thực từ Neon Console nếu có
        const displayMb = neonActualMb != null ? neonActualMb : sizeMb;
        const displayPct = neonActualMb != null && limitMb != null
            ? Math.round((neonActualMb / limitMb) * 1000) / 10
            : usagePct;
        const displayStatus = displayPct == null
            ? 'UNKNOWN'
            : (neonActualMb != null ? system_usage_status_js(displayPct) : status);

        if (dot) {
            dot.className = 'system-status-indicator' +
                (displayStatus === 'CRITICAL' ? ' is-critical' : displayStatus === 'WARNING' ? ' is-warning' : '');
        }

        if (label) {
            const tierName = isFallback ? 'Dự phòng' : 'Chính';
            label.textContent = displayPct == null
                ? `DB ${tierName}: ${displayMb} MB`
                : `DB ${tierName}: ${displayMb} MB (${displayPct}%)`;
        }

        if (tierBadge) {
            tierBadge.textContent = isFallback ? 'Fallback đang hoạt động' : 'Primary đang hoạt động';
            tierBadge.className = 'system-tier-badge' + (isFallback ? ' is-fallback' : '');
        }

        // Popover detail
        const storageText = document.getElementById('systemStorageText');
        const storageProgress = document.getElementById('systemStorageProgress');
        const sessionCount = document.getElementById('systemSessionCount');
        const expiredSessionCount = document.getElementById('systemExpiredSessionCount');
        const dbConnections = document.getElementById('systemDbConnections');
        const dbConnectionsProgress = document.getElementById('systemDbConnectionsProgress');
        const renderBandwidth = document.getElementById('systemRenderBandwidth');
        const renderCpu = document.getElementById('systemRenderCpu');
        const renderMemory = document.getElementById('systemRenderMemory');
        const computeText = document.getElementById('systemComputeText');

        // Storage
        if (storageText) {
            if (limitMb != null && displayPct != null) {
                storageText.textContent = `${displayMb} MB / ${limitMb} MB (${displayPct}%)`;
            } else {
                storageText.textContent = `${displayMb} MB`;
            }
        }

        updateProgress(storageProgress, displayPct, displayStatus);

        if (sessionCount && data.sessions) {
            sessionCount.textContent = `PHP: ${data.sessions.phpSessions || 0} • Django: ${data.sessions.djangoSessions || 0}`;
        }
        if (expiredSessionCount && data.sessions) {
            const expired = Number(data.sessions.php?.expired || 0) + Number(data.sessions.django?.expired || 0);
            expiredSessionCount.textContent = `${expired} phiên hết hạn chờ dọn`;
            expiredSessionCount.hidden = expired === 0;
        }

        const connection = data.database?.connections;
        if (dbConnections) {
            dbConnections.textContent = connection?.limit
                ? `${connection.current || 0} / ${connection.limit} (${connection.usagePercent || 0}%)`
                : 'Không lấy được giới hạn';
        }
        updateProgress(dbConnectionsProgress, connection?.usagePercent, connection?.status);

        const dbTransferRow = document.getElementById('systemDbTransferRow');
        const dbTransferText = document.getElementById('systemDbTransferText');
        const netTransfer = data.database?.networkTransfer;
        if (dbTransferRow && dbTransferText) {
            if (netTransfer?.available && netTransfer.bytes > 0) {
                dbTransferText.textContent = netTransfer.limitMb
                    ? `${Math.round(Number(netTransfer.mb) || 0)} / ${netTransfer.limitMb} MB (${netTransfer.usagePercent || 0}%)`
                    : formatBytes(netTransfer.bytes);
                dbTransferRow.hidden = false;
            } else {
                dbTransferRow.hidden = true;
            }
        }

        // Render bandwidth + period
        const render = data.render || {};
        const bandwidth = render.bandwidth || {};
        if (renderBandwidth) {
            if (!render.configured) {
                renderBandwidth.textContent = '--';
            } else if (!bandwidth.available) {
                renderBandwidth.textContent = 'Không lấy được';
            } else {
                renderBandwidth.textContent = `${bandwidth.usedGb || 0} GB`;
            }
        }

        if (renderCpu) {
            renderCpu.textContent = render.cpu?.available
                ? `${render.cpu.usagePercent || 0}% / ${render.cpu.peakPercent || 0}%`
                : '-- / --';
        }
        if (renderMemory) {
            renderMemory.textContent = render.memory?.available
                ? `${formatBytes(render.memory.currentBytes)} / ${formatBytes(render.memory.limitBytes)} (${render.memory.usagePercent || 0}%)`
                : '-- / --';
        }

        // Neon Compute hours
        const computeHours = data.computeHours || {};
        if (computeText) {
            if (computeHours.used != null) {
                if (computeHours.limit != null && Number(computeHours.limit) > 0) {
                    const pct = Math.round((computeHours.used / computeHours.limit) * 1000) / 10;
                    computeText.textContent = `${computeHours.used} / ${computeHours.limit} h (${pct}%)`;
                } else {
                    computeText.textContent = `${computeHours.used} h`;
                }
            } else {
                computeText.textContent = '--';
            }
        }
    }

    function setSystemUsageUnavailable() {
        const label = document.getElementById('systemUsageTier');
        const tierBadge = document.getElementById('systemTierBadge');
        const progress = document.getElementById('systemStorageProgress');
        if (label) label.textContent = 'DB: Không lấy được trạng thái';
        if (tierBadge) {
            tierBadge.textContent = 'Không xác định';
            tierBadge.className = 'system-tier-badge';
        }
        if (progress) progress.style.width = '0';
    }

    function initSystemUsageMonitor() {
        const widget = document.getElementById('systemUsageWidget');
        const trigger = document.getElementById('systemUsageTrigger');
        const popover = document.getElementById('systemUsagePopover');
        const refreshBtn = document.getElementById('systemRefreshUsageBtn');
        const cleanupBtn = document.getElementById('systemCleanupBtn');

        if (!trigger || !popover) return;
        if (window.__ftcCanManageDatabase === false) {
            if (widget) widget.hidden = true;
            return;
        }

        let dataLoaded = false;
        let autoRefreshTimer = null;
        let inFlightLoad = null;
        let initialLoadScheduled = false;

        async function loadData(force = false) {
            if (window.__ftcCanManageDatabase === false) return null;
            if (inFlightLoad) return inFlightLoad;
            inFlightLoad = (async () => {
                const data = await fetchSystemUsageData();
                if (data) {
                    updateSystemUsageUI(data);
                    dataLoaded = true;
                } else if (!dataLoaded || force) {
                    setSystemUsageUnavailable();
                }
                return data;
            })().finally(() => {
                inFlightLoad = null;
            });
            return inFlightLoad;
        }

        function startAutoRefresh() {
            if (autoRefreshTimer) return;
            autoRefreshTimer = setInterval(() => {
                if (document.visibilityState === 'visible' && !popover.hasAttribute('hidden')) {
                    loadData();
                }
            }, 5 * 60 * 1000);
        }

        // Wait until the primary dashboard bootstrap finishes before populating
        // the header resource badge so single-worker local servers and slow
        // upstream provider checks never block critical dashboard data.
        const triggerInitialUsageLoad = () => {
            if (window.__ftcCanManageDatabase === false) {
                if (widget) widget.hidden = true;
                return;
            }
            if (widget) widget.hidden = false;
            if (initialLoadScheduled || dataLoaded || inFlightLoad) return;
            initialLoadScheduled = true;
            void loadData();
        };
        if (window.__ftcDashboardInitialReady) {
            triggerInitialUsageLoad();
        } else {
            const fallbackTimer = window.setTimeout(triggerInitialUsageLoad, 2500);
            window.addEventListener('ftc:dashboard-initial-ready', () => {
                window.clearTimeout(fallbackTimer);
                triggerInitialUsageLoad();
            }, { once: true });
        }
        window.addEventListener('ftc:rbac-ready', (ev) => {
            const allowed = Boolean(ev?.detail?.manageDatabase);
            window.__ftcCanManageDatabase = allowed;
            if (widget) widget.hidden = !allowed;
            if (allowed) {
                triggerInitialUsageLoad();
            } else {
                popover.setAttribute('hidden', '');
                if (autoRefreshTimer) {
                    clearInterval(autoRefreshTimer);
                    autoRefreshTimer = null;
                }
            }
        });

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const isHidden = popover.hasAttribute('hidden');
            if (isHidden) {
                popover.removeAttribute('hidden');
                trigger.setAttribute('aria-expanded', 'true');
                if (!dataLoaded) {
                    triggerInitialUsageLoad();
                }
                startAutoRefresh();
            } else {
                popover.setAttribute('hidden', '');
                trigger.setAttribute('aria-expanded', 'false');
            }
        });

        // Close popover when clicking outside
        document.addEventListener('click', (e) => {
            if (!popover.contains(e.target) && !trigger.contains(e.target)) {
                popover.setAttribute('hidden', '');
                trigger.setAttribute('aria-expanded', 'false');
            }
        });

        // Close on Escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !popover.hasAttribute('hidden')) {
                popover.setAttribute('hidden', '');
                trigger.setAttribute('aria-expanded', 'false');
            }
        });

        // Refresh button — preserve embedded SVG icon instead of clobbering innerHTML via textContent.
        const refreshOriginalHtml = refreshBtn ? refreshBtn.innerHTML : '';
        refreshBtn?.addEventListener('click', async () => {
            refreshBtn.disabled = true;
            refreshBtn.textContent = 'Đang tải...';
            try {
                await loadData(true);
                if (typeof window.showToast === 'function') {
                    window.showToast('Thông số tài nguyên đã được cập nhật.', 'success');
                }
            } finally {
                refreshBtn.disabled = false;
                if (refreshOriginalHtml) {
                    refreshBtn.innerHTML = refreshOriginalHtml;
                } else {
                    refreshBtn.textContent = 'Làm mới';
                }
            }
        });

        // Cleanup button
        cleanupBtn?.addEventListener('click', async () => {
            if (!confirm('Bạn có chắc chắn muốn dọn dẹp các session và log hết hạn ngay bây giờ?')) return;
            cleanupBtn.disabled = true;
            cleanupBtn.textContent = 'Đang dọn...';
            try {
                const resp = await fetch('/api/system/cleanup', {
                    method: 'POST',
                    headers: { 'Accept': 'application/json' },
                });
                const result = await resp.json();
                if (resp.ok && result?.data?.success) {
                    if (typeof window.showToast === 'function') {
                        window.showToast('Đã dọn dẹp thành công các session hết hạn!', 'success');
                    }
                    await loadData(true);
                } else {
                    if (typeof window.showToast === 'function') {
                        window.showToast('Không thể thực hiện dọn dẹp lúc này.', 'error');
                    }
                }
            } catch (e) {
                if (typeof window.showToast === 'function') {
                    window.showToast('Lỗi khi gửi yêu cầu dọn dẹp.', 'error');
                }
            } finally {
                cleanupBtn.disabled = false;
                cleanupBtn.textContent = 'Dọn session';
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSystemUsageMonitor);
    } else {
        initSystemUsageMonitor();
    }
})();
