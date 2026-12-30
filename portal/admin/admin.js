document.addEventListener('DOMContentLoaded', () => {
    const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

    const state = {
        adminProfile: null,
        adminCode: 'ADM',
        activeTab: 'overview',
        kpis: null,
        locations: [],
        classes: [],
        slots: [],
        students: [],
        familyAccounts: [],
        monthlyFees: [],
        selectedFeeMonth: null,
        enrollments: [],
        coaches: [],
        sessions: [],
        records: [],
        auditLogs: []
    };

    // Core DOM refs
    const loginSection = document.getElementById('admin-login-section');
    const appSection = document.getElementById('admin-app-section');
    const loginForm = document.getElementById('admin-login-form');
    const loginEmail = document.getElementById('admin-email');
    const loginPassword = document.getElementById('admin-password');
    const loginAlert = document.getElementById('admin-login-alert');
    const loginSubmit = document.getElementById('admin-login-submit');

    const desktopTabsWrap = document.getElementById('admin-desktop-tabs');
    const mobileTabsWrap = document.getElementById('admin-mobile-tabs');
    const hamburgerBtn = document.getElementById('hamburger');
    const navLinks = document.getElementById('nav-links');
    const signoutBtns = document.querySelectorAll('[data-action="admin-signout"]');
    const tabBtns = document.querySelectorAll('.admin-nav-tab');
    const tabPanels = document.querySelectorAll('.admin-tab-panel');
    const identityBadge = document.getElementById('admin-identity-badge');
    const pageTitle = document.getElementById('admin-page-title');
    const refreshAllBtn = document.getElementById('admin-refresh-all-btn');
    const bootLoader = document.getElementById('admin-boot-loader');

    const toastEl = document.getElementById('admin-toast');
    const modal = document.getElementById('admin-modal');
    const modalClose = document.getElementById('admin-modal-close');
    const modalEyebrow = document.getElementById('admin-modal-eyebrow');
    const modalTitle = document.getElementById('admin-modal-title');
    const modalBody = document.getElementById('admin-modal-body');

    let toastTimer = null;
    let toastHideTimer = null;

    // Mobile drawer helpers
    const navOverlay = document.createElement('div');
    navOverlay.className = 'nav-overlay';
    navOverlay.setAttribute('aria-hidden', 'true');
    document.body.appendChild(navOverlay);

    function closeMenu() {
        navLinks?.classList.remove('open');
        hamburgerBtn?.classList.remove('open');
        navOverlay.classList.remove('visible');
        document.body.classList.remove('menu-open');
    }

    hamburgerBtn?.addEventListener('click', () => {
        const isOpen = navLinks?.classList.toggle('open');
        hamburgerBtn.classList.toggle('open', Boolean(isOpen));
        navOverlay.classList.toggle('visible', Boolean(isOpen));
        document.body.classList.toggle('menu-open', Boolean(isOpen));
    });
    navOverlay.addEventListener('click', closeMenu);
    navLinks?.querySelectorAll('a').forEach(a => a.addEventListener('click', closeMenu));
    window.addEventListener('resize', () => { if (window.innerWidth > 768) closeMenu(); });

    // Toast & Alert helpers
    function showToast(message, type = 'success', durationMs = 3000) {
        if (!toastEl || !message) return;
        clearTimeout(toastTimer);
        clearTimeout(toastHideTimer);
        toastEl.textContent = message;
        toastEl.className = `portal-toast${type === 'error' ? ' portal-toast--error' : ''}`;
        toastEl.hidden = false;
        void toastEl.offsetWidth;
        toastEl.classList.add('is-visible');
        toastTimer = setTimeout(() => {
            toastEl.classList.remove('is-visible');
            toastHideTimer = setTimeout(() => { toastEl.hidden = true; }, 240);
        }, durationMs);
    }

    function showAlert(el, message, type = 'error') {
        if (!el) return;
        if (!message) {
            el.textContent = '';
            el.className = 'portal-alert';
            return;
        }
        el.textContent = message;
        el.className = `portal-alert is-visible portal-alert--${type}`;
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function formatDate(isoDate) {
        if (!isoDate) return '—';
        const d = new Date(`${isoDate}T00:00:00`);
        if (Number.isNaN(d.getTime())) return isoDate;
        return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    function formatIstDateTime(isoTs) {
        if (!isoTs) return '—';
        const d = new Date(isoTs);
        if (Number.isNaN(d.getTime())) return isoTs;
        return d.toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    function formatTime(t) {
        if (!t) return '';
        const [hh, mm] = String(t).split(':').map(Number);
        if (Number.isNaN(hh)) return t;
        const suffix = hh >= 12 ? 'PM' : 'AM';
        const h12 = hh % 12 || 12;
        return `${h12}:${String(mm || 0).padStart(2, '0')} ${suffix}`;
    }

    function todayIstIso() {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(new Date());
    }

    // Modal helpers
    function openModal(eyebrow, title, buildContentFn) {
        modalEyebrow.textContent = eyebrow;
        modalTitle.textContent = title;
        modalBody.innerHTML = '';
        buildContentFn(modalBody);
        modal.classList.add('is-open');
        document.body.classList.add('modal-open');
        modalClose?.focus();
    }

    function closeModal() {
        modal.classList.remove('is-open');
        document.body.classList.remove('modal-open');
        modalBody.innerHTML = '';
    }

    modalClose?.addEventListener('click', closeModal);
    modal?.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal?.classList.contains('is-open')) closeModal();
    });

    // Lookup maps
    function mapById(list) {
        const m = new Map();
        list.forEach(item => m.set(item.id, item));
        return m;
    }

    // Navigation & Auth State UI
    const TAB_TITLES = {
        overview: 'Overview',
        classes: 'Locations & Classes',
        students: 'Students',
        fees: 'Monthly Fees',
        coaches: 'Coaches',
        attendance: 'Attendance & Reports',
        audit: 'Audit Log'
    };

    function switchTab(tabName) {
        state.activeTab = tabName;
        tabBtns.forEach(btn => btn.classList.toggle('is-active', btn.dataset.tab === tabName));
        tabPanels.forEach(panel => { panel.hidden = panel.dataset.panel !== tabName; });
        if (pageTitle) pageTitle.textContent = TAB_TITLES[tabName] || 'Admin Console';
        closeMenu();
    }

    tabBtns.forEach(btn => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
    document.querySelectorAll('[data-jump-tab]').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.jumpTab));
    });

    function setAuthenticatedUi(isAuthed) {
        if (bootLoader) bootLoader.hidden = true;
        if (loginSection) loginSection.hidden = isAuthed;
        if (appSection) appSection.hidden = !isAuthed;
        if (desktopTabsWrap) desktopTabsWrap.hidden = !isAuthed;
        if (mobileTabsWrap) mobileTabsWrap.hidden = !isAuthed;
        if (hamburgerBtn) hamburgerBtn.hidden = !isAuthed;
        signoutBtns.forEach(b => { b.hidden = !isAuthed; });
    }

    async function verifyAdminAccess() {
        const user = await window.SAMS_AUTH.getCurrentUser();
        if (!user) return null;

        const profiles = await window.SAMS_AUTH.rest(
            `staff_profiles?auth_user_id=eq.${encodeURIComponent(user.id)}&select=id,role,full_name,email,active`
        );
        const profile = Array.isArray(profiles) ? profiles[0] : null;
        if (!profile || !profile.active || profile.role !== 'admin') {
            await window.SAMS_AUTH.signOut();
            throw new Error('Administrator access required. This account is not an active administrator.');
        }

        const admins = await window.SAMS_AUTH.rest(
            `admin_users?profile_id=eq.${encodeURIComponent(profile.id)}&select=admin_code,active`
        );
        const adm = Array.isArray(admins) ? admins[0] : null;
        if (adm && !adm.active) {
            await window.SAMS_AUTH.signOut();
            throw new Error('Administrator access has been disabled for this account.');
        }

        state.adminProfile = profile;
        state.adminCode = adm?.admin_code || 'ADM';
        if (identityBadge) {
            identityBadge.textContent = `${profile.full_name} · ${state.adminCode}`;
        }
        return profile;
    }

    async function loadAllData(showToastOnDone = false) {
        if (refreshAllBtn) {
            refreshAllBtn.disabled = true;
            refreshAllBtn.textContent = 'Refreshing...';
        }
        try {
            const [
                kpis,
                locations,
                classes,
                slots,
                students,
                familyAccounts,
                monthlyFees,
                enrollments,
                coaches,
                sessions,
                records,
                auditLogs
            ] = await Promise.all([
                window.SAMS_AUTH.rpc('admin_dashboard_kpis'),
                window.SAMS_AUTH.rest('locations?select=*&order=name.asc'),
                window.SAMS_AUTH.rest('classes?select=*&order=name.asc'),
                window.SAMS_AUTH.rest('class_slots?select=*&order=day_of_week.asc,start_time.asc'),
                window.SAMS_AUTH.rest('students_with_age?select=*&order=student_code.asc'),
                window.SAMS_AUTH.rest('family_accounts?select=*&order=email.asc'),
                window.SAMS_AUTH.rest('student_monthly_fees?select=*&order=fee_month.desc,updated_at.desc&limit=5000'),
                window.SAMS_AUTH.rest('class_students?select=*'),
                window.SAMS_AUTH.rest('coaches?select=*&order=coach_code.asc'),
                window.SAMS_AUTH.rest('attendance_sessions?select=*&order=session_date.desc,starts_at.desc&limit=200'),
                window.SAMS_AUTH.rest('attendance_records?select=*&order=marked_at.desc&limit=1000'),
                window.SAMS_AUTH.rest('audit_logs?select=*&order=created_at.desc&limit=150')
            ]);

            state.kpis = kpis || {};
            state.locations = locations || [];
            state.classes = classes || [];
            state.slots = slots || [];
            state.students = students || [];
            state.familyAccounts = familyAccounts || [];
            state.monthlyFees = monthlyFees || [];
            state.enrollments = enrollments || [];
            state.coaches = coaches || [];
            state.sessions = sessions || [];
            state.records = records || [];
            state.auditLogs = auditLogs || [];

            populateLocationAndClassFilters();
            renderOverview();
            renderLocations();
            renderClasses();
            renderStudents();
            renderFamilyAccounts();
            renderFees();
            renderCoaches();
            renderAttendance();
            renderAuditLogs();

            if (showToastOnDone) showToast('Data refreshed.');
        } catch (err) {
            showToast(err.message || 'Failed to load data.', 'error', 4000);
        } finally {
            if (refreshAllBtn) {
                refreshAllBtn.disabled = false;
                refreshAllBtn.textContent = 'Refresh Data';
            }
        }
    }

    // ------------------------------------------------------------------------
    // RENDER: OVERVIEW (4 KPIs + Recent Sessions)
    // ------------------------------------------------------------------------
    function renderOverview() {
        const k = state.kpis || {};
        document.getElementById('kpi-total-students').textContent = k.total_students ?? 0;
        document.getElementById('kpi-total-students-sub').textContent =
            `${state.students.length} total registered`;

        document.getElementById('kpi-total-classes').textContent = k.total_classes ?? 0;
        document.getElementById('kpi-total-classes-sub').textContent =
            `Across ${state.locations.filter(l => l.active).length} active locations`;

        document.getElementById('kpi-attendance-rate').textContent =
            k.attendance_rate != null ? `${k.attendance_rate}%` : '—';
        document.getElementById('kpi-attendance-rate-sub').textContent =
            (k.present_count + k.absent_count) > 0
                ? `${k.present_count} present / ${k.present_count + k.absent_count} marked`
                : 'No attendance marked yet';

        const feeMonthYm = k.fee_month ? String(k.fee_month).slice(0, 7) : currentIstMonthYm();
        document.getElementById('kpi-fee-collection').textContent =
            k.fee_collection_pct != null ? `${k.fee_collection_pct}%` : '—';
        document.getElementById('kpi-fee-collection-sub').textContent =
            k.fee_eligible_count > 0
                ? `${formatMonthLabel(feeMonthYm)}: ${k.fee_paid_count} paid of ${k.fee_eligible_count} (${k.fee_overdue_count || 0} overdue)`
                : `${formatMonthLabel(feeMonthYm)}: No eligible students yet`;

        renderLocationBreakdown(Array.isArray(k.location_breakdown) ? k.location_breakdown : []);

        const container = document.getElementById('overview-sessions-list');
        renderSessionsTable(container, state.sessions.slice(0, 8), false);
    }

    function renderLocationBreakdown(rows) {
        const grid = document.getElementById('overview-locations-grid');
        if (!grid) return;
        grid.innerHTML = '';

        if (rows.length === 0) {
            grid.appendChild(el('p', 'admin-empty', 'No locations configured yet.'));
            return;
        }

        rows.forEach(loc => {
            const card = el('article', 'admin-location-card');

            const head = el('div', 'admin-location-head');
            const headLeft = el('div');
            headLeft.appendChild(el('span', 'portal-eyebrow', `${loc.location_code} · ${loc.classes_count} ${loc.classes_count === 1 ? 'class' : 'classes'}`));
            headLeft.appendChild(el('h3', 'admin-location-name', loc.location_name));
            head.appendChild(headLeft);
            head.appendChild(el('span', `admin-badge ${loc.active ? 'admin-badge--active' : 'admin-badge--inactive'}`, loc.active ? 'Active' : 'Inactive'));
            card.appendChild(head);

            const metrics = el('div', 'admin-location-metrics');
            const prevMonthYm = state.kpis?.prev_fee_month
                ? String(state.kpis.prev_fee_month).slice(0, 7)
                : addMonthsYm(currentIstMonthYm(), -1);
            const prevMonthLbl = formatMonthLabel(prevMonthYm);

            const stuBox = el('div');
            stuBox.appendChild(el('span', 'portal-stat-label', 'Students'));
            stuBox.appendChild(el('div', 'admin-location-metric-val', loc.students_count ?? 0));
            stuBox.appendChild(el('span', 'portal-stat-sub', 'Enrolled active'));

            const marked = (loc.present_count || 0) + (loc.absent_count || 0);
            const attBox = el('div');
            attBox.appendChild(el('span', 'portal-stat-label', 'Attendance %'));
            attBox.appendChild(el('div', 'admin-location-metric-val', loc.attendance_rate != null ? `${loc.attendance_rate}%` : '—'));
            attBox.appendChild(el('span', 'portal-stat-sub', marked > 0 ? `${loc.present_count} / ${marked} marked` : 'No sessions marked'));

            const overdueCount = Number(loc.fees_overdue_count || 0);
            const overdueBox = el('div');
            overdueBox.appendChild(el('span', 'portal-stat-label', 'Fees Overdue'));
            overdueBox.appendChild(el(
                'div',
                `admin-location-metric-val ${overdueCount > 0 ? 'admin-location-metric-val--overdue' : 'admin-location-metric-val--clear'}`,
                overdueCount
            ));
            overdueBox.appendChild(el(
                'span',
                'portal-stat-sub',
                overdueCount > 0 ? `${prevMonthLbl} unpaid` : `${prevMonthLbl} clear`
            ));

            metrics.append(stuBox, attBox, overdueBox);
            card.appendChild(metrics);

            const track = el('div', 'admin-progress-track');
            const fill = el('div', 'admin-progress-fill');
            const pctWidth = loc.attendance_rate != null ? Math.max(0, Math.min(100, Number(loc.attendance_rate))) : 0;
            fill.style.width = `${pctWidth}%`;
            track.appendChild(fill);
            card.appendChild(track);

            grid.appendChild(card);
        });
    }

    // ------------------------------------------------------------------------
    // RENDER & CRUD: LOCATIONS, CLASSES & TIME SLOTS
    // ------------------------------------------------------------------------
    function populateLocationAndClassFilters() {
        const locMap = mapById(state.locations);
        const fillLocationSelect = (sel, firstLabel) => {
            if (!sel) return;
            const prev = sel.value;
            sel.innerHTML = '';
            sel.appendChild(el('option', null, firstLabel)).value = '';
            state.locations.forEach(l => {
                const opt = el('option', null, l.active ? l.name : `${l.name} (Inactive)`);
                opt.value = l.id;
                sel.appendChild(opt);
            });
            sel.value = prev;
        };

        fillLocationSelect(document.getElementById('classes-filter-location'), 'All Locations');
        fillLocationSelect(document.getElementById('att-filter-location'), 'All Locations');

        const attClassSel = document.getElementById('att-filter-class');
        if (attClassSel) {
            const prev = attClassSel.value;
            attClassSel.innerHTML = '';
            attClassSel.appendChild(el('option', null, 'All Classes')).value = '';
            state.classes.forEach(c => {
                const loc = locMap.get(c.location_id);
                const opt = el('option', null, `${loc ? loc.name + ' • ' : ''}${c.name}`);
                opt.value = c.id;
                attClassSel.appendChild(opt);
            });
            attClassSel.value = prev;
        }

        const attCoachSel = document.getElementById('att-filter-coach');
        if (attCoachSel) {
            const prev = attCoachSel.value;
            attCoachSel.innerHTML = '';
            attCoachSel.appendChild(el('option', null, 'All Coaches')).value = '';
            state.coaches.forEach(c => {
                const opt = el('option', null, `${c.full_name} (${c.coach_code})`);
                opt.value = c.id;
                attCoachSel.appendChild(opt);
            });
            attCoachSel.value = prev;
        }
    }

    function renderLocations() {
        const wrap = document.getElementById('locations-list');
        wrap.innerHTML = '';
        if (state.locations.length === 0) {
            wrap.appendChild(el('p', 'admin-empty', 'No locations added yet.'));
            return;
        }

        const table = el('table', 'admin-table');
        const thead = el('thead');
        const hr = el('tr');
        ['Code', 'Location Name', 'Address', 'Status', 'Actions'].forEach(h => hr.appendChild(el('th', null, h)));
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = el('tbody');
        state.locations.forEach(loc => {
            const tr = el('tr');
            tr.appendChild(el('td', null, loc.code));
            tr.appendChild(el('td', null, loc.name));
            tr.appendChild(el('td', null, loc.address || '—'));

            const statusTd = el('td');
            statusTd.appendChild(el('span', `admin-badge ${loc.active ? 'admin-badge--active' : 'admin-badge--inactive'}`, loc.active ? 'Active' : 'Inactive'));
            tr.appendChild(statusTd);

            const actTd = el('td');
            const actions = el('div', 'admin-row-actions');
            const editBtn = el('button', 'admin-btn-xs', 'Edit');
            editBtn.type = 'button';
            editBtn.addEventListener('click', () => openLocationModal(loc));

            const toggleBtn = el('button', 'admin-btn-xs', loc.active ? 'Deactivate' : 'Activate');
            toggleBtn.type = 'button';
            toggleBtn.addEventListener('click', async () => {
                try {
                    await window.SAMS_AUTH.rest(`locations?id=eq.${loc.id}`, {
                        method: 'PATCH',
                        body: { active: !loc.active }
                    });
                    showToast(`Location ${loc.active ? 'deactivated' : 'activated'}.`);
                    await loadAllData();
                } catch (err) {
                    showToast(err.message, 'error', 3500);
                }
            });

            const delBtn = el('button', 'admin-btn-xs admin-btn-xs--danger', 'Delete');
            delBtn.type = 'button';
            delBtn.addEventListener('click', async () => {
                if (!confirm(`Delete location "${loc.name}"? (Fails safely if classes or sessions exist.)`)) return;
                try {
                    await window.SAMS_AUTH.rest(`locations?id=eq.${loc.id}`, { method: 'DELETE', prefer: 'return=minimal' });
                    showToast('Location deleted.');
                    await loadAllData();
                } catch (err) {
                    showToast('Cannot delete location with existing classes/sessions. Deactivate it instead.', 'error', 4000);
                }
            });

            actions.append(editBtn, toggleBtn, delBtn);
            actTd.appendChild(actions);
            tr.appendChild(actTd);
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
    }

    function openLocationModal(loc = null) {
        openModal('Locations', loc ? `Edit ${loc.name}` : 'Add Location', (body) => {
            const form = el('form', 'portal-form');
            const alertBox = el('div', 'portal-alert');
            form.appendChild(alertBox);

            const fCode = el('div', 'portal-field');
            fCode.appendChild(el('label', null, 'Location Code *'));
            const iCode = el('input');
            iCode.required = true;
            iCode.placeholder = 'e.g. DEC-THL';
            iCode.value = loc?.code || '';
            fCode.appendChild(iCode);

            const fName = el('div', 'portal-field');
            fName.appendChild(el('label', null, 'Location Name *'));
            const iName = el('input');
            iName.required = true;
            iName.placeholder = 'e.g. Decathlon Thellakom';
            iName.value = loc?.name || '';
            fName.appendChild(iName);

            const fAddr = el('div', 'portal-field');
            fAddr.appendChild(el('label', null, 'Address'));
            const iAddr = el('textarea');
            iAddr.value = loc?.address || '';
            fAddr.appendChild(iAddr);

            const actions = el('div', 'admin-modal-actions');
            const cancelBtn = el('button', 'btn-outline portal-nav-btn', 'Cancel');
            cancelBtn.type = 'button';
            cancelBtn.addEventListener('click', closeModal);
            const saveBtn = el('button', 'btn-primary portal-nav-btn', loc ? 'Save Changes' : 'Create Location');
            saveBtn.type = 'submit';
            actions.append(cancelBtn, saveBtn);

            form.append(fCode, fName, fAddr, actions);
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                showAlert(alertBox, '');
                if (!iCode.value.trim() || !iName.value.trim()) {
                    showAlert(alertBox, 'Code and name are required.');
                    return;
                }
                saveBtn.disabled = true;
                try {
                    const payload = {
                        code: iCode.value.trim().toUpperCase(),
                        name: iName.value.trim(),
                        address: iAddr.value.trim() || null
                    };
                    if (loc) {
                        await window.SAMS_AUTH.rest(`locations?id=eq.${loc.id}`, { method: 'PATCH', body: payload });
                    } else {
                        await window.SAMS_AUTH.rest('locations', { method: 'POST', body: payload });
                    }
                    closeModal();
                    showToast(loc ? 'Location updated.' : 'Location created.');
                    await loadAllData();
                } catch (err) {
                    showAlert(alertBox, err.message);
                } finally {
                    saveBtn.disabled = false;
                }
            });
            body.appendChild(form);
        });
    }

    function renderClasses() {
        const container = document.getElementById('classes-list');
        const locFilter = document.getElementById('classes-filter-location')?.value || '';
        const locMap = mapById(state.locations);
        container.innerHTML = '';

        const filtered = state.classes.filter(c => !locFilter || c.location_id === locFilter);
        if (filtered.length === 0) {
            container.appendChild(el('p', 'admin-empty', 'No classes found. Click "+ Add Class" to create one.'));
            return;
        }

        filtered.forEach(cls => {
            const loc = locMap.get(cls.location_id);
            const clsSlots = state.slots.filter(s => s.class_id === cls.id && s.active);
            const activeRoster = state.enrollments.filter(e => e.class_id === cls.id && e.active);

            const card = el('article', 'admin-class-card');
            const head = el('div', 'admin-class-head');

            const left = el('div');
            left.appendChild(el('span', 'portal-eyebrow', loc ? loc.name : 'Location'));
            left.appendChild(el('h3', 'admin-class-title', cls.name));
            left.appendChild(
                el('span', 'admin-subtext', `${activeRoster.length} enrolled · ${cls.active ? 'Active' : 'Inactive'}${cls.description ? ' · ' + cls.description : ''}`)
            );

            const acts = el('div', 'admin-row-actions');
            const rosterBtn = el('button', 'admin-btn-xs', `Roster (${activeRoster.length})`);
            rosterBtn.type = 'button';
            rosterBtn.addEventListener('click', () => openRosterModal(cls, loc));

            const addSlotBtn = el('button', 'admin-btn-xs', '+ Time Slot');
            addSlotBtn.type = 'button';
            addSlotBtn.addEventListener('click', () => openSlotModal(cls));

            const editBtn = el('button', 'admin-btn-xs', 'Edit');
            editBtn.type = 'button';
            editBtn.addEventListener('click', () => openClassModal(cls));

            const toggleBtn = el('button', 'admin-btn-xs', cls.active ? 'Deactivate' : 'Activate');
            toggleBtn.type = 'button';
            toggleBtn.addEventListener('click', async () => {
                try {
                    await window.SAMS_AUTH.rest(`classes?id=eq.${cls.id}`, {
                        method: 'PATCH',
                        body: { active: !cls.active }
                    });
                    showToast(`Class ${cls.active ? 'deactivated' : 'activated'}.`);
                    await loadAllData();
                } catch (err) {
                    showToast(err.message, 'error', 3500);
                }
            });

            const delBtn = el('button', 'admin-btn-xs admin-btn-xs--danger', 'Delete');
            delBtn.type = 'button';
            delBtn.addEventListener('click', async () => {
                if (!confirm(`Delete class "${cls.name}"?`)) return;
                try {
                    await window.SAMS_AUTH.rest(`classes?id=eq.${cls.id}`, { method: 'DELETE', prefer: 'return=minimal' });
                    showToast('Class deleted.');
                    await loadAllData();
                } catch (err) {
                    showToast('Cannot delete class with recorded attendance sessions. Deactivate it instead.', 'error', 4000);
                }
            });

            acts.append(rosterBtn, addSlotBtn, editBtn, toggleBtn, delBtn);
            head.append(left, acts);
            card.appendChild(head);

            const slotList = el('div', 'admin-slot-list');
            if (clsSlots.length === 0) {
                slotList.appendChild(el('span', 'portal-hint', 'No time slots added yet.'));
            } else {
                clsSlots.forEach(slot => {
                    const text = slot.label || `${DAYS[slot.day_of_week] || ''} ${formatTime(slot.start_time)}${slot.end_time ? ' – ' + formatTime(slot.end_time) : ''}`;
                    const chip = el('span', 'admin-slot-chip');
                    chip.appendChild(document.createTextNode(text));
                    const rm = el('button', 'admin-slot-remove', '×');
                    rm.type = 'button';
                    rm.title = 'Remove time slot';
                    rm.addEventListener('click', async () => {
                        if (!confirm(`Remove time slot "${text}"?`)) return;
                        try {
                            await window.SAMS_AUTH.rest(`class_slots?id=eq.${slot.id}`, {
                                method: 'PATCH',
                                body: { active: false }
                            });
                            showToast('Time slot removed.');
                            await loadAllData();
                        } catch (err) {
                            showToast(err.message, 'error', 3500);
                        }
                    });
                    chip.appendChild(rm);
                    slotList.appendChild(chip);
                });
            }
            card.appendChild(slotList);
            container.appendChild(card);
        });
    }

    const SHORT_DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    function groupSlotsForPicker(existingSlots) {
        if (!Array.isArray(existingSlots) || existingSlots.length === 0) return [];
        const groups = new Map();
        existingSlots.forEach(sl => {
            const st = String(sl.start_time || '').slice(0, 5);
            const et = sl.end_time ? String(sl.end_time).slice(0, 5) : '';
            const key = `${st}|${et}`;
            if (!groups.has(key)) {
                groups.set(key, { days: [], startTime: st, endTime: et });
            }
            groups.get(key).days.push(Number(sl.day_of_week));
        });
        return Array.from(groups.values());
    }

    function createSchedulePicker(allowMultipleGroups = true, initialGroups = []) {
        const root = el('div', 'admin-schedule-wrap');
        const rowsContainer = el('div', 'admin-schedule-wrap');
        root.appendChild(rowsContainer);

        const rowRefs = [];

        const refreshTitles = () => {
            rowRefs.forEach((r, idx) => {
                r.titleEl.textContent = rowRefs.length > 1 ? `Time Group ${idx + 1}` : 'Days & Time';
                r.removeBtn.hidden = rowRefs.length <= 1;
            });
        };

        const addRow = (defaults = {}) => {
            const card = el('div', 'admin-schedule-row');
            const head = el('div', 'admin-schedule-row-head');
            const titleEl = el('span', 'admin-schedule-row-title', 'Days & Time');
            const removeBtn = el('button', 'admin-btn-xs admin-btn-xs--danger', 'Remove');
            removeBtn.type = 'button';
            head.append(titleEl, removeBtn);
            card.appendChild(head);

            const pillsWrap = el('div', 'admin-day-pills');
            const dayCheckboxes = [];
            for (let d = 1; d <= 7; d++) {
                const lbl = el('label', 'admin-day-pill');
                const cb = el('input');
                cb.type = 'checkbox';
                cb.value = String(d);
                if (Array.isArray(defaults.days) && defaults.days.includes(d)) cb.checked = true;
                lbl.append(cb, el('span', null, SHORT_DAYS[d]));
                pillsWrap.appendChild(lbl);
                dayCheckboxes.push(cb);
            }
            card.appendChild(pillsWrap);

            const timeGrid = el('div', 'portal-grid-2');
            const fStart = el('div', 'portal-field');
            fStart.appendChild(el('label', null, 'Start Time *'));
            const iStart = el('input');
            iStart.type = 'time';
            iStart.required = true;
            iStart.value = defaults.startTime || '17:30';
            fStart.appendChild(iStart);

            const fEnd = el('div', 'portal-field');
            fEnd.appendChild(el('label', null, 'End Time (optional)'));
            const iEnd = el('input');
            iEnd.type = 'time';
            iEnd.value = defaults.endTime || '';
            fEnd.appendChild(iEnd);

            timeGrid.append(fStart, fEnd);
            card.appendChild(timeGrid);

            const rowRef = { card, titleEl, removeBtn, dayCheckboxes, iStart, iEnd };
            removeBtn.addEventListener('click', () => {
                const idx = rowRefs.indexOf(rowRef);
                if (idx >= 0) rowRefs.splice(idx, 1);
                card.remove();
                refreshTitles();
            });

            rowRefs.push(rowRef);
            rowsContainer.appendChild(card);
            refreshTitles();
        };

        if (Array.isArray(initialGroups) && initialGroups.length > 0) {
            initialGroups.forEach(g => addRow(g));
        } else {
            addRow();
        }

        if (allowMultipleGroups) {
            const addGroupBtn = el('button', 'btn-outline portal-nav-btn', '+ Add Another Time');
            addGroupBtn.type = 'button';
            addGroupBtn.addEventListener('click', () => addRow({ startTime: '18:00' }));
            root.appendChild(addGroupBtn);
        }

        const collectSlots = () => {
            const slots = [];
            const seen = new Set();
            for (const row of rowRefs) {
                const selectedDays = row.dayCheckboxes.filter(cb => cb.checked).map(cb => Number(cb.value));
                const start = row.iStart.value;
                const end = row.iEnd.value || null;
                if (selectedDays.length === 0) {
                    throw new Error('Select at least one day for each time group.');
                }
                if (!start) {
                    throw new Error('Start time is required for each time group.');
                }
                if (end && end <= start) {
                    throw new Error('End time must be after start time.');
                }
                for (const d of selectedDays) {
                    const key = `${d}|${start}`;
                    if (seen.has(key)) {
                        throw new Error(`Duplicate day/time entry: ${DAYS[d]} ${formatTime(start)}.`);
                    }
                    seen.add(key);
                    slots.push({
                        day_of_week: d,
                        start_time: start,
                        end_time: end,
                        label: `${DAYS[d]} ${formatTime(start)}`,
                        active: true
                    });
                }
            }
            return slots;
        };

        return { element: root, collectSlots };
    }

    async function reconcileClassSlots(classId, existingSlots, desiredSlots) {
        const slotKey = (d, st) => `${Number(d)}|${String(st || '').slice(0, 5)}`;
        const existingMap = new Map();
        existingSlots.forEach(sl => existingMap.set(slotKey(sl.day_of_week, sl.start_time), sl));

        const desiredMap = new Map();
        desiredSlots.forEach(sl => desiredMap.set(slotKey(sl.day_of_week, sl.start_time), sl));

        const toDeactivate = existingSlots.filter(sl => !desiredMap.has(slotKey(sl.day_of_week, sl.start_time)));
        const toInsert = desiredSlots.filter(sl => !existingMap.has(slotKey(sl.day_of_week, sl.start_time)));
        const toUpdate = desiredSlots
            .map(sl => ({ desired: sl, current: existingMap.get(slotKey(sl.day_of_week, sl.start_time)) }))
            .filter(({ desired, current }) => {
                if (!current) return false;
                const curEnd = current.end_time ? String(current.end_time).slice(0, 5) : null;
                return curEnd !== desired.end_time || current.label !== desired.label;
            });

        await Promise.all([
            ...toDeactivate.map(sl =>
                window.SAMS_AUTH.rest(`class_slots?id=eq.${sl.id}`, {
                    method: 'PATCH',
                    body: { active: false }
                })
            ),
            ...toUpdate.map(({ desired, current }) =>
                window.SAMS_AUTH.rest(`class_slots?id=eq.${current.id}`, {
                    method: 'PATCH',
                    body: { end_time: desired.end_time, label: desired.label }
                })
            )
        ]);

        if (toInsert.length > 0) {
            await window.SAMS_AUTH.rest('class_slots', {
                method: 'POST',
                body: toInsert.map(sl => ({ ...sl, class_id: classId }))
            });
        }
    }

    function openClassModal(cls = null) {
        openModal('Classes', cls ? `Edit ${cls.name}` : 'Create Class', (body) => {
            const form = el('form', 'portal-form');
            const alertBox = el('div', 'portal-alert');
            form.appendChild(alertBox);

            const fLoc = el('div', 'portal-field');
            fLoc.appendChild(el('label', null, 'Location *'));
            const sLoc = el('select');
            sLoc.required = true;
            state.locations.forEach(l => {
                const o = el('option', null, l.name);
                o.value = l.id;
                sLoc.appendChild(o);
            });
            if (cls) sLoc.value = cls.location_id;
            fLoc.appendChild(sLoc);

            const fName = el('div', 'portal-field');
            fName.appendChild(el('label', null, 'Class Name *'));
            const iName = el('input');
            iName.required = true;
            iName.placeholder = 'e.g. Evening Batch or Beginners';
            iName.value = cls?.name || '';
            fName.appendChild(iName);

            const fDesc = el('div', 'portal-field');
            fDesc.appendChild(el('label', null, 'Description (optional)'));
            const iDesc = el('input');
            iDesc.placeholder = 'Age group or discipline focus';
            iDesc.value = cls?.description || '';
            fDesc.appendChild(iDesc);

            const existingSlots = cls ? state.slots.filter(s => s.class_id === cls.id && s.active) : [];
            const initialGroups = cls ? groupSlotsForPicker(existingSlots) : [];

            const fSched = el('div', 'portal-field');
            fSched.appendChild(el('label', null, 'Schedule (Days & Times) *'));
            const schedulePicker = createSchedulePicker(true, initialGroups);
            fSched.appendChild(schedulePicker.element);

            form.append(fLoc, fName, fDesc, fSched);

            const actions = el('div', 'admin-modal-actions');
            const cancelBtn = el('button', 'btn-outline portal-nav-btn', 'Cancel');
            cancelBtn.type = 'button';
            cancelBtn.addEventListener('click', closeModal);
            const saveBtn = el('button', 'btn-primary portal-nav-btn', cls ? 'Save Changes' : 'Create Class');
            saveBtn.type = 'submit';
            actions.append(cancelBtn, saveBtn);

            form.appendChild(actions);
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                showAlert(alertBox, '');
                if (!sLoc.value || !iName.value.trim()) {
                    showAlert(alertBox, 'Location and class name are required.');
                    return;
                }

                let slotsToSave = [];
                try {
                    slotsToSave = schedulePicker.collectSlots();
                } catch (err) {
                    showAlert(alertBox, err.message);
                    return;
                }

                saveBtn.disabled = true;
                try {
                    const payload = {
                        location_id: sLoc.value,
                        name: iName.value.trim(),
                        description: iDesc.value.trim() || null
                    };
                    if (cls) {
                        await window.SAMS_AUTH.rest(`classes?id=eq.${cls.id}`, { method: 'PATCH', body: payload });
                        await reconcileClassSlots(cls.id, existingSlots, slotsToSave);
                    } else {
                        payload.created_by = state.adminProfile?.id || null;
                        const created = await window.SAMS_AUTH.rest('classes', { method: 'POST', body: payload });
                        const newClass = Array.isArray(created) ? created[0] : created;
                        if (newClass?.id && slotsToSave.length > 0) {
                            await window.SAMS_AUTH.rest('class_slots', {
                                method: 'POST',
                                body: slotsToSave.map(sl => ({ ...sl, class_id: newClass.id }))
                            });
                        }
                    }
                    closeModal();
                    showToast(cls ? 'Class and time slots updated.' : `Class created with ${slotsToSave.length} time slot(s).`);
                    await loadAllData();
                } catch (err) {
                    showAlert(alertBox, err.message);
                } finally {
                    saveBtn.disabled = false;
                }
            });
            body.appendChild(form);
        });
    }

    function openSlotModal(cls) {
        openModal('Time Slots', `Add Slots for ${cls.name}`, (body) => {
            const form = el('form', 'portal-form');
            const alertBox = el('div', 'portal-alert');
            form.appendChild(alertBox);

            const schedulePicker = createSchedulePicker(true);
            form.appendChild(schedulePicker.element);

            const actions = el('div', 'admin-modal-actions');
            const cancelBtn = el('button', 'btn-outline portal-nav-btn', 'Cancel');
            cancelBtn.type = 'button';
            cancelBtn.addEventListener('click', closeModal);
            const saveBtn = el('button', 'btn-primary portal-nav-btn', 'Add Time Slots');
            saveBtn.type = 'submit';
            actions.append(cancelBtn, saveBtn);

            form.appendChild(actions);
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                showAlert(alertBox, '');
                let slotsToCreate = [];
                try {
                    slotsToCreate = schedulePicker.collectSlots();
                } catch (err) {
                    showAlert(alertBox, err.message);
                    return;
                }

                saveBtn.disabled = true;
                try {
                    await window.SAMS_AUTH.rest('class_slots', {
                        method: 'POST',
                        body: slotsToCreate.map(sl => ({ ...sl, class_id: cls.id }))
                    });
                    closeModal();
                    showToast(`Added ${slotsToCreate.length} time slot(s).`);
                    await loadAllData();
                } catch (err) {
                    showAlert(alertBox, err.message);
                } finally {
                    saveBtn.disabled = false;
                }
            });
            body.appendChild(form);
        });
    }

    function openRosterModal(cls, loc) {
        openModal(loc ? loc.name : 'Class Roster', `${cls.name} — Students`, (body) => {
            const searchInput = el('input', 'admin-input');
            searchInput.type = 'search';
            searchInput.placeholder = 'Search students to add or remove...';
            body.appendChild(searchInput);

            const listEl = el('div', 'admin-roster-list');
            body.appendChild(listEl);

            const renderList = () => {
                const q = searchInput.value.trim().toLowerCase();
                const enrolledIds = new Set(
                    state.enrollments.filter(e => e.class_id === cls.id && e.active).map(e => e.student_id)
                );
                const activeStudents = state.students.filter(s => s.active).filter(s => {
                    if (!q) return true;
                    return s.full_name.toLowerCase().includes(q) || s.student_code.toLowerCase().includes(q);
                });

                // Sort enrolled first
                activeStudents.sort((a, b) => Number(enrolledIds.has(b.id)) - Number(enrolledIds.has(a.id)));

                listEl.innerHTML = '';
                if (activeStudents.length === 0) {
                    listEl.appendChild(el('p', 'admin-empty', 'No matching active students.'));
                    return;
                }

                activeStudents.forEach(st => {
                    const isEnrolled = enrolledIds.has(st.id);
                    const row = el('div', 'admin-roster-item');
                    const info = el('div');
                    info.appendChild(el('strong', null, `${st.full_name} `));
                    info.appendChild(el('span', 'admin-subtext', `${st.student_code} · Age ${st.age_years ?? '—'}`));

                    const btn = el('button', `admin-btn-xs${isEnrolled ? ' admin-btn-xs--danger' : ''}`, isEnrolled ? 'Remove' : '+ Add');
                    btn.type = 'button';
                    btn.addEventListener('click', async () => {
                        btn.disabled = true;
                        try {
                            await window.SAMS_AUTH.rpc('upsert_class_student', {
                                p_class_id: cls.id,
                                p_student_id: st.id,
                                p_active: !isEnrolled
                            });
                            showToast(isEnrolled ? 'Removed from class.' : 'Added to class.');
                            await loadAllData();
                            renderList();
                        } catch (err) {
                            showToast(err.message, 'error', 3500);
                            btn.disabled = false;
                        }
                    });

                    row.append(info, btn);
                    listEl.appendChild(row);
                });
            };

            searchInput.addEventListener('input', renderList);
            renderList();
        });
    }

    // ------------------------------------------------------------------------
    // RENDER & CRUD: STUDENTS
    // ------------------------------------------------------------------------
    function currentIstMonthYm() {
        return todayIstIso().slice(0, 7);
    }

    function addMonthsYm(ym, offsetMonths) {
        const [y, m] = String(ym || currentIstMonthYm()).split('-').map(Number);
        const dt = new Date(Date.UTC(y, (m - 1) + offsetMonths, 1));
        return dt.toISOString().slice(0, 7);
    }

    function formatMonthLabel(ym) {
        if (!ym) return '—';
        const parts = String(ym).split('-').map(Number);
        if (parts.length < 2 || !parts[0] || !parts[1]) return String(ym);
        const dt = new Date(Date.UTC(parts[0], parts[1] - 1, 1));
        return dt.toLocaleDateString('en-IN', {
            timeZone: 'UTC',
            month: 'short',
            year: 'numeric'
        });
    }

    function formatInr(amount) {
        if (amount === null || amount === undefined || amount === '') return '';
        const n = Number(amount);
        if (!Number.isFinite(n)) return '';
        return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
    }

    function computeAgeYears(isoDate) {
        if (!isoDate) return null;
        const parts = String(isoDate).split('-').map(Number);
        const todayParts = todayIstIso().split('-').map(Number);
        if (parts.length !== 3 || todayParts.length !== 3 || parts.some(Number.isNaN)) return null;
        let age = todayParts[0] - parts[0];
        if (todayParts[1] < parts[1] || (todayParts[1] === parts[1] && todayParts[2] < parts[2])) {
            age -= 1;
        }
        return age >= 0 ? age : null;
    }

    function renderStudents() {
        const wrap = document.getElementById('students-list');
        const q = (document.getElementById('students-search')?.value || '').trim().toLowerCase();
        const stFilter = document.getElementById('students-filter-status')?.value || '';
        const accFilter = document.getElementById('students-filter-account')?.value || '';
        const activeFilter = document.getElementById('students-filter-active')?.value || 'active';
        const familyById = mapById(state.familyAccounts);

        const filtered = state.students.filter(s => {
            if (activeFilter === 'active' && !s.active) return false;
            if (activeFilter === 'inactive' && s.active) return false;
            if (stFilter && s.occupation_status !== stFilter) return false;
            const fa = s.family_account_id ? familyById.get(s.family_account_id) || null : null;
            const rel = s.relationship === 'self' ? 'self' : 'child';
            if (accFilter === 'linked' && !s.family_account_id) return false;
            if (accFilter === 'unlinked' && s.family_account_id) return false;
            if (accFilter === 'self' && (!s.family_account_id || rel !== 'self')) return false;
            if (accFilter === 'child' && (!s.family_account_id || rel !== 'child')) return false;
            if (q) {
                const hay = [
                    s.student_code,
                    s.full_name,
                    s.phone,
                    s.guardian_phone,
                    s.email,
                    fa?.email,
                    s.family_account_id ? rel : 'unlinked',
                    s.school_name,
                    s.college_name
                ].filter(Boolean).join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        wrap.innerHTML = '';
        if (filtered.length === 0) {
            wrap.appendChild(el('p', 'admin-empty', 'No students match the selected filters.'));
            return;
        }

        const table = el('table', 'admin-table');
        const thead = el('thead');
        const hr = el('tr');
        ['ID', 'Student', 'Status / Institution', 'Contact', 'Account', 'Actions'].forEach(h => hr.appendChild(el('th', null, h)));
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = el('tbody');
        filtered.forEach(s => {
            const tr = el('tr');
            tr.appendChild(el('td', null, s.student_code));

            const nameTd = el('td');
            nameTd.appendChild(el('strong', null, s.full_name));
            nameTd.appendChild(el('span', 'admin-subtext', `Age ${s.age_years ?? '—'} · ${s.active ? 'Active' : 'Inactive'}`));
            tr.appendChild(nameTd);

            const instTd = el('td');
            instTd.appendChild(document.createTextNode(s.occupation_status || '—'));
            const instDetail = s.school_name ? `${s.school_name}${s.school_board ? ' (' + s.school_board + ')' : ''}` : (s.college_name || '');
            if (instDetail) instTd.appendChild(el('span', 'admin-subtext', instDetail));
            tr.appendChild(instTd);

            const contactTd = el('td');
            contactTd.appendChild(document.createTextNode(s.guardian_phone || s.phone || '—'));
            if (s.guardian_name) contactTd.appendChild(el('span', 'admin-subtext', `Guardian: ${s.guardian_name}`));
            tr.appendChild(contactTd);

            const accTd = el('td');
            const fa = s.family_account_id ? familyById.get(s.family_account_id) || null : null;
            if (fa) {
                accTd.appendChild(el('strong', null, fa.email));
                const meta = el('div', 'admin-account-meta');
                const isSelf = s.relationship === 'self';
                meta.appendChild(el('span', `admin-badge ${isSelf ? 'admin-badge--open' : 'admin-badge--active'}`, isSelf ? 'Self' : 'Child'));
                const holderAge = computeAgeYears(fa.holder_date_of_birth);
                const ageText = holderAge !== null
                    ? (holderAge < 18 ? `Holder Under 18 (${holderAge})` : `Holder 18+ (${holderAge})`)
                    : 'Holder DOB missing';
                meta.appendChild(el('span', 'admin-subtext', ageText));
                accTd.appendChild(meta);
            } else {
                accTd.appendChild(el('span', 'admin-badge admin-badge--inactive', 'Unlinked'));
                accTd.appendChild(el('span', 'admin-subtext', 'Walk-in / No portal login'));
            }
            tr.appendChild(accTd);

            const actTd = el('td');
            const acts = el('div', 'admin-row-actions');
            const editBtn = el('button', 'admin-btn-xs', 'Edit');
            editBtn.type = 'button';
            editBtn.addEventListener('click', () => openStudentModal(s));
            acts.appendChild(editBtn);

            const feesBtn = el('button', 'admin-btn-xs', 'Fees');
            feesBtn.type = 'button';
            feesBtn.addEventListener('click', () => {
                const selectedYm = state.selectedFeeMonth || currentIstMonthYm();
                const feeRec = state.monthlyFees.find(f => f.student_id === s.id && f.fee_month === `${selectedYm}-01`) || null;
                openFeeModal(s, selectedYm, feeRec);
            });
            acts.appendChild(feesBtn);

            actTd.appendChild(acts);
            tr.appendChild(actTd);
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
    }

    function renderFamilyAccounts() {
        const wrap = document.getElementById('family-accounts-list');
        if (!wrap) return;

        const q = (document.getElementById('accounts-search')?.value || '').trim().toLowerCase();
        const ageFilter = document.getElementById('accounts-filter-age')?.value || '';

        const studentsByFamily = new Map();
        state.students.forEach(s => {
            if (!s.family_account_id) return;
            const list = studentsByFamily.get(s.family_account_id) || [];
            list.push(s);
            studentsByFamily.set(s.family_account_id, list);
        });

        const filtered = state.familyAccounts.filter(fa => {
            const holderAge = computeAgeYears(fa.holder_date_of_birth);
            if (ageFilter === 'adult' && (holderAge === null || holderAge < 18)) return false;
            if (ageFilter === 'minor' && (holderAge === null || holderAge >= 18)) return false;
            if (ageFilter === 'missing_dob' && fa.holder_date_of_birth) return false;
            if (q) {
                const linked = studentsByFamily.get(fa.id) || [];
                const hay = [
                    fa.email,
                    fa.primary_phone,
                    ...linked.flatMap(s => [s.student_code, s.full_name])
                ].filter(Boolean).join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        wrap.innerHTML = '';
        if (filtered.length === 0) {
            wrap.appendChild(el('p', 'admin-empty', 'No registered accounts match the selected filters.'));
            return;
        }

        const table = el('table', 'admin-table');
        const thead = el('thead');
        const hr = el('tr');
        ['Account Email', 'Holder DOB', 'Linked Profiles', 'Actions'].forEach(h => hr.appendChild(el('th', null, h)));
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = el('tbody');
        filtered.forEach(fa => {
            const tr = el('tr');

            const emailTd = el('td');
            emailTd.appendChild(el('strong', null, fa.email));
            if (fa.primary_phone) emailTd.appendChild(el('span', 'admin-subtext', `Phone: ${fa.primary_phone}`));
            tr.appendChild(emailTd);

            const dobTd = el('td');
            const holderAge = computeAgeYears(fa.holder_date_of_birth);
            if (fa.holder_date_of_birth) {
                dobTd.appendChild(document.createTextNode(formatDate(fa.holder_date_of_birth)));
                const badgeWrap = el('div', 'admin-account-meta');
                const isMinor = holderAge !== null && holderAge < 18;
                badgeWrap.appendChild(el(
                    'span',
                    `admin-badge ${isMinor ? 'admin-badge--open' : 'admin-badge--active'}`,
                    holderAge !== null ? (isMinor ? `Under 18 (${holderAge})` : `18+ (${holderAge})`) : 'DOB Set'
                ));
                dobTd.appendChild(badgeWrap);
            } else {
                dobTd.appendChild(el('span', 'admin-badge admin-badge--inactive', 'Missing'));
            }
            tr.appendChild(dobTd);

            const linked = studentsByFamily.get(fa.id) || [];
            const profTd = el('td');
            if (linked.length === 0) {
                profTd.appendChild(el('span', 'admin-subtext', 'No students registered yet'));
            } else {
                linked.forEach(s => {
                    const relLabel = s.relationship === 'self' ? 'Self' : 'Child';
                    const inactiveTag = s.active ? '' : ' · Inactive';
                    profTd.appendChild(el('span', 'admin-subtext', `${s.student_code} · ${s.full_name} (${relLabel}${inactiveTag})`));
                });
            }
            tr.appendChild(profTd);

            const actTd = el('td');
            const acts = el('div', 'admin-row-actions');

            const editAccBtn = el('button', 'admin-btn-xs', 'Edit Holder DOB');
            editAccBtn.type = 'button';
            editAccBtn.addEventListener('click', () => openFamilyAccountModal(fa));
            acts.appendChild(editAccBtn);

            const addStudentBtn = el('button', 'admin-btn-xs', '+ Add Student');
            addStudentBtn.type = 'button';
            addStudentBtn.addEventListener('click', () => openStudentModal(null, fa.id));
            acts.appendChild(addStudentBtn);

            const delAccBtn = el('button', 'admin-btn-xs admin-btn-xs--danger', 'Delete');
            delAccBtn.type = 'button';
            delAccBtn.addEventListener('click', () => openDeleteFamilyAccountModal(fa, linked));
            acts.appendChild(delAccBtn);

            actTd.appendChild(acts);
            tr.appendChild(actTd);
            tbody.appendChild(tr);
        });

        table.appendChild(tbody);
        wrap.appendChild(table);
    }

    function openFamilyAccountModal(account) {
        if (!account) return;
        const linkedStudents = state.students.filter(s => s.family_account_id === account.id);

        openModal('Registered Accounts', `Edit Account · ${account.email}`, (body) => {
            const form = el('form', 'portal-form');
            const alertBox = el('div', 'portal-alert');
            form.appendChild(alertBox);

            const makeField = (labelText, inputEl) => {
                const wrap = el('div', 'portal-field');
                wrap.appendChild(el('label', null, labelText));
                wrap.appendChild(inputEl);
                return wrap;
            };

            const iEmail = el('input');
            iEmail.type = 'email';
            iEmail.value = account.email || '';
            iEmail.disabled = true;

            const g1 = el('div', 'portal-grid-2');
            const iHolderDob = el('input');
            iHolderDob.type = 'date';
            iHolderDob.min = '1920-01-01';
            iHolderDob.max = todayIstIso();
            iHolderDob.value = account.holder_date_of_birth || '';

            const iPhone = el('input');
            iPhone.type = 'tel';
            iPhone.placeholder = 'Optional account phone';
            iPhone.value = account.primary_phone || '';
            g1.append(makeField('Account Holder Date of Birth', iHolderDob), makeField('Primary Phone', iPhone));

            const agePreview = el('p', 'portal-hint');
            const syncPreview = () => {
                const age = computeAgeYears(iHolderDob.value);
                if (!iHolderDob.value) {
                    agePreview.textContent = 'If cleared, the user will be prompted to enter their DOB on next sign-in.';
                } else if (age !== null && age < 18) {
                    agePreview.textContent = `Age ${age} (Under 18): portal restricts this account to a single Self profile.`;
                } else {
                    agePreview.textContent = `Age ${age} (18+): portal allows Register Myself + Register My Child.`;
                }
            };
            iHolderDob.addEventListener('change', syncPreview);
            syncPreview();

            const linkedSection = el('div', 'admin-modal-section');
            linkedSection.appendChild(el('p', 'admin-modal-section-title', `Linked Student Profiles (${linkedStudents.length})`));
            if (linkedStudents.length === 0) {
                linkedSection.appendChild(el('p', 'portal-hint', 'No student profiles linked yet.'));
            } else {
                const list = el('div', 'admin-linked-chip-list');
                linkedStudents.forEach(s => {
                    const row = el('div', 'admin-linked-chip-row');
                    const info = el('div');
                    info.appendChild(el('strong', null, `${s.student_code} · ${s.full_name}`));
                    info.appendChild(el('span', 'admin-subtext', `${s.relationship === 'self' ? 'Self' : 'Child'} · DOB ${formatDate(s.date_of_birth)}`));
                    const editBtn = el('button', 'admin-btn-xs', 'Edit Student');
                    editBtn.type = 'button';
                    editBtn.addEventListener('click', () => openStudentModal(s));
                    row.append(info, editBtn);
                    list.appendChild(row);
                });
                linkedSection.appendChild(list);
                linkedSection.appendChild(el('p', 'portal-hint', 'If fixing a typo where a parent registered under an Under-18 DOB, also update any affected student\'s Relationship/DOB via Edit Student.'));
            }

            const actions = el('div', 'admin-modal-actions admin-modal-actions--split');
            const deleteBtn = el('button', 'admin-btn-xs admin-btn-xs--danger', 'Delete Account');
            deleteBtn.type = 'button';
            deleteBtn.addEventListener('click', () => openDeleteFamilyAccountModal(account, linkedStudents));
            const rightActions = el('div', 'admin-inline-actions');
            const cancelBtn = el('button', 'btn-outline portal-nav-btn', 'Cancel');
            cancelBtn.type = 'button';
            cancelBtn.addEventListener('click', closeModal);
            const saveBtn = el('button', 'btn-primary portal-nav-btn', 'Save Account Changes');
            saveBtn.type = 'submit';
            rightActions.append(cancelBtn, saveBtn);
            actions.append(deleteBtn, rightActions);

            form.append(
                makeField('Account Email (Auth Login)', iEmail),
                g1,
                agePreview,
                linkedSection,
                actions
            );

            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                showAlert(alertBox, '');
                const dobVal = iHolderDob.value || null;
                if (dobVal && (dobVal > todayIstIso() || dobVal < '1920-01-01')) {
                    showAlert(alertBox, 'Please enter a valid date of birth between 1920-01-01 and today.');
                    return;
                }
                saveBtn.disabled = true;
                try {
                    await window.SAMS_AUTH.rest(`family_accounts?id=eq.${account.id}`, {
                        method: 'PATCH',
                        body: {
                            holder_date_of_birth: dobVal,
                            primary_phone: iPhone.value.trim() || null
                        }
                    });
                    closeModal();
                    showToast(`Updated account ${account.email}.`);
                    await loadAllData();
                } catch (err) {
                    showAlert(alertBox, err.message);
                } finally {
                    saveBtn.disabled = false;
                }
            });

            body.appendChild(form);
        });
    }

    function openDeleteFamilyAccountModal(account, linkedStudents = []) {
        if (!account) return;
        const studentsList = Array.isArray(linkedStudents) && linkedStudents.length > 0
            ? linkedStudents
            : state.students.filter(s => s.family_account_id === account.id);

        openModal('Registered Accounts', `Delete Account · ${account.email}`, (body) => {
            const form = el('form', 'portal-form');
            const alertBox = el('div', 'portal-alert');
            form.appendChild(alertBox);

            form.appendChild(el(
                'p',
                'portal-hint',
                `This removes the registered portal account (${account.email}) and deletes their email/password login so they can no longer sign in (unless that email also belongs to an Admin or Coach account).`
            ));

            let removeStudentsChoice = false;
            if (studentsList.length > 0) {
                const sec = el('div', 'admin-modal-section');
                sec.appendChild(el('p', 'admin-modal-section-title', `Linked Students (${studentsList.length})`));

                const list = el('div', 'admin-linked-chip-list');
                studentsList.forEach(s => {
                    const row = el('div', 'admin-linked-chip-row');
                    const info = el('div');
                    info.appendChild(el('strong', null, `${s.student_code} · ${s.full_name}`));
                    info.appendChild(el('span', 'admin-subtext', `${s.relationship === 'self' ? 'Self' : 'Child'} · DOB ${formatDate(s.date_of_birth)}`));
                    row.appendChild(info);
                    list.appendChild(row);
                });
                sec.appendChild(list);

                const optKeep = el('label', 'admin-radio-option');
                const rKeep = el('input');
                rKeep.type = 'radio';
                rKeep.name = 'delete-account-students-mode';
                rKeep.value = 'unlink';
                rKeep.checked = true;
                rKeep.addEventListener('change', () => { removeStudentsChoice = false; });
                const keepCopy = el('div');
                keepCopy.appendChild(el('strong', null, 'Delete login only & keep students as walk-in (Recommended)'));
                keepCopy.appendChild(el('span', 'admin-subtext', 'Student profiles, class rosters, attendance, and fee records stay intact without a portal login.'));
                optKeep.append(rKeep, keepCopy);

                const optRemove = el('label', 'admin-radio-option');
                const rRemove = el('input');
                rRemove.type = 'radio';
                rRemove.name = 'delete-account-students-mode';
                rRemove.value = 'remove';
                rRemove.addEventListener('change', () => { removeStudentsChoice = true; });
                const remCopy = el('div');
                remCopy.appendChild(el('strong', null, 'Delete login & remove linked students'));
                remCopy.appendChild(el('span', 'admin-subtext', 'Unused test students are permanently removed; students with attendance or fee history are archived.'));
                optRemove.append(rRemove, remCopy);

                sec.append(optKeep, optRemove);
                form.appendChild(sec);
            }

            const actions = el('div', 'admin-modal-actions');
            const cancelBtn = el('button', 'btn-outline portal-nav-btn', 'Cancel');
            cancelBtn.type = 'button';
            cancelBtn.addEventListener('click', closeModal);
            const confirmBtn = el('button', 'btn-primary portal-nav-btn', 'Delete Account');
            confirmBtn.type = 'submit';
            actions.append(cancelBtn, confirmBtn);
            form.appendChild(actions);

            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                showAlert(alertBox, '');
                confirmBtn.disabled = true;
                confirmBtn.textContent = 'Deleting...';
                try {
                    const res = await window.SAMS_AUTH.rpc('admin_delete_family_account', {
                        p_family_account_id: account.id,
                        p_remove_students: removeStudentsChoice
                    });
                    closeModal();
                    const notes = [];
                    if (res?.staff_user_preserved) notes.push('staff login preserved');
                    if (res?.unlinked_students > 0) notes.push(`${res.unlinked_students} kept as walk-in`);
                    if (res?.deleted_students > 0) notes.push(`${res.deleted_students} student(s) removed`);
                    if (res?.archived_students > 0) notes.push(`${res.archived_students} student(s) archived`);
                    const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
                    showToast(`Deleted account ${account.email}${suffix}.`, 'success', 4000);
                    await loadAllData();
                } catch (err) {
                    showAlert(alertBox, err.message || 'Failed to delete account.');
                    confirmBtn.disabled = false;
                    confirmBtn.textContent = 'Delete Account';
                }
            });

            body.appendChild(form);
        });
    }

    function openStudentModal(student = null, presetFamilyAccountId = null) {
        openModal('Students', student ? `Edit ${student.full_name} (${student.student_code})` : 'Add New Student', (body) => {
            const form = el('form', 'portal-form');
            const alertBox = el('div', 'portal-alert');
            form.appendChild(alertBox);

            const makeField = (labelText, inputEl) => {
                const wrap = el('div', 'portal-field');
                wrap.appendChild(el('label', null, labelText));
                wrap.appendChild(inputEl);
                return wrap;
            };

            const g1 = el('div', 'portal-grid-2');
            const iName = el('input');
            iName.required = true;
            iName.value = student?.full_name || '';
            const iDob = el('input');
            iDob.type = 'date';
            iDob.required = true;
            iDob.max = todayIstIso();
            iDob.value = student?.date_of_birth || '';
            g1.append(makeField('Full Name *', iName), makeField('Date of Birth *', iDob));

            const g2 = el('div', 'portal-grid-2');
            const iPhone = el('input');
            iPhone.type = 'tel';
            iPhone.value = student?.phone || '';
            const iEmail = el('input');
            iEmail.type = 'email';
            iEmail.value = student?.email || '';
            g2.append(makeField('Student Phone', iPhone), makeField('Email', iEmail));

            const g3 = el('div', 'portal-grid-2');
            const iGName = el('input');
            iGName.value = student?.guardian_name || '';
            const iGPhone = el('input');
            iGPhone.type = 'tel';
            iGPhone.value = student?.guardian_phone || '';
            g3.append(makeField('Parent / Guardian Name', iGName), makeField('Guardian Phone', iGPhone));

            const iAddr = el('textarea');
            iAddr.required = true;
            iAddr.value = student?.address || '';

            const g4 = el('div', 'portal-grid-2');
            const sBlood = el('select');
            ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'].forEach(v => {
                const o = el('option', null, v || 'Select');
                o.value = v;
                sBlood.appendChild(o);
            });
            sBlood.value = student?.blood_group || '';

            const sOcc = el('select');
            ['', 'School', 'College', 'Working', 'Other'].forEach(v => {
                const o = el('option', null, v || 'Select');
                o.value = v;
                sOcc.appendChild(o);
            });
            sOcc.value = student?.occupation_status || '';
            g4.append(makeField('Blood Group', sBlood), makeField('Status', sOcc));

            const gSchool = el('div', 'portal-grid-2');
            const iSchool = el('input');
            iSchool.value = student?.school_name || '';
            const sBoard = el('select');
            ['', 'CBSE', 'State', 'Metric', 'ICSE', 'Other'].forEach(v => {
                const o = el('option', null, v || 'Select');
                o.value = v;
                sBoard.appendChild(o);
            });
            sBoard.value = student?.school_board || '';
            gSchool.append(makeField('School Name', iSchool), makeField('School Board', sBoard));

            const iCollege = el('input');
            iCollege.value = student?.college_name || '';
            const fCollege = makeField('College Name', iCollege);

            const syncOcc = () => {
                gSchool.hidden = sOcc.value !== 'School';
                fCollege.hidden = sOcc.value !== 'College';
            };
            sOcc.addEventListener('change', syncOcc);
            syncOcc();

            const sActive = el('select');
            [['true', 'Active'], ['false', 'Inactive']].forEach(([val, lbl]) => {
                const o = el('option', null, lbl);
                o.value = val;
                sActive.appendChild(o);
            });
            sActive.value = student ? String(student.active) : 'true';

            const familyById = mapById(state.familyAccounts);
            const studentCountsByFamily = new Map();
            state.students.forEach(st => {
                if (!st.family_account_id) return;
                studentCountsByFamily.set(st.family_account_id, (studentCountsByFamily.get(st.family_account_id) || 0) + 1);
            });

            const accountSection = el('div', 'admin-modal-section');
            const accountHead = el('div', 'admin-modal-section-head');
            accountHead.appendChild(el('p', 'admin-modal-section-title', 'Portal Account Link'));
            const editHolderBtn = el('button', 'admin-btn-xs', 'Edit Account Holder DOB');
            editHolderBtn.type = 'button';
            editHolderBtn.addEventListener('click', () => {
                const fa = familyById.get(sFamily.value);
                if (fa) openFamilyAccountModal(fa);
            });
            accountHead.appendChild(editHolderBtn);
            accountSection.appendChild(accountHead);

            const gAccount = el('div', 'portal-grid-2');
            const sFamily = el('select');
            const unlinkedOpt = el('option', null, 'Unlinked (Walk-in / No online login)');
            unlinkedOpt.value = '';
            sFamily.appendChild(unlinkedOpt);
            state.familyAccounts.forEach(fa => {
                const holderAge = computeAgeYears(fa.holder_date_of_birth);
                const ageTag = holderAge !== null ? (holderAge < 18 ? `Under 18, Age ${holderAge}` : `18+, Age ${holderAge}`) : 'DOB missing';
                const cnt = studentCountsByFamily.get(fa.id) || 0;
                const opt = el('option', null, `${fa.email} (${ageTag} · ${cnt} ${cnt === 1 ? 'profile' : 'profiles'})`);
                opt.value = fa.id;
                sFamily.appendChild(opt);
            });
            sFamily.value = student?.family_account_id || presetFamilyAccountId || '';

            const sRelationship = el('select');
            [['child', 'Child / Dependent'], ['self', 'Self (Account Holder)']].forEach(([val, lbl]) => {
                const o = el('option', null, lbl);
                o.value = val;
                sRelationship.appendChild(o);
            });
            sRelationship.value = student?.relationship === 'self' ? 'self' : 'child';

            const fRelationship = makeField('Profile Relationship', sRelationship);
            gAccount.append(makeField('Linked Account Email', sFamily), fRelationship);
            const accountHint = el('p', 'portal-hint');
            accountSection.append(gAccount, accountHint);

            const syncAccountUi = () => {
                const fa = sFamily.value ? familyById.get(sFamily.value) : null;
                editHolderBtn.hidden = !fa;
                fRelationship.hidden = !fa;
                if (!fa) {
                    accountHint.textContent = 'Walk-in student: not linked to any parent/student portal email.';
                    return;
                }
                const holderAge = computeAgeYears(fa.holder_date_of_birth);
                const otherSelf = state.students.find(
                    st => st.family_account_id === fa.id && st.relationship === 'self' && st.id !== student?.id
                );
                const parts = [
                    fa.holder_date_of_birth
                        ? `Holder DOB: ${formatDate(fa.holder_date_of_birth)} (${holderAge !== null ? (holderAge < 18 ? `Under 18, Age ${holderAge}` : `18+, Age ${holderAge}`) : '—'}).`
                        : 'Holder DOB is not set yet on this account.'
                ];
                if (sRelationship.value === 'self' && otherSelf) {
                    parts.push(`Warning: ${otherSelf.full_name} (${otherSelf.student_code}) is already marked Self on this account.`);
                } else if (sRelationship.value === 'self' && fa.holder_date_of_birth && iDob.value && iDob.value !== fa.holder_date_of_birth) {
                    parts.push('Self profile DOB is locked for the user; match or update Holder DOB if needed.');
                } else if (holderAge !== null && holderAge < 18) {
                    parts.push('Under-18 accounts are normally restricted to one Self profile.');
                }
                accountHint.textContent = parts.join(' ');
            };
            sFamily.addEventListener('change', syncAccountUi);
            sRelationship.addEventListener('change', syncAccountUi);
            iDob.addEventListener('change', syncAccountUi);
            syncAccountUi();

            const actions = el('div', 'admin-modal-actions');
            const cancelBtn = el('button', 'btn-outline portal-nav-btn', 'Cancel');
            cancelBtn.type = 'button';
            cancelBtn.addEventListener('click', closeModal);
            const saveBtn = el('button', 'btn-primary portal-nav-btn', student ? 'Save Changes' : 'Add Student');
            saveBtn.type = 'submit';
            actions.append(cancelBtn, saveBtn);

            form.append(
                g1, g2, g3,
                makeField('Address *', iAddr),
                g4, gSchool, fCollege,
                makeField('Account Status', sActive),
                accountSection,
                actions
            );

            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                showAlert(alertBox, '');
                if (!iName.value.trim() || !iDob.value || !iAddr.value.trim()) {
                    showAlert(alertBox, 'Full name, date of birth, and address are required.');
                    return;
                }
                if (!iPhone.value.trim() && !iGPhone.value.trim()) {
                    showAlert(alertBox, 'At least one phone number (student or guardian) is required.');
                    return;
                }
                const selectedFamilyId = sFamily.value || null;
                const selectedRelationship = selectedFamilyId ? (sRelationship.value === 'self' ? 'self' : 'child') : 'child';
                if (selectedFamilyId && selectedRelationship === 'self') {
                    const conflictingSelf = state.students.find(
                        st => st.family_account_id === selectedFamilyId && st.relationship === 'self' && st.id !== student?.id
                    );
                    if (conflictingSelf) {
                        showAlert(
                            alertBox,
                            `This account already has a Self profile (${conflictingSelf.full_name}, ${conflictingSelf.student_code}). Set that profile to Child first, or set this student as Child.`
                        );
                        return;
                    }
                }
                saveBtn.disabled = true;
                try {
                    const occ = sOcc.value || null;
                    const payload = {
                        full_name: iName.value.trim(),
                        date_of_birth: iDob.value,
                        phone: iPhone.value.trim() || null,
                        email: iEmail.value.trim() || null,
                        guardian_name: iGName.value.trim() || null,
                        guardian_phone: iGPhone.value.trim() || null,
                        address: iAddr.value.trim(),
                        blood_group: sBlood.value || null,
                        occupation_status: occ,
                        school_name: occ === 'School' ? (iSchool.value.trim() || null) : null,
                        school_board: occ === 'School' ? (sBoard.value || null) : null,
                        college_name: occ === 'College' ? (iCollege.value.trim() || null) : null,
                        active: sActive.value === 'true',
                        family_account_id: selectedFamilyId,
                        relationship: selectedRelationship
                    };

                    if (student) {
                        await window.SAMS_AUTH.rest(`students?id=eq.${student.id}`, { method: 'PATCH', body: payload });
                    } else {
                        await window.SAMS_AUTH.rest('students', { method: 'POST', body: payload });
                    }
                    closeModal();
                    showToast(student ? 'Student updated.' : 'Student added.');
                    await loadAllData();
                } catch (err) {
                    showAlert(alertBox, err.message);
                } finally {
                    saveBtn.disabled = false;
                }
            });
            body.appendChild(form);
        });
    }

    // ------------------------------------------------------------------------
    // RENDER & CRUD: MONTHLY FEES
    // ------------------------------------------------------------------------
    function getFilteredFeeRows() {
        const selectedYm = state.selectedFeeMonth || currentIstMonthYm();
        const feeMonthIso = `${selectedYm}-01`;
        const q = (document.getElementById('fees-search')?.value || '').trim().toLowerCase();
        const statusFilter = document.getElementById('fees-filter-status')?.value || '';
        const activeFilter = document.getElementById('fees-filter-active')?.value || 'active';

        const feeByStudentId = new Map();
        state.monthlyFees.forEach(f => {
            if (f.fee_month === feeMonthIso) {
                feeByStudentId.set(f.student_id, f);
            }
        });

        const matchingStudents = state.students.filter(s => {
            if (activeFilter === 'active' && !s.active) return false;
            if (activeFilter === 'inactive' && s.active) return false;
            const rec = feeByStudentId.get(s.id) || null;
            const effectiveStatus = rec?.status || 'pending';
            if (statusFilter && effectiveStatus !== statusFilter) return false;
            if (q) {
                const hay = [
                    s.student_code,
                    s.full_name,
                    s.phone,
                    s.guardian_phone
                ].filter(Boolean).join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        return {
            selectedYm,
            feeMonthIso,
            feeByStudentId,
            rows: matchingStudents.map(s => {
                const rec = feeByStudentId.get(s.id) || null;
                return {
                    student: s,
                    feeRec: rec,
                    status: rec?.status || 'pending'
                };
            })
        };
    }

    function renderFees() {
        if (!state.selectedFeeMonth) {
            state.selectedFeeMonth = currentIstMonthYm();
        }
        const monthInput = document.getElementById('fees-month-input');
        if (monthInput && monthInput.value !== state.selectedFeeMonth) {
            monthInput.value = state.selectedFeeMonth;
        }

        const { selectedYm, feeMonthIso, feeByStudentId, rows } = getFilteredFeeRows();
        const activeStudents = state.students.filter(s => s.active);

        let paid = 0;
        let pending = 0;
        let overdue = 0;
        let exempt = 0;
        let collectedTotal = 0;
        let hasAmounts = false;

        activeStudents.forEach(s => {
            const rec = feeByStudentId.get(s.id);
            const st = rec?.status || 'pending';
            if (st === 'paid') {
                paid++;
                if (rec?.amount != null && Number.isFinite(Number(rec.amount))) {
                    collectedTotal += Number(rec.amount);
                    hasAmounts = true;
                }
            } else if (st === 'overdue') {
                overdue++;
            } else if (st === 'exempt') {
                exempt++;
            } else {
                pending++;
            }
        });

        const eligible = activeStudents.length - exempt;
        const pct = eligible > 0 ? Math.round((paid / eligible) * 1000) / 10 : null;

        const summaryEl = document.getElementById('fees-month-summary');
        if (summaryEl) {
            summaryEl.innerHTML = '';
            summaryEl.append(
                el('span', null, `${formatMonthLabel(selectedYm)}`),
                el('span', null, `Collection: ${pct != null ? pct + '%' : '—'}`),
                el('span', null, `Paid: ${paid}`),
                el('span', null, `Pending: ${pending}`),
                el('span', null, `Overdue: ${overdue}`),
                el('span', null, `Exempt: ${exempt}`)
            );
            if (hasAmounts) {
                summaryEl.appendChild(el('span', null, `Collected: ${formatInr(collectedTotal)}`));
            }
        }

        const wrap = document.getElementById('fees-list');
        if (!wrap) return;
        wrap.innerHTML = '';

        if (rows.length === 0) {
            wrap.appendChild(el('p', 'admin-empty', 'No fee records match the selected filters for this month.'));
            return;
        }

        const table = el('table', 'admin-table');
        const thead = el('thead');
        const hr = el('tr');
        ['ID', 'Student', 'Month', 'Status', 'Payment Details', 'Actions'].forEach(h => hr.appendChild(el('th', null, h)));
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = el('tbody');
        rows.forEach(({ student: s, feeRec, status }) => {
            const tr = el('tr');
            tr.appendChild(el('td', null, s.student_code));

            const nameTd = el('td');
            nameTd.appendChild(el('strong', null, s.full_name));
            const contact = s.guardian_phone || s.phone || 'No phone';
            nameTd.appendChild(el('span', 'admin-subtext', `${contact} · ${s.active ? 'Active' : 'Inactive'}`));
            tr.appendChild(nameTd);

            tr.appendChild(el('td', null, formatMonthLabel(selectedYm)));

            const stTd = el('td');
            stTd.appendChild(el('span', `portal-fee-badge portal-fee-badge--${status}`, status));
            tr.appendChild(stTd);

            const payTd = el('td');
            const primaryParts = [];
            if (feeRec?.paid_on) primaryParts.push(`Paid ${formatDate(feeRec.paid_on)}`);
            if (feeRec?.amount != null) primaryParts.push(formatInr(feeRec.amount));
            if (feeRec?.payment_method) primaryParts.push(feeRec.payment_method);
            payTd.appendChild(document.createTextNode(primaryParts.length > 0 ? primaryParts.join(' · ') : '—'));
            if (feeRec?.notes) {
                payTd.appendChild(el('span', 'admin-subtext', feeRec.notes));
            }
            tr.appendChild(payTd);

            const actTd = el('td');
            const acts = el('div', 'admin-row-actions');

            if (status !== 'paid') {
                const paidBtn = el('button', 'admin-btn-xs', 'Mark Paid');
                paidBtn.type = 'button';
                paidBtn.addEventListener('click', async () => {
                    paidBtn.disabled = true;
                    try {
                        await window.SAMS_AUTH.rpc('admin_upsert_student_fee', {
                            p_student_id: s.id,
                            p_fee_month: feeMonthIso,
                            p_status: 'paid',
                            p_paid_on: todayIstIso(),
                            p_amount: feeRec?.amount ?? null,
                            p_payment_method: feeRec?.payment_method || null,
                            p_notes: feeRec?.notes || null
                        });
                        showToast(`${s.full_name} marked paid for ${formatMonthLabel(selectedYm)}.`);
                        await loadAllData();
                    } catch (err) {
                        showToast(err.message, 'error', 3500);
                        paidBtn.disabled = false;
                    }
                });
                acts.appendChild(paidBtn);
            }

            const editFeeBtn = el('button', 'admin-btn-xs', 'Update');
            editFeeBtn.type = 'button';
            editFeeBtn.addEventListener('click', () => openFeeModal(s, selectedYm, feeRec));
            acts.appendChild(editFeeBtn);

            actTd.appendChild(acts);
            tr.appendChild(actTd);
            tbody.appendChild(tr);
        });

        table.appendChild(tbody);
        wrap.appendChild(table);
    }

    function openFeeModal(student, monthYm, existingFee = null) {
        const targetYm = monthYm || currentIstMonthYm();
        const feeMonthIso = `${targetYm}-01`;

        openModal(
            `Monthly Fee · ${formatMonthLabel(targetYm)}`,
            `${student.full_name} (${student.student_code})`,
            (body) => {
                const form = el('form', 'portal-form');
                const alertBox = el('div', 'portal-alert');
                form.appendChild(alertBox);

                const makeField = (labelText, inputEl) => {
                    const wrap = el('div', 'portal-field');
                    wrap.appendChild(el('label', null, labelText));
                    wrap.appendChild(inputEl);
                    return wrap;
                };

                const g1 = el('div', 'portal-grid-2');
                const iMonth = el('input');
                iMonth.type = 'month';
                iMonth.required = true;
                iMonth.value = targetYm;

                const sStatus = el('select');
                ['paid', 'pending', 'overdue', 'exempt'].forEach(v => {
                    const o = el('option', null, v);
                    o.value = v;
                    sStatus.appendChild(o);
                });
                sStatus.value = existingFee?.status || 'pending';
                g1.append(makeField('Fee Month *', iMonth), makeField('Status *', sStatus));

                const g2 = el('div', 'portal-grid-2');
                const iPaidOn = el('input');
                iPaidOn.type = 'date';
                iPaidOn.value = existingFee?.paid_on || (sStatus.value === 'paid' ? todayIstIso() : '');

                const iAmount = el('input');
                iAmount.type = 'number';
                iAmount.min = '0';
                iAmount.step = '0.01';
                iAmount.placeholder = 'e.g. 1500';
                iAmount.value = existingFee?.amount != null ? String(existingFee.amount) : '';
                g2.append(makeField('Paid On', iPaidOn), makeField('Amount (₹)', iAmount));

                const sMethod = el('select');
                ['', 'UPI', 'Cash', 'Bank Transfer', 'Card', 'Other'].forEach(m => {
                    const o = el('option', null, m || 'Select payment method');
                    o.value = m;
                    sMethod.appendChild(o);
                });
                sMethod.value = existingFee?.payment_method || '';

                const iNotes = el('input');
                iNotes.placeholder = 'Optional note (receipt no., waiver reason...)';
                iNotes.value = existingFee?.notes || '';

                const g3 = el('div', 'portal-grid-2');
                g3.append(makeField('Payment Method', sMethod), makeField('Notes', iNotes));

                const sAdvance = el('select');
                [
                    [1, 'Selected month only (1 month)'],
                    [2, '2 months (pay in advance)'],
                    [3, '3 months (quarterly advance)'],
                    [6, '6 months (half-year advance)'],
                    [12, '12 months (annual advance)']
                ].forEach(([cnt, lbl]) => {
                    const o = el('option', null, lbl);
                    o.value = String(cnt);
                    sAdvance.appendChild(o);
                });
                const fAdvance = makeField('Months Covered (Advance Payment)', sAdvance);
                const advanceHint = el('span', 'portal-hint');
                fAdvance.appendChild(advanceHint);

                const syncAdvanceUi = () => {
                    const isPaid = sStatus.value === 'paid';
                    fAdvance.hidden = !isPaid;
                    if (!isPaid) {
                        sAdvance.value = '1';
                        advanceHint.textContent = '';
                        return;
                    }
                    const count = Number(sAdvance.value || 1);
                    const startYm = iMonth.value || targetYm;
                    if (count > 1) {
                        const endYm = addMonthsYm(startYm, count - 1);
                        advanceHint.textContent = `Marks ${formatMonthLabel(startYm)} through ${formatMonthLabel(endYm)} as paid (amount applies per month).`;
                    } else {
                        advanceHint.textContent = 'Can be set to any future month to record an advance payment.';
                    }
                };

                const syncSelectedMonth = () => {
                    const ym = iMonth.value || targetYm;
                    const rec = state.monthlyFees.find(f => f.student_id === student.id && f.fee_month === `${ym}-01`) || null;
                    sStatus.value = rec?.status || 'pending';
                    iPaidOn.value = rec?.paid_on || (sStatus.value === 'paid' ? todayIstIso() : '');
                    iAmount.value = rec?.amount != null ? String(rec.amount) : '';
                    sMethod.value = rec?.payment_method || '';
                    iNotes.value = rec?.notes || '';
                    sAdvance.value = '1';
                    syncAdvanceUi();
                };
                iMonth.addEventListener('change', syncSelectedMonth);
                sAdvance.addEventListener('change', syncAdvanceUi);

                sStatus.addEventListener('change', () => {
                    if (sStatus.value === 'paid' && !iPaidOn.value) {
                        iPaidOn.value = todayIstIso();
                    } else if (sStatus.value !== 'paid') {
                        iPaidOn.value = '';
                    }
                    syncAdvanceUi();
                });
                syncAdvanceUi();

                const actions = el('div', 'admin-modal-actions');
                const cancelBtn = el('button', 'btn-outline portal-nav-btn', 'Cancel');
                cancelBtn.type = 'button';
                cancelBtn.addEventListener('click', closeModal);
                const saveBtn = el('button', 'btn-primary portal-nav-btn', 'Save Fee');
                saveBtn.type = 'submit';
                actions.append(cancelBtn, saveBtn);

                form.append(g1, g2, g3, fAdvance, actions);

                form.addEventListener('submit', async (e) => {
                    e.preventDefault();
                    showAlert(alertBox, '');
                    const chosenYm = iMonth.value;
                    if (!chosenYm) {
                        showAlert(alertBox, 'Fee month is required.');
                        return;
                    }
                    const amt = iAmount.value.trim() ? Number(iAmount.value.trim()) : null;
                    if (amt !== null && (!Number.isFinite(amt) || amt < 0)) {
                        showAlert(alertBox, 'Amount must be a non-negative number.');
                        return;
                    }

                    const monthsCount = sStatus.value === 'paid' ? Math.max(1, Number(sAdvance.value || 1)) : 1;
                    const paidDate = sStatus.value === 'paid' ? (iPaidOn.value || todayIstIso()) : null;

                    saveBtn.disabled = true;
                    try {
                        for (let offset = 0; offset < monthsCount; offset++) {
                            const ym = addMonthsYm(chosenYm, offset);
                            await window.SAMS_AUTH.rpc('admin_upsert_student_fee', {
                                p_student_id: student.id,
                                p_fee_month: `${ym}-01`,
                                p_status: sStatus.value,
                                p_paid_on: paidDate,
                                p_amount: amt,
                                p_payment_method: sMethod.value || null,
                                p_notes: iNotes.value.trim() || null
                            });
                        }
                        state.selectedFeeMonth = chosenYm;
                        closeModal();
                        showToast(
                            monthsCount > 1
                                ? `${student.full_name} marked paid for ${monthsCount} months starting ${formatMonthLabel(chosenYm)}.`
                                : `${student.full_name} fee updated for ${formatMonthLabel(chosenYm)}.`
                        );
                        await loadAllData();
                    } catch (err) {
                        showAlert(alertBox, err.message);
                    } finally {
                        saveBtn.disabled = false;
                    }
                });
                body.appendChild(form);

                const history = state.monthlyFees
                    .filter(f => f.student_id === student.id)
                    .sort((a, b) => String(b.fee_month).localeCompare(String(a.fee_month)));

                if (history.length > 0) {
                    const histWrap = el('div', 'admin-fee-history');
                    histWrap.appendChild(el('h4', null, 'Monthly Payment History'));
                    const histList = el('div', 'admin-fee-history-list');
                    history.slice(0, 12).forEach(h => {
                        const row = el('div', 'admin-fee-history-row');
                        const left = el('strong', null, formatMonthLabel(String(h.fee_month).slice(0, 7)));
                        const metaParts = [];
                        if (h.paid_on) metaParts.push(`Paid ${formatDate(h.paid_on)}`);
                        if (h.amount != null) metaParts.push(formatInr(h.amount));
                        if (h.payment_method) metaParts.push(h.payment_method);
                        if (h.notes) metaParts.push(h.notes);
                        const mid = el('span', 'admin-subtext', metaParts.join(' · ') || '—');
                        const badge = el('span', `portal-fee-badge portal-fee-badge--${h.status}`, h.status);
                        row.append(left, mid, badge);
                        histList.appendChild(row);
                    });
                    histWrap.appendChild(histList);
                    body.appendChild(histWrap);
                }
            }
        );
    }

    function downloadCsv(filename, rows) {
        const esc = (v) => {
            let s = String(v ?? '');
            if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
            return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const csvContent = rows.map(row => row.map(esc).join(',')).join('\r\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast('CSV exported.');
    }

    function exportFeesCsv() {
        const { selectedYm, rows } = getFilteredFeeRows();
        if (rows.length === 0) {
            showToast('No fee rows to export.', 'error');
            return;
        }
        const csvRows = [
            ['Month', 'Student ID', 'Student Name', 'Status', 'Paid On', 'Amount', 'Payment Method', 'Notes']
        ];
        rows.forEach(({ student: s, feeRec, status }) => {
            csvRows.push([
                selectedYm,
                s.student_code,
                s.full_name,
                status,
                feeRec?.paid_on || '',
                feeRec?.amount ?? '',
                feeRec?.payment_method || '',
                feeRec?.notes || ''
            ]);
        });
        downloadCsv(`skeelers-fees-${selectedYm}.csv`, csvRows);
    }

    // ------------------------------------------------------------------------
    // RENDER & CRUD: COACHES
    // ------------------------------------------------------------------------
    function renderCoaches() {
        const wrap = document.getElementById('coaches-list');
        wrap.innerHTML = '';
        if (state.coaches.length === 0) {
            wrap.appendChild(el('p', 'admin-empty', 'No coaches linked yet.'));
            return;
        }

        const table = el('table', 'admin-table');
        const thead = el('thead');
        const hr = el('tr');
        ['Coach ID', 'Name', 'Email', 'Phone', 'Status', 'Actions'].forEach(h => hr.appendChild(el('th', null, h)));
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = el('tbody');
        state.coaches.forEach(c => {
            const tr = el('tr');
            tr.appendChild(el('td', null, c.coach_code));
            tr.appendChild(el('td', null, c.full_name));
            tr.appendChild(el('td', null, c.email || '—'));
            tr.appendChild(el('td', null, c.phone || '—'));

            const statusTd = el('td');
            statusTd.appendChild(el('span', `admin-badge ${c.active ? 'admin-badge--active' : 'admin-badge--inactive'}`, c.active ? 'Active' : 'Inactive'));
            tr.appendChild(statusTd);

            const actTd = el('td');
            const acts = el('div', 'admin-row-actions');
            const toggleBtn = el('button', 'admin-btn-xs', c.active ? 'Deactivate' : 'Activate');
            toggleBtn.type = 'button';
            toggleBtn.addEventListener('click', async () => {
                try {
                    await window.SAMS_AUTH.rpc('admin_set_coach_active', {
                        p_coach_id: c.id,
                        p_active: !c.active
                    });
                    showToast(`Coach ${c.active ? 'deactivated' : 'activated'}.`);
                    await loadAllData();
                } catch (err) {
                    showToast(err.message, 'error', 3500);
                }
            });
            acts.appendChild(toggleBtn);
            actTd.appendChild(acts);
            tr.appendChild(actTd);
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
    }

    // ------------------------------------------------------------------------
    // RENDER & ACTIONS: ATTENDANCE, SESSIONS, CORRECTIONS & CSV EXPORT
    // ------------------------------------------------------------------------
    function getFilteredAttendanceData() {
        const from = document.getElementById('att-date-from')?.value || '';
        const to = document.getElementById('att-date-to')?.value || '';
        const locId = document.getElementById('att-filter-location')?.value || '';
        const clsId = document.getElementById('att-filter-class')?.value || '';
        const coachId = document.getElementById('att-filter-coach')?.value || '';
        const stuQ = (document.getElementById('att-filter-student')?.value || '').trim().toLowerCase();

        const stuMap = mapById(state.students);

        const filteredSessions = state.sessions.filter(s => {
            if (from && s.session_date < from) return false;
            if (to && s.session_date > to) return false;
            if (locId && s.location_id !== locId) return false;
            if (clsId && s.class_id !== clsId) return false;
            if (coachId && s.coach_id !== coachId) return false;
            return true;
        });

        const sessionIds = new Set(filteredSessions.map(s => s.id));
        const filteredRecords = state.records.filter(r => {
            if (!sessionIds.has(r.session_id)) return false;
            if (stuQ) {
                const st = stuMap.get(r.student_id);
                if (!st) return false;
                if (!st.full_name.toLowerCase().includes(stuQ) && !st.student_code.toLowerCase().includes(stuQ)) {
                    return false;
                }
            }
            return true;
        });

        return { filteredSessions, filteredRecords };
    }

    function renderSessionsTable(container, sessionsList, allowActions = true) {
        const locMap = mapById(state.locations);
        const clsMap = mapById(state.classes);
        const slotMap = mapById(state.slots);
        const coachMap = mapById(state.coaches);

        container.innerHTML = '';
        if (sessionsList.length === 0) {
            container.appendChild(el('p', 'admin-empty', 'No attendance sessions match the current filters.'));
            return;
        }

        const table = el('table', 'admin-table');
        const thead = el('thead');
        const hr = el('tr');
        const headers = ['Date', 'Location & Class', 'Slot', 'Coach', 'Status'];
        if (allowActions) headers.push('Actions');
        headers.forEach(h => hr.appendChild(el('th', null, h)));
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = el('tbody');
        sessionsList.forEach(ses => {
            const loc = locMap.get(ses.location_id);
            const cls = clsMap.get(ses.class_id);
            const slot = slotMap.get(ses.slot_id);
            const coach = coachMap.get(ses.coach_id);

            const tr = el('tr');
            tr.appendChild(el('td', null, formatDate(ses.session_date)));
            tr.appendChild(el('td', null, `${loc ? loc.name : '—'} · ${cls ? cls.name : '—'}`));
            tr.appendChild(el('td', null, slot ? (slot.label || `${DAYS[slot.day_of_week]} ${formatTime(slot.start_time)}`) : (ses.is_adhoc ? 'Ad-hoc' : '—')));
            tr.appendChild(el('td', null, coach ? coach.full_name : '—'));

            const statusTd = el('td');
            statusTd.appendChild(el('span', `admin-badge admin-badge--${ses.status}`, ses.status));
            tr.appendChild(statusTd);

            if (allowActions) {
                const actTd = el('td');
                const acts = el('div', 'admin-row-actions');
                const statusSel = el('select', 'admin-btn-xs');
                ['scheduled', 'open', 'completed', 'cancelled'].forEach(st => {
                    const o = el('option', null, st);
                    o.value = st;
                    statusSel.appendChild(o);
                });
                statusSel.value = ses.status;
                statusSel.addEventListener('change', async () => {
                    try {
                        await window.SAMS_AUTH.rest(`attendance_sessions?id=eq.${ses.id}`, {
                            method: 'PATCH',
                            body: { status: statusSel.value }
                        });
                        showToast('Session status updated.');
                        await loadAllData();
                    } catch (err) {
                        showToast(err.message, 'error', 3500);
                    }
                });

                const delBtn = el('button', 'admin-btn-xs admin-btn-xs--danger', 'Delete');
                delBtn.type = 'button';
                delBtn.addEventListener('click', async () => {
                    if (!confirm('Delete this session and any records inside it?')) return;
                    try {
                        await window.SAMS_AUTH.rest(`attendance_sessions?id=eq.${ses.id}`, { method: 'DELETE', prefer: 'return=minimal' });
                        showToast('Session deleted.');
                        await loadAllData();
                    } catch (err) {
                        showToast(err.message, 'error', 3500);
                    }
                });

                acts.append(statusSel, delBtn);
                actTd.appendChild(acts);
                tr.appendChild(actTd);
            }
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        container.appendChild(table);
    }

    function renderAttendance() {
        const { filteredSessions, filteredRecords } = getFilteredAttendanceData();
        const locMap = mapById(state.locations);
        const clsMap = mapById(state.classes);
        const stuMap = mapById(state.students);
        const sesMap = mapById(state.sessions);

        const summaryEl = document.getElementById('att-filtered-summary');
        const present = filteredRecords.filter(r => r.status === 'present').length;
        const absent = filteredRecords.filter(r => r.status === 'absent').length;
        const excused = filteredRecords.filter(r => r.status === 'excused').length;
        const denom = present + absent;
        const pct = denom > 0 ? `${((present / denom) * 100).toFixed(1)}%` : '—';

        summaryEl.innerHTML = '';
        [
            `Sessions: ${filteredSessions.length}`,
            `Records: ${filteredRecords.length}`,
            `Present: ${present}`,
            `Absent: ${absent}`,
            `Excused: ${excused}`,
            `Rate: ${pct}`
        ].forEach(txt => summaryEl.appendChild(el('strong', null, txt)));

        renderSessionsTable(document.getElementById('sessions-list'), filteredSessions, true);

        const recWrap = document.getElementById('attendance-records-list');
        recWrap.innerHTML = '';
        if (filteredRecords.length === 0) {
            recWrap.appendChild(el('p', 'admin-empty', 'No attendance records found for the selected filters.'));
            return;
        }

        const table = el('table', 'admin-table');
        const thead = el('thead');
        const hr = el('tr');
        ['Date', 'Location & Class', 'Student', 'Status', 'Marked (IST)', 'Ver', 'Actions'].forEach(h => hr.appendChild(el('th', null, h)));
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = el('tbody');
        filteredRecords.forEach(r => {
            const ses = sesMap.get(r.session_id);
            const loc = ses ? locMap.get(ses.location_id) : null;
            const cls = ses ? clsMap.get(ses.class_id) : null;
            const stu = stuMap.get(r.student_id);

            const tr = el('tr');
            tr.appendChild(el('td', null, ses ? formatDate(ses.session_date) : '—'));
            tr.appendChild(el('td', null, `${loc ? loc.name : '—'} · ${cls ? cls.name : '—'}`));

            const stuTd = el('td');
            stuTd.appendChild(el('strong', null, stu ? stu.full_name : 'Unknown'));
            if (stu) stuTd.appendChild(el('span', 'admin-subtext', stu.student_code));
            tr.appendChild(stuTd);

            const stTd = el('td');
            stTd.appendChild(el('span', `admin-badge admin-badge--${r.status}`, r.status));
            tr.appendChild(stTd);

            tr.appendChild(el('td', null, formatIstDateTime(r.marked_at)));
            tr.appendChild(el('td', null, `v${r.version}`));

            const actTd = el('td');
            const corrBtn = el('button', 'admin-btn-xs', 'Correct');
            corrBtn.type = 'button';
            corrBtn.addEventListener('click', () => openCorrectAttendanceModal(r, stu, ses));
            actTd.appendChild(corrBtn);
            tr.appendChild(actTd);

            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        recWrap.appendChild(table);
    }

    function openCorrectAttendanceModal(record, stu, ses) {
        openModal('Attendance Correction', stu ? `${stu.full_name} (${stu.student_code})` : 'Correct Record', (body) => {
            const form = el('form', 'portal-form');
            const alertBox = el('div', 'portal-alert');
            form.appendChild(alertBox);

            form.appendChild(el('p', 'portal-hint', `Session date: ${ses ? formatDate(ses.session_date) : '—'} · Current status: ${record.status} (v${record.version})`));

            const fStatus = el('div', 'portal-field');
            fStatus.appendChild(el('label', null, 'New Status *'));
            const sStatus = el('select');
            ['present', 'absent', 'excused'].forEach(v => {
                const o = el('option', null, v);
                o.value = v;
                sStatus.appendChild(o);
            });
            sStatus.value = record.status;
            fStatus.appendChild(sStatus);

            const fReason = el('div', 'portal-field');
            fReason.appendChild(el('label', null, 'Correction Reason * (logged in Audit Log)'));
            const iReason = el('textarea');
            iReason.required = true;
            iReason.placeholder = 'Enter reason for this correction (min 3 characters)';
            fReason.appendChild(iReason);

            const actions = el('div', 'admin-modal-actions');
            const cancelBtn = el('button', 'btn-outline portal-nav-btn', 'Cancel');
            cancelBtn.type = 'button';
            cancelBtn.addEventListener('click', closeModal);
            const saveBtn = el('button', 'btn-primary portal-nav-btn', 'Save Correction');
            saveBtn.type = 'submit';
            actions.append(cancelBtn, saveBtn);

            form.append(fStatus, fReason, actions);
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                showAlert(alertBox, '');
                if (iReason.value.trim().length < 3) {
                    showAlert(alertBox, 'Please provide a reason (at least 3 characters).');
                    return;
                }
                saveBtn.disabled = true;
                try {
                    await window.SAMS_AUTH.rpc('admin_correct_attendance', {
                        p_record_id: record.id,
                        p_new_status: sStatus.value,
                        p_reason: iReason.value.trim()
                    });
                    closeModal();
                    showToast('Attendance corrected and audited.');
                    await loadAllData();
                } catch (err) {
                    showAlert(alertBox, err.message);
                } finally {
                    saveBtn.disabled = false;
                }
            });
            body.appendChild(form);
        });
    }

    function openNewSessionModal() {
        openModal('Sessions', 'Create Attendance Session', (body) => {
            const form = el('form', 'portal-form');
            const alertBox = el('div', 'portal-alert');
            form.appendChild(alertBox);

            const fClass = el('div', 'portal-field');
            fClass.appendChild(el('label', null, 'Class *'));
            const sClass = el('select');
            const locMap = mapById(state.locations);
            state.classes.filter(c => c.active).forEach(c => {
                const loc = locMap.get(c.location_id);
                const o = el('option', null, `${loc ? loc.name + ' • ' : ''}${c.name}`);
                o.value = c.id;
                sClass.appendChild(o);
            });
            fClass.appendChild(sClass);

            const fSlot = el('div', 'portal-field');
            fSlot.appendChild(el('label', null, 'Time Slot (optional for ad-hoc)'));
            const sSlot = el('select');
            const syncSlots = () => {
                sSlot.innerHTML = '';
                sSlot.appendChild(el('option', null, 'Ad-hoc / No slot')).value = '';
                state.slots.filter(sl => sl.class_id === sClass.value && sl.active).forEach(sl => {
                    const o = el('option', null, sl.label || `${DAYS[sl.day_of_week]} ${formatTime(sl.start_time)}`);
                    o.value = sl.id;
                    sSlot.appendChild(o);
                });
            };
            sClass.addEventListener('change', syncSlots);
            syncSlots();
            fSlot.appendChild(sSlot);

            const g2 = el('div', 'portal-grid-2');
            const fDate = el('div', 'portal-field');
            fDate.appendChild(el('label', null, 'Session Date (IST) *'));
            const iDate = el('input');
            iDate.type = 'date';
            iDate.required = true;
            iDate.value = todayIstIso();
            fDate.appendChild(iDate);

            const fCoach = el('div', 'portal-field');
            fCoach.appendChild(el('label', null, 'Coach (optional)'));
            const sCoach = el('select');
            sCoach.appendChild(el('option', null, 'Unassigned')).value = '';
            state.coaches.filter(c => c.active).forEach(c => {
                const o = el('option', null, `${c.full_name} (${c.coach_code})`);
                o.value = c.id;
                sCoach.appendChild(o);
            });
            fCoach.appendChild(sCoach);
            g2.append(fDate, fCoach);

            const actions = el('div', 'admin-modal-actions');
            const cancelBtn = el('button', 'btn-outline portal-nav-btn', 'Cancel');
            cancelBtn.type = 'button';
            cancelBtn.addEventListener('click', closeModal);
            const saveBtn = el('button', 'btn-primary portal-nav-btn', 'Create Session');
            saveBtn.type = 'submit';
            actions.append(cancelBtn, saveBtn);

            form.append(fClass, fSlot, g2, actions);
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                showAlert(alertBox, '');
                const selectedClass = state.classes.find(c => c.id === sClass.value);
                if (!selectedClass || !iDate.value) {
                    showAlert(alertBox, 'Class and session date are required.');
                    return;
                }
                saveBtn.disabled = true;
                try {
                    await window.SAMS_AUTH.rest('attendance_sessions', {
                        method: 'POST',
                        body: {
                            location_id: selectedClass.location_id,
                            class_id: selectedClass.id,
                            slot_id: sSlot.value || null,
                            session_date: iDate.value,
                            coach_id: sCoach.value || null,
                            opened_by: state.adminProfile?.id || null,
                            status: 'scheduled',
                            is_adhoc: !sSlot.value
                        }
                    });
                    closeModal();
                    showToast('Attendance session created.');
                    await loadAllData();
                } catch (err) {
                    showAlert(alertBox, err.message);
                } finally {
                    saveBtn.disabled = false;
                }
            });
            body.appendChild(form);
        });
    }

    function exportAttendanceCsv() {
        const { filteredRecords } = getFilteredAttendanceData();
        if (filteredRecords.length === 0) {
            showToast('No attendance records to export.', 'error', 3000);
            return;
        }
        const locMap = mapById(state.locations);
        const clsMap = mapById(state.classes);
        const stuMap = mapById(state.students);
        const sesMap = mapById(state.sessions);

        const rows = [
            ['Session Date', 'Location', 'Class', 'Student ID', 'Student Name', 'Status', 'Marked At (IST)', 'Version']
        ];

        filteredRecords.forEach(r => {
            const ses = sesMap.get(r.session_id);
            const loc = ses ? locMap.get(ses.location_id) : null;
            const cls = ses ? clsMap.get(ses.class_id) : null;
            const stu = stuMap.get(r.student_id);
            rows.push([
                ses?.session_date || '',
                loc?.name || '',
                cls?.name || '',
                stu?.student_code || '',
                stu?.full_name || '',
                r.status,
                formatIstDateTime(r.marked_at),
                `v${r.version}`
            ]);
        });

        downloadCsv(`skeelers-attendance-${todayIstIso()}.csv`, rows);
    }

    // ------------------------------------------------------------------------
    // RENDER: AUDIT LOG
    // ------------------------------------------------------------------------
    function renderAuditLogs() {
        const wrap = document.getElementById('audit-logs-list');
        const entFilter = document.getElementById('audit-filter-entity')?.value || '';
        const q = (document.getElementById('audit-search')?.value || '').trim().toLowerCase();

        const filtered = state.auditLogs.filter(log => {
            if (entFilter && log.entity_type !== entFilter) return false;
            if (q) {
                const hay = [
                    log.action,
                    log.entity_type,
                    log.reason,
                    JSON.stringify(log.before_data || {}),
                    JSON.stringify(log.after_data || {})
                ].join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        wrap.innerHTML = '';
        if (filtered.length === 0) {
            wrap.appendChild(el('p', 'admin-empty', 'No audit events match the filters.'));
            return;
        }

        const table = el('table', 'admin-table');
        const thead = el('thead');
        const hr = el('tr');
        ['Time (IST)', 'Action', 'Entity', 'Changes', 'Reason'].forEach(h => hr.appendChild(el('th', null, h)));
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = el('tbody');
        filtered.forEach(log => {
            const tr = el('tr');
            tr.appendChild(el('td', null, formatIstDateTime(log.created_at)));
            tr.appendChild(el('td', null, log.action));
            tr.appendChild(el('td', null, log.entity_type));
            const summary = [
                log.before_data ? `Before: ${JSON.stringify(log.before_data)}` : '',
                log.after_data ? `After: ${JSON.stringify(log.after_data)}` : ''
            ].filter(Boolean).join(' → ');
            tr.appendChild(el('td', null, summary || '—'));
            tr.appendChild(el('td', null, log.reason || '—'));
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
    }

    // ------------------------------------------------------------------------
    // EVENT BINDINGS
    // ------------------------------------------------------------------------
    loginForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        showAlert(loginAlert, '');
        const email = loginEmail.value.trim();
        const password = loginPassword.value;
        if (!email || !password) {
            showAlert(loginAlert, 'Please enter your email and password.');
            return;
        }
        loginSubmit.disabled = true;
        loginSubmit.textContent = 'Signing in...';
        try {
            await window.SAMS_AUTH.signInWithPassword(email, password);
            await verifyAdminAccess();
            setAuthenticatedUi(true);
            switchTab('overview');
            await loadAllData();
        } catch (err) {
            showAlert(loginAlert, err.message || 'Sign-in failed.');
        } finally {
            loginSubmit.disabled = false;
            loginSubmit.textContent = 'Sign In to Admin Console';
        }
    });

    signoutBtns.forEach(btn => {
        btn.addEventListener('click', async () => {
            closeMenu();
            await window.SAMS_AUTH.signOut();
            state.adminProfile = null;
            setAuthenticatedUi(false);
            showAlert(loginAlert, '');
        });
    });

    refreshAllBtn?.addEventListener('click', () => loadAllData(true));
    document.getElementById('btn-add-location')?.addEventListener('click', () => openLocationModal());
    document.getElementById('btn-add-class')?.addEventListener('click', () => openClassModal());
    document.getElementById('btn-add-student')?.addEventListener('click', () => openStudentModal());
    document.getElementById('btn-copy-reg-link')?.addEventListener('click', async () => {
        const regUrl = `${window.location.origin}/portal/register/`;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(regUrl);
                showToast(`Copied: ${regUrl}`);
                return;
            }
        } catch (_) {
            // Fall through to prompt fallback if clipboard API is restricted
        }
        window.prompt('Share this student registration link:', regUrl);
    });
    document.getElementById('btn-add-session')?.addEventListener('click', () => openNewSessionModal());
    document.getElementById('btn-export-csv')?.addEventListener('click', exportAttendanceCsv);

    document.getElementById('classes-filter-location')?.addEventListener('change', renderClasses);
    ['students-search', 'students-filter-status', 'students-filter-account', 'students-filter-active'].forEach(id => {
        const node = document.getElementById(id);
        node?.addEventListener('input', renderStudents);
        node?.addEventListener('change', renderStudents);
    });
    ['accounts-search', 'accounts-filter-age'].forEach(id => {
        const node = document.getElementById(id);
        node?.addEventListener('input', renderFamilyAccounts);
        node?.addEventListener('change', renderFamilyAccounts);
    });
    document.getElementById('fees-month-input')?.addEventListener('change', (e) => {
        state.selectedFeeMonth = e.target.value || currentIstMonthYm();
        renderFees();
    });
    document.getElementById('btn-fees-this-month')?.addEventListener('click', () => {
        state.selectedFeeMonth = currentIstMonthYm();
        renderFees();
    });
    document.getElementById('btn-export-fees-csv')?.addEventListener('click', exportFeesCsv);
    ['fees-search', 'fees-filter-status', 'fees-filter-active'].forEach(id => {
        const node = document.getElementById(id);
        node?.addEventListener('input', renderFees);
        node?.addEventListener('change', renderFees);
    });
    ['att-date-from', 'att-date-to', 'att-filter-location', 'att-filter-class', 'att-filter-coach', 'att-filter-student'].forEach(id => {
        const node = document.getElementById(id);
        node?.addEventListener('input', renderAttendance);
        node?.addEventListener('change', renderAttendance);
    });
    ['audit-filter-entity', 'audit-search'].forEach(id => {
        const node = document.getElementById(id);
        node?.addEventListener('input', renderAuditLogs);
        node?.addEventListener('change', renderAuditLogs);
    });

    document.getElementById('link-coach-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('coach-email').value.trim();
        const fullName = document.getElementById('coach-full-name').value.trim();
        const phone = document.getElementById('coach-phone').value.trim() || null;
        const btn = document.getElementById('btn-link-coach');
        btn.disabled = true;
        try {
            const res = await window.SAMS_AUTH.rpc('admin_link_coach_by_email', {
                p_email: email,
                p_full_name: fullName,
                p_phone: phone
            });
            e.target.reset();
            showToast(`Linked ${res.full_name} (${res.coach_code}).`);
            await loadAllData();
        } catch (err) {
            showToast(err.message, 'error', 4500);
        } finally {
            btn.disabled = false;
        }
    });

    // Boot: check existing staff session
    (async function boot() {
        try {
            const admin = await verifyAdminAccess();
            if (admin) {
                setAuthenticatedUi(true);
                switchTab('overview');
                await loadAllData();
                return;
            }
        } catch (err) {
            showAlert(loginAlert, err.message || 'Session invalid. Please sign in again.');
        }
        setAuthenticatedUi(false);
    })();
});
