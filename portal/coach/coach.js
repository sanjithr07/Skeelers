document.addEventListener('DOMContentLoaded', () => {
    const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const DEVICE_KEY = 'skeelers_coach_device_uuid_v1';
    const META_KEY = 'skeelers_coach_session_meta_v1';
    const ACTIVE_SCREEN_BACK = {
        locations: null,
        hub: 'locations',
        roster: 'hub',
        slots: 'hub',
        marking: 'slots',
        sync: 'locations'
    };

    const state = {
        profile: null,
        coach: null,
        deviceUuid: getOrCreateDeviceUuid(),
        deviceActive: true,
        screen: 'login',
        prevScreenBeforeUtility: 'locations',
        selectedLocationId: null,
        selectedRosterClassId: null,
        selectedViewClassesLocationId: 'all',
        selectedAttendanceDate: null,
        selectedStatsMonth: null,
        selectedSlot: null,
        selectedClass: null,
        cache: defaultCache(),
        outbox: [],
        syncing: false,
        statsLoading: false
    };

    // DOM refs
    const topbarRight = document.getElementById('coach-topbar-right');
    const syncPill = document.getElementById('btn-sync-pill');
    const syncDot = document.getElementById('sync-status-dot');
    const syncPillText = document.getElementById('sync-pill-text');
    const hamburger = document.getElementById('coach-hamburger');
    const drawer = document.getElementById('coach-drawer');
    const drawerMeta = document.getElementById('coach-drawer-meta');
    const toastEl = document.getElementById('coach-toast');
    const bootLoader = document.getElementById('coach-boot-loader');

    const screens = {
        login: document.getElementById('coach-login-view'),
        locations: document.getElementById('coach-locations-view'),
        hub: document.getElementById('coach-hub-view'),
        roster: document.getElementById('coach-roster-view'),
        slots: document.getElementById('coach-slots-view'),
        marking: document.getElementById('coach-marking-view'),
        sync: document.getElementById('coach-sync-view'),
        students: document.getElementById('coach-students-view'),
        classes: document.getElementById('coach-classes-view'),
        stats: document.getElementById('coach-stats-view')
    };

    const loginForm = document.getElementById('coach-login-form');
    const loginEmail = document.getElementById('coach-login-email');
    const loginPassword = document.getElementById('coach-login-password');
    const loginAlert = document.getElementById('coach-login-alert');
    const loginSubmit = document.getElementById('coach-login-submit');

    let toastTimer = null;
    let toastHideTimer = null;
    let syncDebounceTimer = null;

    // Register Service Worker for PWA offline app shell
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/portal/coach/sw.js', { scope: '/portal/coach/' }).catch(() => {
            // Non-fatal if SW registration fails in restricted context
        });
    }

    function defaultCache() {
        return {
            locations: [],
            classes: [],
            slots: [],
            students: [],
            enrollments: [],
            sessions: [],
            records: [],
            localMarks: {},
            localSessionStates: {},
            monthlyStatsByMonth: {},
            lastSyncedAt: null
        };
    }

    function getOrCreateDeviceUuid() {
        try {
            let id = localStorage.getItem(DEVICE_KEY);
            if (id && /^[0-9a-f-]{36}$/i.test(id)) return id;
            id = (typeof crypto !== 'undefined' && crypto.randomUUID)
                ? crypto.randomUUID()
                : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
                    const r = Math.random() * 16 | 0;
                    const v = c === 'x' ? r : (r & 0x3 | 0x8);
                    return v.toString(16);
                });
            localStorage.setItem(DEVICE_KEY, id);
            return id;
        } catch (_) {
            return '00000000-0000-4000-8000-000000000001';
        }
    }

    function newUuid() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = Math.random() * 16 | 0;
            const v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }

    function cacheKey() {
        return `skeelers_coach_cache_v1_${state.profile?.id || 'anon'}`;
    }

    function outboxKey() {
        return `skeelers_coach_outbox_v1_${state.profile?.id || 'anon'}`;
    }

    function loadLocalState() {
        try {
            const rawCache = localStorage.getItem(cacheKey());
            if (rawCache) {
                state.cache = { ...defaultCache(), ...JSON.parse(rawCache) };
            } else {
                state.cache = defaultCache();
            }
        } catch (_) {
            state.cache = defaultCache();
        }
        if (!state.cache.localMarks) state.cache.localMarks = {};
        if (!state.cache.localSessionStates) state.cache.localSessionStates = {};
        if (!state.cache.monthlyStatsByMonth) state.cache.monthlyStatsByMonth = {};
        try {
            const rawOutbox = localStorage.getItem(outboxKey());
            state.outbox = rawOutbox ? JSON.parse(rawOutbox) : [];
        } catch (_) {
            state.outbox = [];
        }
    }

    function saveCache() {
        try {
            localStorage.setItem(cacheKey(), JSON.stringify(state.cache));
        } catch (_) {
            // Ignore storage quota warnings
        }
    }

    function saveOutbox() {
        try {
            localStorage.setItem(outboxKey(), JSON.stringify(state.outbox));
        } catch (_) {
            // Ignore storage quota warnings
        }
        updateSyncBadge();
    }

    // Timezone helpers (Asia/Kolkata)
    function todayIstIso() {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(new Date());
    }

    function todayIstIsoWeekday() {
        const shortName = new Intl.DateTimeFormat('en-US', {
            timeZone: 'Asia/Kolkata',
            weekday: 'short'
        }).format(new Date());
        const map = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
        return map[shortName] || 1;
    }

    function currentIstMonthYm() {
        return todayIstIso().slice(0, 7);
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

    function shiftIsoDate(isoDate, deltaDays) {
        const [y, m, d] = String(isoDate).split('-').map(Number);
        const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
        return utc.toISOString().slice(0, 10);
    }

    function isoWeekdayFromIsoDate(isoDate) {
        const [y, m, d] = String(isoDate).split('-').map(Number);
        const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
        return utcDay === 0 ? 7 : utcDay; // 1=Mon..7=Sun
    }

    function isoDateDiffDays(laterIso, earlierIso) {
        const [y1, m1, d1] = String(laterIso).split('-').map(Number);
        const [y2, m2, d2] = String(earlierIso).split('-').map(Number);
        const msPerDay = 86400000;
        return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / msPerDay);
    }

    function getAttendanceDateAccess(dateStr) {
        const today = todayIstIso();
        const target = dateStr || today;
        const diff = isoDateDiffDays(today, target);
        if (diff < 0) {
            return {
                editable: false,
                diff,
                reason: 'future',
                badgeClass: 'coach-window-badge--blocked',
                badgeText: 'Future Date · Locked',
                bannerText: 'Future dates cannot be marked in advance.'
            };
        }
        if (diff > 2) {
            return {
                editable: false,
                diff,
                reason: 'expired',
                badgeClass: 'coach-window-badge--readonly',
                badgeText: 'View Only (>2 days)',
                bannerText: 'View only — coaches can only mark or edit attendance for up to 2 days after the class date.'
            };
        }
        return {
            editable: true,
            diff,
            reason: diff === 0 ? 'today' : 'window',
            badgeClass: 'coach-window-badge--editable',
            badgeText: diff === 0 ? 'Today · Editable' : `${diff}d ago · Editable`,
            bannerText: ''
        };
    }

    function formatTime(t) {
        if (!t) return '';
        const [hh, mm] = String(t).split(':').map(Number);
        if (Number.isNaN(hh)) return t;
        const suffix = hh >= 12 ? 'PM' : 'AM';
        const h12 = hh % 12 || 12;
        return `${h12}:${String(mm || 0).padStart(2, '0')} ${suffix}`;
    }

    function formatIstDateTime(isoTs) {
        if (!isoTs) return 'Never';
        const d = new Date(isoTs);
        if (Number.isNaN(d.getTime())) return isoTs;
        return d.toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    function showToast(message, type = 'success', durationMs = 2800) {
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

    function createForwardIcon() {
        const wrap = el('span', 'coach-loc-arrow');
        wrap.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-circle-chevron-right preview-icon"><circle cx="12" cy="12" r="10"/><path d="m10 8 4 4-4 4"/></svg>';
        return wrap;
    }

    function closeDrawer() {
        if (drawer) drawer.hidden = true;
        hamburger?.classList.remove('open');
    }

    hamburger?.addEventListener('click', () => {
        if (!drawer) return;
        const nextHidden = !drawer.hidden;
        drawer.hidden = nextHidden;
        hamburger.classList.toggle('open', !nextHidden);
    });

    function showScreen(name) {
        closeDrawer();
        if (bootLoader) bootLoader.hidden = true;
        const utilityScreens = new Set(['sync', 'students', 'classes', 'stats']);
        if (utilityScreens.has(name) && !utilityScreens.has(state.screen) && state.screen !== 'login') {
            state.prevScreenBeforeUtility = state.screen;
        }
        state.screen = name;
        Object.entries(screens).forEach(([k, node]) => {
            if (node) node.hidden = k !== name;
        });

        const isLoggedIn = name !== 'login';
        if (topbarRight) topbarRight.hidden = !isLoggedIn;
        window.scrollTo({ top: 0, behavior: 'instant' });

        if (name === 'locations') renderLocations();
        if (name === 'hub') renderHub();
        if (name === 'roster') renderRoster();
        if (name === 'slots') renderSlots();
        if (name === 'marking') renderMarking();
        if (name === 'sync') renderSyncDiagnostics();
        if (name === 'students') renderStudentsView();
        if (name === 'classes') renderClassesView();
        if (name === 'stats') {
            if (!state.selectedStatsMonth) state.selectedStatsMonth = currentIstMonthYm();
            renderStats();
            loadMonthlyStats(state.selectedStatsMonth);
        }
    }

    function updateSyncBadge() {
        const pending = state.outbox.filter(op => op.state !== 'failed_permanent').length;
        const failed = state.outbox.filter(op => op.state === 'failed_permanent').length;
        const online = navigator.onLine;

        if (!syncDot || !syncPillText) return;
        syncDot.className = 'coach-dot';

        if (!state.deviceActive) {
            syncDot.classList.add('coach-dot--error');
            syncPillText.textContent = 'Revoked';
        } else if (failed > 0) {
            syncDot.classList.add('coach-dot--error');
            syncPillText.textContent = `${failed} Error`;
        } else if (state.syncing) {
            syncDot.classList.add('coach-dot--pending');
            syncPillText.textContent = 'Syncing...';
        } else if (!online) {
            syncDot.classList.add('coach-dot--offline');
            syncPillText.textContent = pending > 0 ? `Offline (${pending})` : 'Offline';
        } else if (pending > 0) {
            syncDot.classList.add('coach-dot--pending');
            syncPillText.textContent = `Pending (${pending})`;
        } else {
            syncPillText.textContent = 'Synced';
        }
    }

    window.addEventListener('online', () => {
        updateSyncBadge();
        if (state.profile) {
            flushOutbox(false).then(() => pullSnapshot(true));
        }
    });
    window.addEventListener('offline', updateSyncBadge);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && navigator.onLine && state.profile && state.outbox.length > 0) {
            flushOutbox(true);
        }
    });
    setInterval(() => {
        if (navigator.onLine && state.profile && state.outbox.some(o => o.state !== 'failed_permanent')) {
            flushOutbox(true);
        }
    }, 60000);

    function saveSessionMeta(profile, coach) {
        try {
            localStorage.setItem(META_KEY, JSON.stringify({ profile, coach }));
        } catch (_) {
            // Ignore
        }
    }

    function loadSessionMeta() {
        try {
            const raw = localStorage.getItem(META_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    function clearSessionMeta() {
        try {
            localStorage.removeItem(META_KEY);
        } catch (_) {
            // Ignore
        }
    }

    // ------------------------------------------------------------------------
    // AUTH & DEVICE REGISTRATION
    // ------------------------------------------------------------------------
    async function verifyStaffSession() {
        // Offline boot path: allow cached coach session when device has no signal
        if (!navigator.onLine && window.SAMS_AUTH.hasStoredSession()) {
            const cachedMeta = loadSessionMeta();
            if (cachedMeta?.profile) {
                state.profile = cachedMeta.profile;
                state.coach = cachedMeta.coach || null;
                if (drawerMeta) {
                    drawerMeta.textContent = `${state.profile.full_name} · ${state.coach?.coach_code || state.profile.role.toUpperCase()}`;
                }
                loadLocalState();
                return state.profile;
            }
        }

        const user = await window.SAMS_AUTH.getCurrentUser();
        if (!user) return null;

        const profiles = await window.SAMS_AUTH.rest(
            `staff_profiles?auth_user_id=eq.${encodeURIComponent(user.id)}&select=id,role,full_name,email,active`
        );
        const profile = Array.isArray(profiles) ? profiles[0] : null;
        if (!profile || !profile.active || !['coach', 'admin'].includes(profile.role)) {
            clearSessionMeta();
            await window.SAMS_AUTH.signOut();
            throw new Error('Active coach or administrator account required.');
        }

        const coaches = await window.SAMS_AUTH.rest(
            `coaches?profile_id=eq.${encodeURIComponent(profile.id)}&select=id,coach_code,full_name,active`
        );
        const coach = Array.isArray(coaches) ? coaches[0] : null;
        if (coach && !coach.active) {
            clearSessionMeta();
            await window.SAMS_AUTH.signOut();
            throw new Error('This coach account has been deactivated.');
        }

        state.profile = profile;
        state.coach = coach;
        saveSessionMeta(profile, coach);
        if (drawerMeta) {
            drawerMeta.textContent = `${profile.full_name} · ${coach?.coach_code || profile.role.toUpperCase()}`;
        }

        loadLocalState();

        // Register browser/phone installation UUID
        if (navigator.onLine) {
            try {
                const reg = await window.SAMS_AUTH.rpc('register_device', {
                    p_device_uuid: state.deviceUuid,
                    p_device_name: navigator.platform || 'Coach Web App',
                    p_app_version: 'web-1.0.0'
                });
                state.deviceActive = reg?.status !== 'revoked';
            } catch (_) {
                // Keep optimistic if offline/transient
            }
        }
        return profile;
    }

    // ------------------------------------------------------------------------
    // SYNC: PULL SNAPSHOT & FLUSH DURABLE OUTBOX
    // ------------------------------------------------------------------------
    async function pullSnapshot(silent = false) {
        if (!navigator.onLine || !state.profile) return;
        const today = todayIstIso();
        const windowStart = shiftIsoDate(today, -30);

        try {
            const [locations, classes, slots, students, enrollments, sessions] = await Promise.all([
                window.SAMS_AUTH.rest('locations?active=eq.true&select=*&order=name.asc'),
                window.SAMS_AUTH.rest('classes?active=eq.true&select=*&order=name.asc'),
                window.SAMS_AUTH.rest('class_slots?active=eq.true&select=*&order=day_of_week.asc,start_time.asc'),
                window.SAMS_AUTH.rest('students_with_age?active=eq.true&select=id,student_code,full_name,age_years,occupation_status,school_name,college_name&order=full_name.asc'),
                window.SAMS_AUTH.rest('class_students?active=eq.true&select=id,class_id,student_id,active'),
                window.SAMS_AUTH.rest(`attendance_sessions?session_date=gte.${windowStart}&session_date=lte.${today}&select=*`)
            ]);

            let records = [];
            if (Array.isArray(sessions) && sessions.length > 0) {
                const ids = sessions.map(s => s.id).join(',');
                records = await window.SAMS_AUTH.rest(
                    `attendance_records?session_id=in.(${ids})&select=*`
                );
            }

            state.cache.locations = locations || [];
            state.cache.classes = classes || [];
            state.cache.slots = slots || [];
            state.cache.students = students || [];
            state.cache.enrollments = enrollments || [];
            state.cache.sessions = sessions || [];
            state.cache.records = records || [];
            state.cache.lastSyncedAt = new Date().toISOString();

            // Reconcile server attendance records into localMarks unless pending locally
            const sesMap = new Map(state.cache.sessions.map(s => [s.id, s]));
            const pendingKeys = new Set(
                state.outbox
                    .filter(op => op.kind === 'attendance')
                    .map(op => `${op.class_id}|${op.slot_id || ''}|${op.session_date}|${op.student_id}`)
            );
            const pendingSessionKeys = new Set(
                state.outbox
                    .filter(op => op.kind === 'session_status')
                    .map(op => `${op.class_id}|${op.slot_id || ''}|${op.session_date}`)
            );

            // Clear stale synced session states inside the pulled window
            Object.keys(state.cache.localSessionStates).forEach(k => {
                if (!pendingSessionKeys.has(k) && state.cache.localSessionStates[k]?.syncState === 'synced') {
                    const keyDate = k.split('|')[2];
                    if (keyDate && keyDate >= windowStart && keyDate <= today) {
                        delete state.cache.localSessionStates[k];
                    }
                }
            });

            state.cache.sessions.forEach(ses => {
                const sKey = `${ses.class_id}|${ses.slot_id || ''}|${ses.session_date}`;
                if (pendingSessionKeys.has(sKey)) return;
                const existing = state.cache.localSessionStates[sKey];
                if (ses.status !== 'cancelled') {
                    state.cache.localSessionStates[sKey] = {
                        status: ses.status,
                        notes: ses.notes || '',
                        syncState: 'synced'
                    };
                } else if (!existing || existing.status === 'cancelled') {
                    state.cache.localSessionStates[sKey] = {
                        status: 'cancelled',
                        notes: ses.notes || 'Class cancelled / suspended',
                        syncState: 'synced'
                    };
                }
            });

            // Clear stale synced marks inside the pulled window that were unmarked/deleted on the server
            Object.keys(state.cache.localMarks).forEach(k => {
                if (!pendingKeys.has(k) && state.cache.localMarks[k]?.syncState === 'synced') {
                    const keyDate = k.split('|')[2];
                    if (keyDate && keyDate >= windowStart && keyDate <= today) {
                        delete state.cache.localMarks[k];
                    }
                }
            });

            state.cache.records.forEach(rec => {
                const ses = sesMap.get(rec.session_id);
                if (!ses) return;
                const markKey = `${ses.class_id}|${ses.slot_id || ''}|${ses.session_date}|${rec.student_id}`;
                if (!pendingKeys.has(markKey)) {
                    state.cache.localMarks[markKey] = {
                        status: rec.status,
                        version: rec.version,
                        syncState: 'synced',
                        marked_at: rec.marked_at
                    };
                }
            });

            saveCache();
            updateSyncBadge();
            refreshCurrentScreen();
            if (!silent) showToast('Roster & attendance synced.');
        } catch (err) {
            if (!silent) showToast(err.message || 'Sync refresh failed.', 'error', 3500);
        }
    }

    async function loadAttendanceForDate(dateStr) {
        if (!navigator.onLine || !state.profile || !dateStr) return;
        try {
            const sessions = await window.SAMS_AUTH.rest(
                `attendance_sessions?session_date=eq.${encodeURIComponent(dateStr)}&select=*`
            );
            let records = [];
            if (Array.isArray(sessions) && sessions.length > 0) {
                const ids = sessions.map(s => s.id).join(',');
                records = await window.SAMS_AUTH.rest(
                    `attendance_records?session_id=in.(${ids})&select=*`
                );
            }

            const sesMap = new Map((sessions || []).map(s => [s.id, s]));
            const pendingKeys = new Set(
                state.outbox
                    .filter(op => op.kind === 'attendance')
                    .map(op => `${op.class_id}|${op.slot_id || ''}|${op.session_date}|${op.student_id}`)
            );
            const pendingSessionKeys = new Set(
                state.outbox
                    .filter(op => op.kind === 'session_status')
                    .map(op => `${op.class_id}|${op.slot_id || ''}|${op.session_date}`)
            );

            Object.keys(state.cache.localSessionStates).forEach(k => {
                if (!pendingSessionKeys.has(k) && state.cache.localSessionStates[k]?.syncState === 'synced' && k.split('|')[2] === dateStr) {
                    delete state.cache.localSessionStates[k];
                }
            });

            (sessions || []).forEach(ses => {
                const sKey = `${ses.class_id}|${ses.slot_id || ''}|${ses.session_date}`;
                if (pendingSessionKeys.has(sKey)) return;
                const existing = state.cache.localSessionStates[sKey];
                if (ses.status !== 'cancelled') {
                    state.cache.localSessionStates[sKey] = {
                        status: ses.status,
                        notes: ses.notes || '',
                        syncState: 'synced'
                    };
                } else if (!existing || existing.status === 'cancelled') {
                    state.cache.localSessionStates[sKey] = {
                        status: 'cancelled',
                        notes: ses.notes || 'Class cancelled / suspended',
                        syncState: 'synced'
                    };
                }
            });

            Object.keys(state.cache.localMarks).forEach(k => {
                if (!pendingKeys.has(k) && state.cache.localMarks[k]?.syncState === 'synced' && k.split('|')[2] === dateStr) {
                    delete state.cache.localMarks[k];
                }
            });

            (records || []).forEach(rec => {
                const ses = sesMap.get(rec.session_id);
                if (!ses) return;
                const markKey = `${ses.class_id}|${ses.slot_id || ''}|${ses.session_date}|${rec.student_id}`;
                if (!pendingKeys.has(markKey)) {
                    state.cache.localMarks[markKey] = {
                        status: rec.status,
                        version: rec.version,
                        syncState: 'synced',
                        marked_at: rec.marked_at
                    };
                }
            });

            saveCache();
            if ((state.screen === 'slots' || state.screen === 'marking') && state.selectedAttendanceDate === dateStr) {
                refreshCurrentScreen();
            }
        } catch (_) {
            // Fall back silently to locally cached data if offline/transient error
        }
    }

    async function loadMonthlyStats(monthYm) {
        const targetYm = monthYm || currentIstMonthYm();
        if (!navigator.onLine || !state.profile) {
            renderStats();
            return;
        }
        state.statsLoading = true;
        renderStats();
        try {
            const data = await window.SAMS_AUTH.rpc('coach_monthly_stats', {
                p_month: `${targetYm}-01`
            });
            if (data) {
                state.cache.monthlyStatsByMonth[targetYm] = data;
                saveCache();
            }
        } catch (err) {
            showToast(err.message || 'Could not load monthly stats.', 'error', 3500);
        } finally {
            state.statsLoading = false;
            if (state.screen === 'stats') {
                renderStats();
            }
        }
    }

    async function flushOutbox(silent = false) {
        if (state.syncing || !navigator.onLine || !state.profile || !state.deviceActive) return;

        const rosterOps = state.outbox.filter(op => op.kind === 'roster' && op.state !== 'failed_permanent');
        const attOps = state.outbox.filter(op => op.kind === 'attendance' && op.state !== 'failed_permanent');
        const sessionOps = state.outbox.filter(op => op.kind === 'session_status' && op.state !== 'failed_permanent');

        if (rosterOps.length === 0 && attOps.length === 0 && sessionOps.length === 0) return;

        state.syncing = true;
        updateSyncBadge();

        try {
            // 1. Drain roster add/remove operations first so central DB matches before attendance
            for (const op of rosterOps) {
                try {
                    await window.SAMS_AUTH.rpc('upsert_class_student', {
                        p_class_id: op.class_id,
                        p_student_id: op.student_id,
                        p_active: op.active,
                        p_device_uuid: state.deviceUuid
                    });
                    state.outbox = state.outbox.filter(item => item.id !== op.id);
                    saveOutbox();
                } catch (err) {
                    if (err.status === 401) {
                        showToast('Session expired. Sign in again — pending changes are preserved.', 'error', 4500);
                        showScreen('login');
                        return;
                    }
                    op.state = 'failed_permanent';
                    op.error = err.message;
                    saveOutbox();
                }
            }

            // 2a. Reopen any restored classes before applying attendance ops
            const applySessionOp = async (op) => {
                const sKey = `${op.class_id}|${op.slot_id || ''}|${op.session_date}`;
                try {
                    const res = await window.SAMS_AUTH.rpc('set_attendance_session_cancelled', {
                        p_location_id: op.location_id,
                        p_class_id: op.class_id,
                        p_slot_id: op.slot_id,
                        p_session_date: op.session_date,
                        p_cancelled: !!op.cancelled,
                        p_reason: op.reason || null,
                        p_device_uuid: state.deviceUuid
                    });
                    state.cache.localSessionStates[sKey] = {
                        status: res?.status || (op.cancelled ? 'cancelled' : 'open'),
                        notes: res?.notes || op.reason || '',
                        syncState: 'synced'
                    };
                    delete state.cache.monthlyStatsByMonth[String(op.session_date).slice(0, 7)];
                    state.outbox = state.outbox.filter(item => item.id !== op.id);
                    saveCache();
                    saveOutbox();
                } catch (err) {
                    if (err.status === 401) {
                        showToast('Session expired. Sign in again — pending changes are preserved.', 'error', 4500);
                        showScreen('login');
                        throw err;
                    }
                    op.state = 'failed_permanent';
                    op.error = err.message;
                    if (state.cache.localSessionStates[sKey]) {
                        state.cache.localSessionStates[sKey].syncState = 'failed';
                    }
                    saveCache();
                    saveOutbox();
                }
            };

            for (const op of sessionOps.filter(o => !o.cancelled)) {
                await applySessionOp(op);
            }

            // 2b. Batch attendance operations via idempotent sync_attendance_batch
            if (attOps.length > 0) {
                const payloadOps = attOps.map(op => ({
                    operation_id: op.operation_id,
                    location_id: op.location_id,
                    class_id: op.class_id,
                    slot_id: op.slot_id,
                    session_date: op.session_date,
                    starts_at: op.starts_at || null,
                    student_id: op.student_id,
                    status: op.status,
                    expected_version: op.expected_version ?? null,
                    marked_at: op.marked_at
                }));

                const res = await window.SAMS_AUTH.rpc('sync_attendance_batch', {
                    p_device_uuid: state.deviceUuid,
                    p_operations: payloadOps
                });

                const results = Array.isArray(res?.results) ? res.results : [];
                const resultByOpId = new Map(results.map(r => [r.operation_id, r]));

                for (const op of attOps) {
                    const outcome = resultByOpId.get(op.operation_id);
                    if (!outcome) continue;

                    const markKey = `${op.class_id}|${op.slot_id || ''}|${op.session_date}|${op.student_id}`;
                    if (outcome.result_status === 'applied' || outcome.result_status === 'duplicate') {
                        const finalStatus = outcome.status !== undefined ? outcome.status : op.status;
                        if (!finalStatus || finalStatus === 'unmarked') {
                            delete state.cache.localMarks[markKey];
                        } else {
                            state.cache.localMarks[markKey] = {
                                status: finalStatus,
                                version: outcome.version || 1,
                                syncState: 'synced',
                                marked_at: op.marked_at
                            };
                        }
                        state.outbox = state.outbox.filter(item => item.id !== op.id);
                    } else if (outcome.result_status === 'conflict') {
                        op.state = 'failed_permanent';
                        op.error = `Conflict: server has ${outcome.server_status} (v${outcome.server_version})`;
                        op.server_version = outcome.server_version;
                        if (state.cache.localMarks[markKey]) {
                            state.cache.localMarks[markKey].syncState = 'failed';
                        }
                    } else {
                        op.state = 'failed_permanent';
                        op.error = outcome.message || outcome.error_code || 'Rejected by server';
                        if (state.cache.localMarks[markKey]) {
                            state.cache.localMarks[markKey].syncState = 'failed';
                        }
                    }
                }
                state.cache.lastSyncedAt = new Date().toISOString();
                saveCache();
                saveOutbox();
            }

            // 3. Apply cancelled session statuses after attendance ops
            for (const op of sessionOps.filter(o => o.cancelled)) {
                await applySessionOp(op);
            }

            if (!silent) {
                const remainingFailed = state.outbox.filter(o => o.state === 'failed_permanent').length;
                if (remainingFailed > 0) {
                    showToast(`${remainingFailed} operation(s) need review in Sync Status.`, 'error', 4000);
                } else {
                    showToast('All changes synced.');
                }
            }
        } catch (err) {
            if (String(err.message || '').toLowerCase().includes('revoked')) {
                state.deviceActive = false;
                showToast('This device has been revoked by Admin.', 'error', 5000);
            } else if (err.status === 401) {
                showToast('Session expired. Sign in again — pending changes are safe.', 'error', 4500);
                showScreen('login');
            } else if (!silent) {
                showToast(err.message || 'Sync will retry automatically.', 'error', 3500);
            }
        } finally {
            state.syncing = false;
            updateSyncBadge();
            refreshCurrentScreen();
        }
    }

    function scheduleAutoSync() {
        clearTimeout(syncDebounceTimer);
        if (!navigator.onLine) return;
        syncDebounceTimer = setTimeout(() => {
            flushOutbox(true);
        }, 400);
    }

    function refreshCurrentScreen() {
        if (state.screen === 'locations') renderLocations();
        if (state.screen === 'hub') renderHub();
        if (state.screen === 'roster') renderRoster();
        if (state.screen === 'slots') renderSlots();
        if (state.screen === 'marking') renderMarking();
        if (state.screen === 'sync') renderSyncDiagnostics();
        if (state.screen === 'students') renderStudentsView();
        if (state.screen === 'classes') renderClassesView();
        if (state.screen === 'stats') renderStats();
    }

    // ------------------------------------------------------------------------
    // SCREEN RENDERERS
    // ------------------------------------------------------------------------
    function renderLocations() {
        document.getElementById('coach-greeting-code').textContent =
            state.coach?.coach_code || state.profile?.role?.toUpperCase() || 'COACH';
        document.getElementById('coach-greeting-name').textContent =
            `Hi, ${state.profile?.full_name || 'Coach'}`;

        const list = document.getElementById('coach-locations-list');
        list.innerHTML = '';

        if (state.cache.locations.length === 0) {
            list.appendChild(el('p', 'coach-empty', 'No training locations available. Tap Sync if you just came online.'));
            return;
        }

        state.cache.locations.forEach(loc => {
            const locClasses = state.cache.classes.filter(c => c.location_id === loc.id);
            const locSlotCount = state.cache.slots.filter(sl => locClasses.some(c => c.id === sl.class_id)).length;
            const clsIds = new Set(locClasses.map(c => c.id));
            const enrolledStuIds = new Set(
                state.cache.enrollments.filter(e => e.active && clsIds.has(e.class_id)).map(e => e.student_id)
            );

            const card = el('button', 'coach-loc-card');
            card.type = 'button';
            const left = el('div');
            left.appendChild(el('span', 'coach-loc-name', loc.name));
            left.appendChild(el('span', 'coach-loc-meta', `${locSlotCount} class slot(s) · ${enrolledStuIds.size} student(s)`));
            card.append(left, createForwardIcon());
            card.addEventListener('click', () => {
                state.selectedLocationId = loc.id;
                showScreen('hub');
            });
            list.appendChild(card);
        });
    }

    function renderHub() {
        const loc = state.cache.locations.find(l => l.id === state.selectedLocationId);
        if (!loc) {
            showScreen('locations');
            return;
        }
        document.getElementById('hub-location-code').textContent = loc.code;
        document.getElementById('hub-location-name').textContent = loc.name;
    }

    function renderRoster() {
        const loc = state.cache.locations.find(l => l.id === state.selectedLocationId);
        const locClasses = state.cache.classes.filter(c => c.location_id === state.selectedLocationId);
        document.getElementById('roster-location-label').textContent = loc ? loc.name : 'Location';

        const tabsEl = document.getElementById('roster-class-tabs');
        tabsEl.innerHTML = '';

        if (locClasses.length === 0) {
            document.getElementById('roster-enrolled-list').innerHTML = '';
            document.getElementById('roster-available-list').innerHTML = '';
            document.getElementById('roster-enrolled-count').textContent = '0';
            document.getElementById('roster-enrolled-list').appendChild(
                el('p', 'coach-empty', 'No active classes at this location yet. Ask Admin to create one.')
            );
            return;
        }

        if (!locClasses.some(c => c.id === state.selectedRosterClassId)) {
            state.selectedRosterClassId = locClasses[0].id;
        }

        locClasses.forEach(cls => {
            const btn = el('button', `coach-pill-btn${cls.id === state.selectedRosterClassId ? ' is-active' : ''}`, cls.name);
            btn.type = 'button';
            btn.addEventListener('click', () => {
                state.selectedRosterClassId = cls.id;
                renderRoster();
            });
            tabsEl.appendChild(btn);
        });

        const currentClass = locClasses.find(c => c.id === state.selectedRosterClassId);
        const enrolledSet = new Set(
            state.cache.enrollments
                .filter(e => e.class_id === currentClass.id && e.active)
                .map(e => e.student_id)
        );

        const enrolledStudents = state.cache.students.filter(s => enrolledSet.has(s.id));
        const q = (document.getElementById('roster-search-input')?.value || '').trim().toLowerCase();
        const availableStudents = state.cache.students
            .filter(s => !enrolledSet.has(s.id))
            .filter(s => !q || s.full_name.toLowerCase().includes(q) || s.student_code.toLowerCase().includes(q));

        document.getElementById('roster-enrolled-title').textContent = `${currentClass.name} Roster`;
        document.getElementById('roster-enrolled-count').textContent = String(enrolledStudents.length);

        const enrolledList = document.getElementById('roster-enrolled-list');
        enrolledList.innerHTML = '';
        if (enrolledStudents.length === 0) {
            enrolledList.appendChild(el('p', 'coach-empty', 'No students enrolled in this class yet.'));
        } else {
            enrolledStudents.forEach(stu => {
                const row = el('div', 'coach-list-row');
                const main = el('div', 'coach-row-main');
                main.appendChild(el('span', 'coach-row-name', stu.full_name));
                main.appendChild(el('span', 'coach-row-sub', `${stu.student_code} · Age ${stu.age_years ?? '—'}`));
                const rmBtn = el('button', 'coach-tap-btn coach-tap-btn--danger', 'Remove');
                rmBtn.type = 'button';
                rmBtn.addEventListener('click', () => mutateClassEnrollment(currentClass.id, stu, false));
                row.append(main, rmBtn);
                enrolledList.appendChild(row);
            });
        }

        const availList = document.getElementById('roster-available-list');
        availList.innerHTML = '';
        if (availableStudents.length === 0) {
            availList.appendChild(el('p', 'coach-empty', q ? 'No matching students found.' : 'All active students are already in this class.'));
        } else {
            availableStudents.slice(0, 40).forEach(stu => {
                const row = el('div', 'coach-list-row');
                const main = el('div', 'coach-row-main');
                main.appendChild(el('span', 'coach-row-name', stu.full_name));
                main.appendChild(el('span', 'coach-row-sub', `${stu.student_code} · Age ${stu.age_years ?? '—'}`));
                const addBtn = el('button', 'coach-tap-btn', '+ Add');
                addBtn.type = 'button';
                addBtn.addEventListener('click', () => mutateClassEnrollment(currentClass.id, stu, true));
                row.append(main, addBtn);
                availList.appendChild(row);
            });
        }
    }

    function mutateClassEnrollment(classId, stu, isAdding) {
        // Optimistically update local cache immediately
        const existingIdx = state.cache.enrollments.findIndex(
            e => e.class_id === classId && e.student_id === stu.id
        );
        if (isAdding) {
            if (existingIdx >= 0) {
                state.cache.enrollments[existingIdx].active = true;
            } else {
                state.cache.enrollments.push({ id: newUuid(), class_id: classId, student_id: stu.id, active: true });
            }
        } else if (existingIdx >= 0) {
            state.cache.enrollments.splice(existingIdx, 1);
        }
        saveCache();

        // Replace any queued roster op for same (class_id, student_id) or append
        state.outbox = state.outbox.filter(
            op => !(op.kind === 'roster' && op.class_id === classId && op.student_id === stu.id && op.state !== 'failed_permanent')
        );
        state.outbox.push({
            id: newUuid(),
            kind: 'roster',
            class_id: classId,
            student_id: stu.id,
            student_name: stu.full_name,
            active: isAdding,
            state: 'pending',
            created_at: new Date().toISOString()
        });
        saveOutbox();
        renderRoster();
        showToast(isAdding ? `${stu.full_name} added` : `${stu.full_name} removed`);
        scheduleAutoSync();
    }

    function renderSlots() {
        const loc = state.cache.locations.find(l => l.id === state.selectedLocationId);
        const locClasses = state.cache.classes.filter(c => c.location_id === state.selectedLocationId);
        const clsMap = new Map(locClasses.map(c => [c.id, c]));
        const todayStr = todayIstIso();
        if (!state.selectedAttendanceDate) {
            state.selectedAttendanceDate = todayStr;
        }
        const selectedDate = state.selectedAttendanceDate;
        const selectedWd = isoWeekdayFromIsoDate(selectedDate);
        const access = getAttendanceDateAccess(selectedDate);

        document.getElementById('slots-location-label').textContent = loc ? loc.name : 'Location';
        document.getElementById('slots-today-label').textContent = `${DAYS[selectedWd]} · ${selectedDate} (IST)`;

        const dateInput = document.getElementById('slots-date-input');
        if (dateInput) {
            dateInput.max = todayStr;
            if (dateInput.value !== selectedDate) dateInput.value = selectedDate;
        }

        const todayBtn = document.getElementById('btn-date-today');
        if (todayBtn) {
            todayBtn.classList.toggle('is-active', selectedDate === todayStr);
        }

        const badgeEl = document.getElementById('slots-window-badge');
        if (badgeEl) {
            badgeEl.className = `coach-window-badge ${access.badgeClass}`;
            badgeEl.textContent = access.badgeText;
        }

        const list = document.getElementById('coach-slots-list');
        list.innerHTML = '';

        if (access.reason === 'future') {
            list.appendChild(el('p', 'coach-empty', 'Future dates cannot be marked in advance. Pick today or a past date.'));
            return;
        }

        const slots = state.cache.slots
            .filter(sl => clsMap.has(sl.class_id) && sl.day_of_week === selectedWd)
            .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));

        if (slots.length === 0) {
            list.appendChild(el('p', 'coach-empty', `No classes scheduled on ${DAYS[selectedWd]} (${selectedDate}) at this location.`));
            return;
        }

        slots.forEach(sl => {
            const cls = clsMap.get(sl.class_id);
            const enrolledIds = state.cache.enrollments
                .filter(e => e.class_id === cls.id && e.active)
                .map(e => e.student_id);
            const sesState = getSlotSessionState(cls.id, sl.id, selectedDate);
            const isCancelled = sesState.status === 'cancelled';

            let markedCount = 0;
            enrolledIds.forEach(stuId => {
                const mk = `${cls.id}|${sl.id}|${selectedDate}|${stuId}`;
                if (state.cache.localMarks[mk]?.status) markedCount++;
            });

            const isToday = selectedDate === todayStr;
            const cardClass = `coach-slot-card${isCancelled ? ' coach-slot-card--cancelled' : (isToday ? ' coach-slot-card--today' : '')}`;
            const card = el('button', cardClass);
            card.type = 'button';
            const left = el('div');

            const titleRow = el('div');
            const nameSpan = el('span', 'coach-loc-name', sl.label || `${DAYS[sl.day_of_week]} ${formatTime(sl.start_time)}`);
            nameSpan.style.display = 'inline';
            titleRow.appendChild(nameSpan);
            if (isCancelled) {
                titleRow.appendChild(el('span', 'coach-cancelled-badge', 'Cancelled'));
            } else if (isToday) {
                titleRow.appendChild(el('span', 'coach-today-badge', 'Today'));
            }

            const modeText = access.editable ? '' : ' · View only';
            const metaText = isCancelled
                ? `${cls.name} · ${enrolledIds.length} student(s) · Class cancelled${sesState.syncState === 'pending' ? ' (Pending sync)' : ''}`
                : `${cls.name} · ${enrolledIds.length} student(s) · ${markedCount} marked${modeText}`;
            left.appendChild(titleRow);
            left.appendChild(el('span', 'coach-loc-meta', metaText));

            card.append(left, createForwardIcon());
            card.addEventListener('click', () => {
                state.selectedClass = cls;
                state.selectedSlot = sl;
                document.getElementById('marking-confirm-bar').hidden = true;
                document.getElementById('marking-cancel-bar').hidden = true;
                showScreen('marking');
            });
            list.appendChild(card);
        });
    }

    function getSlotSessionState(classId, slotId, dateStr) {
        const key = `${classId}|${slotId || ''}|${dateStr}`;
        return state.cache.localSessionStates[key] || { status: 'open', notes: '', syncState: null };
    }

    function renderMarking() {
        const loc = state.cache.locations.find(l => l.id === state.selectedLocationId);
        const cls = state.selectedClass;
        const sl = state.selectedSlot;
        if (!cls || !sl) {
            showScreen('slots');
            return;
        }
        const targetDate = state.selectedAttendanceDate || todayIstIso();
        const access = getAttendanceDateAccess(targetDate);
        const sesState = getSlotSessionState(cls.id, sl.id, targetDate);
        const isCancelled = sesState.status === 'cancelled';

        document.getElementById('marking-eyebrow').textContent = `${loc?.name || ''} · ${cls.name}`;
        document.getElementById('marking-title').textContent = sl.label || `${DAYS[sl.day_of_week]} ${formatTime(sl.start_time)}`;
        document.getElementById('marking-date-sub').textContent =
            `Session Date: ${targetDate} (IST)${isCancelled ? ' · Cancelled' : (access.editable ? '' : ' · View Only')}`;

        const banner = document.getElementById('marking-readonly-banner');
        if (banner) {
            banner.hidden = access.editable;
            banner.textContent = access.bannerText;
        }

        const cancelledBanner = document.getElementById('marking-cancelled-banner');
        const cancelledReasonEl = document.getElementById('marking-cancelled-reason');
        const restoreBtn = document.getElementById('btn-restore-class');
        if (cancelledBanner) cancelledBanner.hidden = !isCancelled;
        if (cancelledReasonEl) {
            const note = sesState.notes || 'Class cancelled / suspended.';
            cancelledReasonEl.textContent = sesState.syncState === 'pending'
                ? `${note} (Saved locally · Pending sync)`
                : note;
        }
        if (restoreBtn) restoreBtn.hidden = !(isCancelled && access.editable);

        const canEditMarks = access.editable && !isCancelled;
        const markAllBtn = document.getElementById('btn-mark-all-present');
        const cancelClassBtn = document.getElementById('btn-cancel-class');
        if (markAllBtn) markAllBtn.hidden = !canEditMarks;
        if (cancelClassBtn) cancelClassBtn.hidden = !canEditMarks;
        if (!canEditMarks) {
            document.getElementById('marking-confirm-bar').hidden = true;
            document.getElementById('marking-cancel-bar').hidden = true;
        }

        const enrolledIds = new Set(
            state.cache.enrollments.filter(e => e.class_id === cls.id && e.active).map(e => e.student_id)
        );
        const rostered = state.cache.students.filter(s => enrolledIds.has(s.id));

        const q = (document.getElementById('marking-search')?.value || '').trim().toLowerCase();
        const visibleRoster = rostered.filter(s =>
            !q || s.full_name.toLowerCase().includes(q) || s.student_code.toLowerCase().includes(q)
        );

        let present = 0;
        let absent = 0;
        let excused = 0;

        rostered.forEach(s => {
            const k = `${cls.id}|${sl.id}|${targetDate}|${s.id}`;
            const st = state.cache.localMarks[k]?.status;
            if (st === 'present') present++;
            if (st === 'absent') absent++;
            if (st === 'excused') excused++;
        });

        document.getElementById('sum-total').textContent = String(rostered.length);
        document.getElementById('sum-present').textContent = String(present);
        document.getElementById('sum-absent').textContent = String(absent);
        document.getElementById('sum-excused').textContent = String(excused);

        const list = document.getElementById('marking-roster-list');
        list.innerHTML = '';

        if (visibleRoster.length === 0) {
            list.appendChild(el('p', 'coach-empty', rostered.length === 0 ? 'No students enrolled in this class yet. Use Edit Students List first.' : 'No matching student.'));
            return;
        }

        visibleRoster.forEach(stu => {
            const markKey = `${cls.id}|${sl.id}|${targetDate}|${stu.id}`;
            const mark = state.cache.localMarks[markKey];
            const status = mark?.status || null;
            const syncState = mark?.syncState || null;

            const card = el('div', 'coach-mark-card');
            const left = el('div', 'coach-row-main');
            left.appendChild(el('span', 'coach-row-name', stu.full_name));
            left.appendChild(el('span', 'coach-row-sub', `${stu.student_code} · Age ${stu.age_years ?? '—'}`));

            if (syncState) {
                const tagText = syncState === 'synced'
                    ? 'Synced'
                    : syncState === 'failed'
                        ? 'Sync failed — check Sync Status'
                        : (status ? 'Saved locally · Pending sync' : 'Unmarked · Pending sync');
                left.appendChild(el('span', `coach-sync-tag coach-sync-tag--${syncState}`, tagText));
            }

            const btnGroup = el('div', 'coach-status-group');
            const mkBtn = (letter, val, activeClass, label) => {
                const b = el('button', `coach-att-btn${status === val ? ' ' + activeClass : ''}`, letter);
                b.type = 'button';
                b.disabled = !canEditMarks;
                b.setAttribute('aria-label', `${stu.full_name}: ${label}`);
                b.addEventListener('click', () => markStudentLocal(stu, val));
                return b;
            };

            btnGroup.append(
                mkBtn('P', 'present', 'is-present', 'Present'),
                mkBtn('A', 'absent', 'is-absent', 'Absent'),
                mkBtn('E', 'excused', 'is-excused', 'Excused')
            );

            card.append(left, btnGroup);
            list.appendChild(card);
        });
    }

    function setClassCancelledLocal(cancelled, reason = '') {
        const cls = state.selectedClass;
        const sl = state.selectedSlot;
        if (!cls || !sl) return;
        const targetDate = state.selectedAttendanceDate || todayIstIso();
        const access = getAttendanceDateAccess(targetDate);
        if (!access.editable) {
            showToast(access.bannerText || 'Session for this date cannot be modified.', 'error', 3200);
            return;
        }

        const cleanReason = String(reason || '').trim() || (cancelled ? 'Class cancelled / suspended' : '');
        const sKey = `${cls.id}|${sl.id}|${targetDate}`;

        state.outbox = state.outbox.filter(
            op => !(op.kind === 'session_status'
                && op.class_id === cls.id
                && op.slot_id === sl.id
                && op.session_date === targetDate
                && op.state !== 'failed_permanent')
        );

        state.cache.localSessionStates[sKey] = {
            status: cancelled ? 'cancelled' : 'open',
            notes: cleanReason,
            syncState: 'pending'
        };
        delete state.cache.monthlyStatsByMonth[targetDate.slice(0, 7)];
        saveCache();

        state.outbox.push({
            id: newUuid(),
            kind: 'session_status',
            location_id: state.selectedLocationId,
            class_id: cls.id,
            slot_id: sl.id,
            session_date: targetDate,
            class_name: cls.name,
            slot_label: sl.label || `${DAYS[sl.day_of_week]} ${formatTime(sl.start_time)}`,
            cancelled: !!cancelled,
            reason: cleanReason || null,
            state: 'pending',
            created_at: new Date().toISOString()
        });
        saveOutbox();
        renderMarking();
        showToast(cancelled ? 'Class marked as cancelled.' : 'Class restored.');
        scheduleAutoSync();
    }

    function markStudentLocal(stu, clickedStatus, forceStatus = false) {
        const cls = state.selectedClass;
        const sl = state.selectedSlot;
        if (!cls || !sl) return;
        const targetDate = state.selectedAttendanceDate || todayIstIso();
        const access = getAttendanceDateAccess(targetDate);
        if (!access.editable) {
            showToast(access.bannerText || 'Attendance for this date cannot be edited.', 'error', 3200);
            return;
        }
        if (getSlotSessionState(cls.id, sl.id, targetDate).status === 'cancelled') {
            showToast('This class is marked cancelled. Restore class first to mark attendance.', 'error', 3200);
            return;
        }
        const markKey = `${cls.id}|${sl.id}|${targetDate}|${stu.id}`;
        const prevMark = state.cache.localMarks[markKey];
        const nowIso = new Date().toISOString();
        const startsAtIso = sl.start_time
            ? `${targetDate}T${String(sl.start_time).slice(0, 8)}+05:30`
            : nowIso;

        // Clicking the already-selected status toggles it off (unmarks) unless forced
        const isUnmark = !forceStatus && prevMark?.status === clickedStatus;
        const targetStatus = isUnmark ? 'unmarked' : clickedStatus;

        // Deduplicate any pending unsent outbox op for the same student/slot/date
        state.outbox = state.outbox.filter(
            op => !(op.kind === 'attendance'
                && op.class_id === cls.id
                && op.slot_id === sl.id
                && op.session_date === targetDate
                && op.student_id === stu.id
                && op.state !== 'failed_permanent')
        );

        if (isUnmark && prevMark?.version == null) {
            // Never reached server yet — simply clear local state and cancel pending upload
            delete state.cache.localMarks[markKey];
            saveCache();
            saveOutbox();
            renderMarking();
            return;
        }

        // Write synchronously to local cache BEFORE updating UI
        state.cache.localMarks[markKey] = {
            status: isUnmark ? null : targetStatus,
            version: prevMark?.version ?? null,
            syncState: 'pending',
            marked_at: nowIso
        };
        saveCache();

        state.outbox.push({
            id: newUuid(),
            kind: 'attendance',
            operation_id: newUuid(),
            location_id: state.selectedLocationId,
            class_id: cls.id,
            slot_id: sl.id,
            session_date: targetDate,
            starts_at: startsAtIso,
            student_id: stu.id,
            student_name: stu.full_name,
            status: targetStatus,
            expected_version: prevMark?.version ?? null,
            marked_at: nowIso,
            state: 'pending',
            created_at: nowIso
        });
        saveOutbox();
        renderMarking();
        scheduleAutoSync();
    }

    function renderSyncDiagnostics() {
        document.getElementById('diag-network').textContent = navigator.onLine ? 'Online' : 'Offline';
        document.getElementById('diag-pending').textContent = String(state.outbox.length);
        document.getElementById('diag-last-sync').textContent = formatIstDateTime(state.cache.lastSyncedAt);
        document.getElementById('diag-device-status').textContent = state.deviceActive ? 'Active' : 'Revoked by Admin';

        const list = document.getElementById('diag-queue-list');
        list.innerHTML = '';

        if (state.outbox.length === 0) {
            list.appendChild(el('p', 'coach-empty', 'Queue is empty — all local records are synchronized.'));
            return;
        }

        state.outbox.forEach(op => {
            const row = el('div', 'coach-list-row');
            const main = el('div', 'coach-row-main');
            const label = op.kind === 'roster'
                ? `Roster: ${op.student_name || op.student_id} (${op.active ? 'Add' : 'Remove'})`
                : op.kind === 'session_status'
                    ? `Class (${op.slot_label || op.class_name || op.session_date}): ${op.cancelled ? 'Cancelled' : 'Restored'}`
                    : `Attendance: ${op.student_name || op.student_id} → ${op.status}`;
            main.appendChild(el('span', 'coach-row-name', label));
            main.appendChild(el('span', 'coach-row-sub', op.error || `State: ${op.state} · ${formatIstDateTime(op.created_at)}`));
            row.appendChild(main);

            if (op.state === 'failed_permanent') {
                const retryBtn = el('button', 'coach-tap-btn', 'Retry');
                retryBtn.type = 'button';
                retryBtn.addEventListener('click', () => {
                    op.state = 'pending';
                    op.error = null;
                    op.expected_version = op.server_version ?? null;
                    if (op.kind === 'attendance') op.operation_id = newUuid();
                    saveOutbox();
                    renderSyncDiagnostics();
                    flushOutbox(false);
                });
                row.appendChild(retryBtn);
            }
            list.appendChild(row);
        });
    }

    function renderStudentsView() {
        const listEl = document.getElementById('view-students-list');
        const countEl = document.getElementById('view-students-count');
        const q = (document.getElementById('view-students-search')?.value || '').trim().toLowerCase();
        if (!listEl) return;

        const clsMap = new Map(state.cache.classes.map(c => [c.id, c]));
        const locMap = new Map(state.cache.locations.map(l => [l.id, l]));

        const filtered = state.cache.students.filter(stu => {
            if (!q) return true;
            return (
                stu.full_name.toLowerCase().includes(q) ||
                stu.student_code.toLowerCase().includes(q) ||
                (stu.school_name || '').toLowerCase().includes(q) ||
                (stu.college_name || '').toLowerCase().includes(q)
            );
        });

        if (countEl) countEl.textContent = String(filtered.length);
        listEl.innerHTML = '';

        if (filtered.length === 0) {
            listEl.appendChild(el('p', 'coach-empty', q ? 'No matching students found.' : 'No active students synced yet.'));
            return;
        }

        filtered.forEach(stu => {
            const card = el('div', 'coach-info-card');
            const head = el('div', 'coach-card-head');
            head.appendChild(el('span', 'coach-row-name', stu.full_name));
            head.appendChild(el('span', 'coach-count-pill', stu.student_code));
            card.appendChild(head);

            const org = stu.school_name || stu.college_name || stu.occupation_status || '';
            const subParts = [`Age ${stu.age_years ?? '—'}`];
            if (org) subParts.push(org);
            card.appendChild(el('span', 'coach-row-sub', subParts.join(' · ')));

            const enrolledClasses = state.cache.enrollments
                .filter(e => e.student_id === stu.id && e.active)
                .map(e => clsMap.get(e.class_id))
                .filter(Boolean);

            const chips = el('div', 'coach-chip-row');
            if (enrolledClasses.length === 0) {
                chips.appendChild(el('span', 'coach-chip coach-chip--muted', 'Not enrolled in a class'));
            } else {
                enrolledClasses.forEach(cls => {
                    const loc = locMap.get(cls.location_id);
                    const label = loc ? `${loc.code} · ${cls.name}` : cls.name;
                    chips.appendChild(el('span', 'coach-chip', label));
                });
            }
            card.appendChild(chips);
            listEl.appendChild(card);
        });
    }

    function renderClassesView() {
        const filterEl = document.getElementById('view-classes-filter');
        const listEl = document.getElementById('view-classes-list');
        const countEl = document.getElementById('view-classes-count');
        if (!filterEl || !listEl) return;

        filterEl.innerHTML = '';
        const filterOptions = [{ id: 'all', name: 'All Locations' }, ...state.cache.locations];
        if (!filterOptions.some(opt => opt.id === state.selectedViewClassesLocationId)) {
            state.selectedViewClassesLocationId = 'all';
        }

        filterOptions.forEach(opt => {
            const btn = el(
                'button',
                `coach-pill-btn${opt.id === state.selectedViewClassesLocationId ? ' is-active' : ''}`,
                opt.name
            );
            btn.type = 'button';
            btn.addEventListener('click', () => {
                state.selectedViewClassesLocationId = opt.id;
                renderClassesView();
            });
            filterEl.appendChild(btn);
        });

        const locMap = new Map(state.cache.locations.map(l => [l.id, l]));
        const visibleClasses = state.cache.classes.filter(cls =>
            state.selectedViewClassesLocationId === 'all' || cls.location_id === state.selectedViewClassesLocationId
        );

        if (countEl) countEl.textContent = String(visibleClasses.length);
        listEl.innerHTML = '';

        if (visibleClasses.length === 0) {
            listEl.appendChild(el('p', 'coach-empty', 'No active classes found for this filter.'));
            return;
        }

        visibleClasses.forEach(cls => {
            const loc = locMap.get(cls.location_id);
            const enrolledCount = state.cache.enrollments.filter(e => e.class_id === cls.id && e.active).length;
            const slots = state.cache.slots
                .filter(sl => sl.class_id === cls.id)
                .sort((a, b) => a.day_of_week - b.day_of_week || String(a.start_time).localeCompare(String(b.start_time)));

            const card = el('div', 'coach-info-card');
            card.appendChild(el('span', 'portal-eyebrow', loc ? `${loc.code} · ${loc.name}` : 'Class'));

            const head = el('div', 'coach-card-head');
            head.appendChild(el('span', 'coach-loc-name', cls.name));
            head.appendChild(el('span', 'coach-count-pill', `${enrolledCount} student${enrolledCount === 1 ? '' : 's'}`));
            card.appendChild(head);

            const chips = el('div', 'coach-chip-row');
            if (slots.length === 0) {
                chips.appendChild(el('span', 'coach-chip coach-chip--muted', 'No active time slots'));
            } else {
                slots.forEach(sl => {
                    const label = sl.label || `${DAYS[sl.day_of_week]} ${formatTime(sl.start_time)}`;
                    chips.appendChild(el('span', 'coach-chip', label));
                });
            }
            card.appendChild(chips);
            listEl.appendChild(card);
        });
    }

    function renderStats() {
        const currYm = currentIstMonthYm();
        const targetYm = state.selectedStatsMonth || currYm;
        state.selectedStatsMonth = targetYm;

        const monthInput = document.getElementById('stats-month-input');
        if (monthInput && monthInput.value !== targetYm) {
            monthInput.value = targetYm;
        }
        const thisMonthBtn = document.getElementById('btn-stats-this-month');
        if (thisMonthBtn) {
            thisMonthBtn.classList.toggle('is-active', targetYm === currYm);
        }

        const data = state.cache.monthlyStatsByMonth?.[targetYm] || null;
        const badge = document.getElementById('stats-status-badge');
        if (badge) {
            if (state.statsLoading) {
                badge.className = 'coach-window-badge coach-window-badge--readonly';
                badge.textContent = 'Loading...';
            } else if (!navigator.onLine) {
                badge.className = 'coach-window-badge coach-window-badge--readonly';
                badge.textContent = data ? 'Offline Cache' : 'Offline';
            } else {
                badge.className = 'coach-window-badge coach-window-badge--editable';
                badge.textContent = formatMonthLabel(targetYm);
            }
        }

        const kpiGrid = document.getElementById('stats-kpis-grid');
        const locList = document.getElementById('stats-locations-list');
        const slotList = document.getElementById('stats-slots-list');
        if (!kpiGrid || !locList || !slotList) return;

        kpiGrid.innerHTML = '';
        locList.innerHTML = '';
        slotList.innerHTML = '';

        if (!data) {
            kpiGrid.appendChild(el('p', 'coach-empty', state.statsLoading ? 'Loading monthly stats...' : 'Connect online once to load stats for this month.'));
            return;
        }

        const mkKpi = (label, value, sub, valClass = '') => {
            const c = el('div', 'coach-stat-card');
            c.appendChild(el('span', 'portal-stat-label', label));
            c.appendChild(el('div', `coach-stat-val${valClass ? ' ' + valClass : ''}`, value));
            c.appendChild(el('span', 'coach-stat-sub', sub));
            return c;
        };

        const markedTotal = Number(data.present_count || 0) + Number(data.absent_count || 0);
        const attRateText = data.attendance_rate != null ? `${data.attendance_rate}%` : '—';
        const attSub = markedTotal > 0 ? `${data.present_count} / ${markedTotal} marked` : 'No marked attendance';

        const overdueCount = Number(data.fees_overdue_count || 0);
        const prevMonthLbl = data.prev_fee_month ? formatMonthLabel(String(data.prev_fee_month).slice(0, 7)) : 'Prev month';
        const overdueSub = overdueCount > 0 ? `${prevMonthLbl} unpaid` : `${prevMonthLbl} clear`;

        const scheduledTotal = Number(data.scheduled_classes_count || 0);
        const weeklySlots = Number(data.weekly_slots_count || 0);
        const heldCount = Number(data.sessions_held_count || 0);
        const cancelledCount = Number(data.sessions_cancelled_count || 0);
        const classesSub = `${weeklySlots} weekly slot${weeklySlots === 1 ? '' : 's'} · ${heldCount} held${cancelledCount > 0 ? ` · ${cancelledCount} cancelled` : ''}`;

        kpiGrid.append(
            mkKpi('Attendance Rate', attRateText, attSub),
            mkKpi('Fees Overdue', String(overdueCount), overdueSub, overdueCount > 0 ? 'coach-stat-val--overdue' : 'coach-stat-val--clear'),
            mkKpi('Total Classes', String(scheduledTotal), classesSub)
        );

        const locs = Array.isArray(data.location_breakdown) ? data.location_breakdown : [];
        if (locs.length === 0) {
            locList.appendChild(el('p', 'coach-empty', 'No active locations found.'));
        } else {
            locs.forEach(loc => {
                const row = el('div', 'coach-info-card');
                row.appendChild(el('span', 'portal-eyebrow', `${loc.location_code} · ${loc.weekly_slots_count} weekly slot(s)`));
                const head = el('div', 'coach-card-head');
                head.appendChild(el('span', 'coach-row-name', loc.location_name));
                const rateLbl = loc.attendance_rate != null ? `${loc.attendance_rate}% att.` : 'No att.';
                head.appendChild(el('span', 'coach-count-pill', rateLbl));
                row.appendChild(head);

                const subParts = [
                    `${loc.students_count} students`,
                    `${loc.fees_overdue_count} overdue`,
                    `${loc.scheduled_classes_count} scheduled`,
                    `${loc.sessions_held_count} held`
                ];
                if (Number(loc.sessions_cancelled_count || 0) > 0) {
                    subParts.push(`${loc.sessions_cancelled_count} cancelled`);
                }
                row.appendChild(el('span', 'coach-row-sub', subParts.join(' · ')));
                locList.appendChild(row);
            });
        }

        const slots = Array.isArray(data.slot_breakdown) ? data.slot_breakdown : [];
        if (slots.length === 0) {
            slotList.appendChild(el('p', 'coach-empty', 'No active time slots configured yet.'));
        } else {
            slots.forEach(sl => {
                const row = el('div', 'coach-info-card');
                row.appendChild(el('span', 'portal-eyebrow', `${sl.location_code} · ${sl.class_name}`));
                const head = el('div', 'coach-card-head');
                const title = sl.slot_label || `${DAYS[sl.day_of_week]} ${formatTime(sl.start_time)}`;
                head.appendChild(el('span', 'coach-row-name', title));
                const slotAtt = sl.attendance_rate != null ? `${sl.attendance_rate}%` : '—';
                head.appendChild(el('span', 'coach-count-pill', `Att: ${slotAtt}`));
                row.appendChild(head);

                const chips = el('div', 'coach-chip-row');
                chips.appendChild(el('span', 'coach-chip', `${sl.scheduled_classes_count} scheduled`));
                chips.appendChild(el('span', 'coach-chip', `${sl.sessions_held_count} held`));
                if (Number(sl.sessions_cancelled_count || 0) > 0) {
                    chips.appendChild(el('span', 'coach-chip', `${sl.sessions_cancelled_count} cancelled`));
                }
                chips.appendChild(el('span', 'coach-chip coach-chip--muted', `${sl.enrolled_count} enrolled`));
                row.appendChild(chips);
                slotList.appendChild(row);
            });
        }
    }

    // ------------------------------------------------------------------------
    // EVENT WIRING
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
            await verifyStaffSession();
            showScreen('locations');
            await flushOutbox(true);
            await pullSnapshot(true);
        } catch (err) {
            showAlert(loginAlert, err.message || 'Sign-in failed.');
        } finally {
            loginSubmit.disabled = false;
            loginSubmit.textContent = 'Sign In';
        }
    });

    document.getElementById('btn-hub-back')?.addEventListener('click', () => showScreen('locations'));
    document.getElementById('btn-roster-back')?.addEventListener('click', () => showScreen('hub'));
    document.getElementById('btn-slots-back')?.addEventListener('click', () => showScreen('hub'));
    document.getElementById('btn-marking-back')?.addEventListener('click', () => showScreen('slots'));
    document.getElementById('btn-sync-back')?.addEventListener('click', () => showScreen(state.prevScreenBeforeUtility || 'locations'));
    document.getElementById('btn-students-back')?.addEventListener('click', () => showScreen(state.prevScreenBeforeUtility || 'locations'));
    document.getElementById('btn-classes-back')?.addEventListener('click', () => showScreen(state.prevScreenBeforeUtility || 'locations'));
    document.getElementById('btn-stats-back')?.addEventListener('click', () => showScreen(state.prevScreenBeforeUtility || 'locations'));

    document.getElementById('btn-hub-edit-students')?.addEventListener('click', () => showScreen('roster'));
    document.getElementById('btn-hub-track-attendance')?.addEventListener('click', () => {
        state.selectedAttendanceDate = todayIstIso();
        showScreen('slots');
    });

    document.getElementById('slots-date-input')?.addEventListener('change', (e) => {
        const picked = e.target.value;
        const today = todayIstIso();
        if (!picked) {
            e.target.value = state.selectedAttendanceDate || today;
            return;
        }
        if (picked > today) {
            showToast('Future dates cannot be marked in advance.', 'error', 3200);
            e.target.value = state.selectedAttendanceDate || today;
            return;
        }
        state.selectedAttendanceDate = picked;
        renderSlots();
        loadAttendanceForDate(picked);
    });

    document.getElementById('btn-date-today')?.addEventListener('click', () => {
        const today = todayIstIso();
        state.selectedAttendanceDate = today;
        renderSlots();
        loadAttendanceForDate(today);
    });

    document.getElementById('roster-search-input')?.addEventListener('input', renderRoster);
    document.getElementById('marking-search')?.addEventListener('input', renderMarking);
    document.getElementById('view-students-search')?.addEventListener('input', renderStudentsView);

    document.getElementById('btn-mark-all-present')?.addEventListener('click', () => {
        document.getElementById('marking-cancel-bar').hidden = true;
        document.getElementById('marking-confirm-bar').hidden = false;
    });
    document.getElementById('btn-confirm-all-cancel')?.addEventListener('click', () => {
        document.getElementById('marking-confirm-bar').hidden = true;
    });
    document.getElementById('btn-confirm-all-yes')?.addEventListener('click', () => {
        document.getElementById('marking-confirm-bar').hidden = true;
        const cls = state.selectedClass;
        if (!cls) return;
        const targetDate = state.selectedAttendanceDate || todayIstIso();
        const access = getAttendanceDateAccess(targetDate);
        if (!access.editable) {
            showToast(access.bannerText || 'Attendance for this date cannot be edited.', 'error', 3200);
            return;
        }
        const enrolledIds = new Set(
            state.cache.enrollments.filter(e => e.class_id === cls.id && e.active).map(e => e.student_id)
        );
        const rostered = state.cache.students.filter(s => enrolledIds.has(s.id));
        rostered.forEach(stu => markStudentLocal(stu, 'present', true));
        showToast(`Marked ${rostered.length} students present.`);
    });

    document.getElementById('btn-cancel-class')?.addEventListener('click', () => {
        document.getElementById('marking-confirm-bar').hidden = true;
        const barDateEl = document.getElementById('cancel-bar-date');
        if (barDateEl) barDateEl.textContent = state.selectedAttendanceDate || todayIstIso();
        const reasonInput = document.getElementById('marking-cancel-reason-input');
        if (reasonInput) reasonInput.value = '';
        document.getElementById('marking-cancel-bar').hidden = false;
    });
    document.getElementById('btn-cancel-class-no')?.addEventListener('click', () => {
        document.getElementById('marking-cancel-bar').hidden = true;
    });
    document.getElementById('btn-cancel-class-yes')?.addEventListener('click', () => {
        const reason = document.getElementById('marking-cancel-reason-input')?.value || '';
        document.getElementById('marking-cancel-bar').hidden = true;
        setClassCancelledLocal(true, reason);
    });
    document.getElementById('btn-restore-class')?.addEventListener('click', () => {
        setClassCancelledLocal(false, '');
    });

    document.getElementById('stats-month-input')?.addEventListener('change', (e) => {
        const ym = e.target.value || currentIstMonthYm();
        state.selectedStatsMonth = ym;
        loadMonthlyStats(ym);
    });
    document.getElementById('btn-stats-this-month')?.addEventListener('click', () => {
        const ym = currentIstMonthYm();
        state.selectedStatsMonth = ym;
        loadMonthlyStats(ym);
    });

    syncPill?.addEventListener('click', () => showScreen('sync'));
    document.getElementById('menu-stats-btn')?.addEventListener('click', () => showScreen('stats'));
    document.getElementById('menu-students-btn')?.addEventListener('click', () => showScreen('students'));
    document.getElementById('menu-classes-btn')?.addEventListener('click', () => showScreen('classes'));
    document.getElementById('btn-home-sync')?.addEventListener('click', async () => {
        await flushOutbox(false);
        await pullSnapshot(false);
    });
    document.getElementById('btn-sync-now')?.addEventListener('click', async () => {
        await flushOutbox(false);
        await pullSnapshot(false);
    });

    document.getElementById('menu-signout-btn')?.addEventListener('click', async () => {
        closeDrawer();
        const pending = state.outbox.length;
        if (pending > 0 && !confirm(`You have ${pending} unsynced item(s) saved locally. Sign out anyway? (Pending items stay saved on this device.)`)) {
            return;
        }
        clearSessionMeta();
        await window.SAMS_AUTH.signOut();
        state.profile = null;
        state.coach = null;
        showScreen('login');
    });

    // Boot: render cached offline session immediately if present, then sync cleanly in background
    (async function boot() {
        const cachedMeta = loadSessionMeta();
        const hasCached = window.SAMS_AUTH.hasStoredSession() && cachedMeta?.profile;

        if (hasCached) {
            state.profile = cachedMeta.profile;
            state.coach = cachedMeta.coach || null;
            if (drawerMeta) {
                drawerMeta.textContent = `${state.profile.full_name} · ${state.coach?.coach_code || state.profile.role.toUpperCase()}`;
            }
            loadLocalState();
            showScreen('locations');
            updateSyncBadge();
            if (!navigator.onLine) return;

            if (syncDot && syncPillText) {
                syncDot.className = 'coach-dot coach-dot--pending';
                syncPillText.textContent = 'Syncing...';
            }
        }

        try {
            const profile = await verifyStaffSession();
            if (profile) {
                if (!hasCached) {
                    showScreen('locations');
                }
                updateSyncBadge();
                if (navigator.onLine) {
                    await flushOutbox(true);
                    await pullSnapshot(true);
                }
                return;
            }
            if (hasCached) {
                clearSessionMeta();
                state.profile = null;
                state.coach = null;
            }
        } catch (err) {
            const isTransient = err?.name === 'TypeError' || err?.name === 'AbortError';
            if (hasCached && isTransient) {
                updateSyncBadge();
                return;
            }
            if (hasCached) {
                clearSessionMeta();
                state.profile = null;
                state.coach = null;
            }
            showAlert(loginAlert, err.message || 'Session expired. Please sign in again.');
        }
        showScreen('login');
    })();
});
