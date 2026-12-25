(() => {
    const ROOT_ID = 'ftc-dev-role-preview-widget';
    const STORAGE_COLLAPSED_KEY = 'ftc_dev_preview_collapsed_v1';

    function clearDashboardCaches() {
        try {
            const keysToRemove = [];
            for (let i = 0; i < window.localStorage.length; i += 1) {
                const k = window.localStorage.key(i);
                if (k && (k.startsWith('ftc-dashboard') || k.startsWith('ftc_dashboard'))) {
                    keysToRemove.push(k);
                }
            }
            keysToRemove.forEach((k) => window.localStorage.removeItem(k));
        } catch (_err) {
            // ignore storage failures
        }
        try {
            const sKeys = [];
            for (let i = 0; i < window.sessionStorage.length; i += 1) {
                const k = window.sessionStorage.key(i);
                if (k && (k.startsWith('ftc-dashboard') || k.startsWith('ftc_dashboard'))) {
                    sKeys.push(k);
                }
            }
            sKeys.forEach((k) => window.sessionStorage.removeItem(k));
        } catch (_err) {
            // ignore storage failures
        }
    }

    async function apiJson(url, options = {}) {
        const resp = await fetch(url, {
            credentials: 'include',
            cache: 'no-store',
            ...options,
            headers: {
                'Accept': 'application/json',
                ...(options.body ? { 'Content-Type': 'application/json' } : {}),
                ...(options.headers || {}),
            },
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
            const msg = data?.error?.message || data?.message || `HTTP ${resp.status}`;
            throw new Error(msg);
        }
        return data;
    }

    function escapeHtml(text) {
        return String(text ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function injectStyles() {
        if (document.getElementById('ftc-dev-role-preview-styles')) return;
        const style = document.createElement('style');
        style.id = 'ftc-dev-role-preview-styles';
        style.textContent = `
#${ROOT_ID} {
    position: fixed;
    right: 14px;
    bottom: 14px;
    z-index: 99990;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 12px;
    color: #e2e8f0;
}
#${ROOT_ID} .drp-pill {
    display: flex;
    align-items: center;
    gap: 8px;
    background: rgba(15, 23, 42, 0.94);
    border: 1px solid rgba(56, 189, 248, 0.45);
    border-radius: 999px;
    padding: 6px 12px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    cursor: pointer;
    backdrop-filter: blur(8px);
}
#${ROOT_ID} .drp-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #38bdf8;
    flex-shrink: 0;
}
#${ROOT_ID} .drp-panel {
    width: 340px;
    max-width: calc(100vw - 28px);
    background: rgba(15, 23, 42, 0.97);
    border: 1px solid rgba(56, 189, 248, 0.45);
    border-radius: 12px;
    padding: 12px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
    backdrop-filter: blur(10px);
}
#${ROOT_ID} .drp-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
}
#${ROOT_ID} .drp-title {
    font-weight: 700;
    font-size: 12px;
    color: #38bdf8;
    letter-spacing: 0.02em;
    display: flex;
    align-items: center;
    gap: 6px;
}
#${ROOT_ID} .drp-btn-icon {
    background: transparent;
    border: 1px solid rgba(148, 163, 184, 0.3);
    color: #cbd5e1;
    border-radius: 6px;
    padding: 3px 8px;
    cursor: pointer;
    font-size: 11px;
}
#${ROOT_ID} .drp-btn-icon:hover {
    background: rgba(148, 163, 184, 0.16);
}
#${ROOT_ID} .drp-label {
    display: block;
    font-size: 11px;
    color: #94a3b8;
    margin-bottom: 4px;
}
#${ROOT_ID} .drp-select, #${ROOT_ID} .drp-input {
    width: 100%;
    box-sizing: border-box;
    background-color: #0f172a !important;
    background-image: none !important;
    color: #f8fafc !important;
    -webkit-text-fill-color: #f8fafc !important;
    border: 1px solid rgba(148, 163, 184, 0.45) !important;
    border-radius: 6px;
    padding: 6px 8px;
    font-size: 12px;
    color-scheme: dark;
}
#${ROOT_ID} .drp-select option {
    background-color: #0f172a;
    color: #f8fafc;
}
#${ROOT_ID} .drp-scope-badge {
    margin-top: 8px;
    padding: 6px 8px;
    border-radius: 6px;
    background: rgba(56, 189, 248, 0.12);
    border: 1px solid rgba(56, 189, 248, 0.25);
    color: #bae6fd;
    font-size: 11px;
    line-height: 1.4;
}
#${ROOT_ID} .drp-branch-box {
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid rgba(148, 163, 184, 0.2);
}
#${ROOT_ID} .drp-selected-summary {
    margin-top: 6px;
    font-size: 11px;
    color: #cbd5e1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
}
#${ROOT_ID} .drp-unit-list {
    max-height: 165px;
    overflow-y: auto;
    border: 1px solid rgba(148, 163, 184, 0.25);
    border-radius: 6px;
    padding: 4px 6px;
    background: #020617;
    margin-top: 6px;
}
#${ROOT_ID} .drp-unit-item {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 2px;
    font-size: 11px;
    cursor: pointer;
}
#${ROOT_ID} .drp-unit-item:hover {
    background: rgba(56, 189, 248, 0.08);
}
#${ROOT_ID} .drp-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
}
#${ROOT_ID} .drp-btn-primary {
    flex: 1;
    background: #0284c7;
    color: #fff;
    border: none;
    border-radius: 6px;
    padding: 6px 10px;
    font-weight: 600;
    font-size: 12px;
    cursor: pointer;
}
#${ROOT_ID} .drp-btn-primary:hover {
    background: #0369a1;
}
#${ROOT_ID} .drp-btn-primary:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}
#${ROOT_ID} .drp-status {
    margin-top: 6px;
    font-size: 11px;
    color: #fca5a5;
}
`;
        document.head.appendChild(style);
    }

    async function init() {
        let sessionData;
        try {
            sessionData = await apiJson('/api/index.php/auth/session');
        } catch (_err) {
            return;
        }
        const user = sessionData?.user || null;
        if (!user || !user.dev_preview_available) {
            return;
        }

        let optionsData;
        try {
            const payload = await apiJson('/api/index.php/dev/preview-options');
            optionsData = payload?.data || null;
        } catch (_err) {
            return;
        }
        if (!optionsData || !Array.isArray(optionsData.roles)) {
            return;
        }

        injectStyles();
        let host = document.getElementById(ROOT_ID);
        if (!host) {
            host = document.createElement('div');
            host.id = ROOT_ID;
            document.body.appendChild(host);
        }

        const state = {
            collapsed: window.localStorage.getItem(STORAGE_COLLAPSED_KEY) === '1',
            roles: optionsData.roles || [],
            units: Array.isArray(optionsData.units) ? optionsData.units : [],
            selectedRole: String(optionsData.current_role || user.role || 'SUPER_ADMIN'),
            selectedUnitIds: new Set((optionsData.current_scope?.unit_ids || []).map(String)),
            activeLabel: optionsData.current_scope?.label || user.scope_summary?.label || '',
            unitFilter: '',
            busy: false,
            error: '',
        };

        async function applyPreview(roleCode, unitIds = []) {
            state.busy = true;
            state.error = '';
            if (roleCode === 'ADMIN_BRANCH') {
                window.localStorage.setItem(STORAGE_COLLAPSED_KEY, '0');
            }
            render();
            try {
                const body = roleCode === 'ADMIN_BRANCH' && Array.isArray(unitIds) && unitIds.length > 0
                    ? { role: roleCode, unit_ids: unitIds }
                    : { role: roleCode };
                await apiJson('/api/index.php/dev/preview-role', {
                    method: 'POST',
                    body: JSON.stringify(body),
                });
                clearDashboardCaches();
                window.location.reload();
            } catch (err) {
                state.busy = false;
                state.error = err?.message || 'Không thể chuyển role preview.';
                render();
            }
        }

        function getFilteredUnits() {
            const q = state.unitFilter.trim().toLowerCase();
            if (!q) return state.units;
            return state.units.filter((u) => {
                const hay = `${u.unit_code || ''} ${u.unit_name || ''}`.toLowerCase();
                return hay.includes(q);
            });
        }

        function updateSelectedCounterDom() {
            const summaryEl = host.querySelector('#drp-selected-summary-text');
            if (!summaryEl) return;
            const selectedCodes = state.units
                .filter((u) => state.selectedUnitIds.has(String(u.unit_id)))
                .map((u) => u.unit_code);
            if (selectedCodes.length === 0) {
                summaryEl.textContent = 'Chưa chọn chi nhánh nào';
            } else {
                const head = selectedCodes.slice(0, 3).join(', ');
                const extra = selectedCodes.length > 3 ? ` (+${selectedCodes.length - 3})` : '';
                summaryEl.textContent = `Đã chọn ${selectedCodes.length}: ${head}${extra}`;
            }
        }

        function render() {
            const currentRoleObj = state.roles.find((r) => r.role_code === state.selectedRole) || state.roles[0];
            if (state.collapsed) {
                host.innerHTML = `
                    <button type="button" class="drp-pill" id="drp-expand-btn" title="Mở bộ chuyển Role xem thử (Local Preview)">
                        <span class="drp-dot"></span>
                        <span><strong>Preview:</strong> ${escapeHtml(currentRoleObj?.role_name || state.selectedRole)}</span>
                    </button>
                `;
                host.querySelector('#drp-expand-btn')?.addEventListener('click', () => {
                    state.collapsed = false;
                    window.localStorage.setItem(STORAGE_COLLAPSED_KEY, '0');
                    render();
                });
                return;
            }

            const roleOptionsHtml = state.roles.map((r) => {
                const selected = r.role_code === state.selectedRole ? 'selected' : '';
                return `<option value="${escapeHtml(r.role_code)}" ${selected}>${escapeHtml(r.role_name)} (${escapeHtml(r.role_code)})</option>`;
            }).join('');

            const isBranch = state.selectedRole === 'ADMIN_BRANCH';
            let branchPickerHtml = '';
            if (isBranch) {
                const filteredUnits = getFilteredUnits();
                const sortedUnits = filteredUnits.slice().sort((a, b) => {
                    const aSel = state.selectedUnitIds.has(String(a.unit_id)) ? 0 : 1;
                    const bSel = state.selectedUnitIds.has(String(b.unit_id)) ? 0 : 1;
                    if (aSel !== bSel) return aSel - bSel;
                    return String(a.unit_code || '').localeCompare(String(b.unit_code || ''));
                });
                const unitItemsHtml = sortedUnits.map((u) => {
                    const uid = String(u.unit_id);
                    const checked = state.selectedUnitIds.has(uid) ? 'checked' : '';
                    return `
                        <label class="drp-unit-item">
                            <input type="checkbox" class="drp-unit-cb" value="${escapeHtml(uid)}" ${checked}>
                            <span><strong>${escapeHtml(u.unit_code)}</strong> — ${escapeHtml(u.unit_name)}</span>
                        </label>
                    `;
                }).join('') || '<div style="padding:6px;color:#94a3b8;">Không tìm thấy chi nhánh.</div>';

                branchPickerHtml = `
                    <div class="drp-branch-box">
                        <label class="drp-label" for="drp-unit-search">Chọn Chi nhánh / Đơn vị (TINPNC hoặc SOC):</label>
                        <input id="drp-unit-search" class="drp-input" type="search" placeholder="Tìm mã / tên chi nhánh (VD: THN01, PBDG, SOC)..." value="${escapeHtml(state.unitFilter)}">
                        <div class="drp-selected-summary">
                            <span id="drp-selected-summary-text"></span>
                            <button type="button" class="drp-btn-icon" id="drp-select-filtered-btn" title="Chọn tất cả chi nhánh đang khớp tìm kiếm">Chọn theo lọc (${filteredUnits.length})</button>
                        </div>
                        <div class="drp-unit-list" id="drp-unit-list">${unitItemsHtml}</div>
                        <div class="drp-actions">
                            <button type="button" class="drp-btn-icon" id="drp-clear-units-btn" ${state.busy ? 'disabled' : ''}>Bỏ chọn</button>
                            <button type="button" class="drp-btn-primary" id="drp-apply-units-btn" ${state.busy ? 'disabled' : ''}>Áp dụng Chi nhánh đã chọn</button>
                        </div>
                    </div>
                `;
            }

            host.innerHTML = `
                <div class="drp-panel">
                    <div class="drp-head">
                        <div class="drp-title"><span class="drp-dot"></span> LOCAL ROLE PREVIEW</div>
                        <button type="button" class="drp-btn-icon" id="drp-collapse-btn" title="Thu gọn">Thu gọn</button>
                    </div>
                    <label class="drp-label" for="drp-role-select">Chuyển vai trò xem thử:</label>
                    <select id="drp-role-select" class="drp-select" ${state.busy ? 'disabled' : ''}>${roleOptionsHtml}</select>
                    <div class="drp-scope-badge">
                        <strong>Đang xem:</strong> ${escapeHtml(user.role_name || user.role)}<br>
                        <span>Phạm vi: ${escapeHtml(state.activeLabel || 'Mặc định')}</span>
                    </div>
                    ${branchPickerHtml}
                    ${state.error ? `<div class="drp-status">${escapeHtml(state.error)}</div>` : ''}
                </div>
            `;

            updateSelectedCounterDom();

            host.querySelector('#drp-collapse-btn')?.addEventListener('click', () => {
                state.collapsed = true;
                window.localStorage.setItem(STORAGE_COLLAPSED_KEY, '1');
                render();
            });

            host.querySelector('#drp-role-select')?.addEventListener('change', (ev) => {
                const nextRole = ev.target.value;
                state.selectedRole = nextRole;
                applyPreview(nextRole, nextRole === 'ADMIN_BRANCH' ? Array.from(state.selectedUnitIds) : []);
            });

            if (isBranch) {
                const searchInput = host.querySelector('#drp-unit-search');
                searchInput?.addEventListener('input', (ev) => {
                    state.unitFilter = ev.target.value || '';
                    const pos = searchInput.selectionStart || state.unitFilter.length;
                    render();
                    const el = host.querySelector('#drp-unit-search');
                    if (el) {
                        el.focus();
                        el.setSelectionRange(pos, pos);
                    }
                });
                host.querySelectorAll('.drp-unit-cb').forEach((cb) => {
                    cb.addEventListener('change', (ev) => {
                        const val = String(ev.target.value);
                        if (ev.target.checked) {
                            state.selectedUnitIds.add(val);
                        } else {
                            state.selectedUnitIds.delete(val);
                        }
                        state.error = '';
                        updateSelectedCounterDom();
                    });
                });
                host.querySelector('#drp-select-filtered-btn')?.addEventListener('click', () => {
                    getFilteredUnits().forEach((u) => {
                        state.selectedUnitIds.add(String(u.unit_id));
                    });
                    state.error = '';
                    render();
                });
                host.querySelector('#drp-clear-units-btn')?.addEventListener('click', () => {
                    state.selectedUnitIds.clear();
                    state.error = '';
                    render();
                });
                host.querySelector('#drp-apply-units-btn')?.addEventListener('click', () => {
                    if (state.selectedUnitIds.size === 0) {
                        state.error = 'Vui lòng chọn ít nhất 1 chi nhánh / đơn vị.';
                        render();
                        return;
                    }
                    applyPreview('ADMIN_BRANCH', Array.from(state.selectedUnitIds));
                });
            }
        }

        render();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
