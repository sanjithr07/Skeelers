document.addEventListener('DOMContentLoaded', () => {
    const signinCard = document.getElementById('dashboard-signin-card');
    const profileCard = document.getElementById('dashboard-profile-card');
    const bootLoader = document.getElementById('student-boot-loader');
    const refreshBtns = document.querySelectorAll('[data-action="refresh"]');
    const signoutBtns = document.querySelectorAll('[data-action="signout"]');

    // Mobile hamburger menu (matching main.js behavior)
    const hamburger = document.getElementById('hamburger');
    const navLinks = document.getElementById('nav-links');
    const navOverlay = document.createElement('div');
    navOverlay.className = 'nav-overlay';
    navOverlay.setAttribute('aria-hidden', 'true');
    document.body.appendChild(navOverlay);

    function closeMenu() {
        navLinks?.classList.remove('open');
        hamburger?.classList.remove('open');
        navOverlay.classList.remove('visible');
        document.body.classList.remove('menu-open');
    }

    hamburger?.addEventListener('click', () => {
        const isOpen = navLinks?.classList.toggle('open');
        hamburger.classList.toggle('open', Boolean(isOpen));
        navOverlay.classList.toggle('visible', Boolean(isOpen));
        document.body.classList.toggle('menu-open', Boolean(isOpen));
    });
    navOverlay.addEventListener('click', closeMenu);
    navLinks?.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
    window.addEventListener('resize', () => {
        if (window.innerWidth > 768) closeMenu();
    });

    const signinForm = document.getElementById('dashboard-signin-form');
    const dashName = document.getElementById('dash-full-name');
    const dashDob = document.getElementById('dash-dob');
    const dashPhoneWrap = document.getElementById('dash-phone-wrap');
    const dashPhone = document.getElementById('dash-phone');
    const signinAlert = document.getElementById('dashboard-signin-alert');
    const signinSubmit = document.getElementById('dashboard-signin-submit');

    const headingEyebrow = document.getElementById('dash-eyebrow');
    const headingName = document.getElementById('dash-heading-name');
    const agePill = document.getElementById('dash-age-pill');
    const profileAlert = document.getElementById('dashboard-alert');
    const profileContent = document.getElementById('dashboard-profile-content');
    const toastEl = document.getElementById('portal-toast');
    let toastTimer = null;
    let toastHideTimer = null;

    if (dashDob) {
        dashDob.max = new Date().toISOString().split('T')[0];
    }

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
            toastHideTimer = setTimeout(() => {
                toastEl.hidden = true;
            }, 240);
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

    function formatDate(isoDate) {
        if (!isoDate) return '—';
        const dt = new Date(`${isoDate}T00:00:00`);
        if (Number.isNaN(dt.getTime())) return isoDate;
        return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    function createEl(tag, className, text) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text !== undefined && text !== null) el.textContent = String(text);
        return el;
    }

    function addDetailItem(grid, label, value, fullWidth = false) {
        const item = createEl('div', `portal-detail-item${fullWidth ? ' portal-detail-full' : ''}`);
        item.appendChild(createEl('strong', null, label));
        item.appendChild(createEl('span', null, value || '—'));
        grid.appendChild(item);
    }

    function renderProfile(data, bannerMessage = '') {
        const st = data?.student || {};
        const stats = data?.stats || {};
        const classes = Array.isArray(data?.enrolled_classes) ? data.enrolled_classes : [];

        // Single unified header (no duplicate student name)
        if (headingEyebrow) {
            headingEyebrow.textContent = st.student_code ? `Student Record · ${st.student_code}` : 'Student Record';
        }
        if (headingName) {
            headingName.textContent = st.full_name || 'Student Profile';
        }
        if (agePill) {
            agePill.textContent = st.age_years != null ? `Age ${st.age_years} yrs` : 'Active';
            agePill.hidden = false;
        }

        showAlert(profileAlert, bannerMessage, bannerMessage ? 'success' : 'info');
        profileContent.innerHTML = '';

        // Stats row (3 cards: Attended, Breakdown, Fee Status)
        const statsRow = createEl('div', 'portal-stats-row portal-stats-row--3');

        const attCard = createEl('div', 'portal-stat-card');
        attCard.appendChild(createEl('span', 'portal-stat-label', 'Classes Attended'));
        const present = stats.present_count ?? 0;
        const total = stats.total_sessions ?? 0;
        attCard.appendChild(createEl('div', 'portal-stat-value', `${present} / ${total}`));
        const pctText = stats.attendance_percentage != null
            ? `${stats.attendance_percentage}% attendance rate`
            : 'No sessions recorded yet';
        attCard.appendChild(createEl('span', 'portal-stat-sub', pctText));
        statsRow.appendChild(attCard);

        const breakdownCard = createEl('div', 'portal-stat-card');
        breakdownCard.appendChild(createEl('span', 'portal-stat-label', 'Attendance Breakdown'));
        const absent = stats.absent_count ?? 0;
        const excused = stats.excused_count ?? 0;
        breakdownCard.appendChild(createEl('div', 'portal-stat-value', `${present} P · ${absent} A`));
        breakdownCard.appendChild(
            createEl('span', 'portal-stat-sub', excused > 0 ? `${excused} excused` : 'Present / Absent')
        );
        statsRow.appendChild(breakdownCard);

        const feeCard = createEl('div', 'portal-stat-card');
        feeCard.appendChild(createEl('span', 'portal-stat-label', 'Fee Payment'));
        const feeStatus = (st.fee_status || 'pending').toLowerCase();
        const feeBadgeWrap = createEl('div');
        feeBadgeWrap.appendChild(createEl('span', `portal-fee-badge portal-fee-badge--${feeStatus}`, feeStatus));
        feeCard.appendChild(feeBadgeWrap);
        feeCard.appendChild(
            createEl(
                'span',
                'portal-stat-sub',
                st.last_fee_paid_on ? `Last paid: ${formatDate(st.last_fee_paid_on)}` : 'Updated by club admin'
            )
        );
        statsRow.appendChild(feeCard);

        profileContent.appendChild(statsRow);

        // Enrolled classes
        profileContent.appendChild(createEl('div', 'portal-section-label', 'Enrolled Classes'));
        const classesWrap = createEl('div', 'portal-classes-list');
        if (classes.length === 0) {
            classesWrap.appendChild(
                createEl('p', 'portal-hint', 'Not assigned to a class yet — your coach will add you at your training location.')
            );
        } else {
            classes.forEach(c => {
                classesWrap.appendChild(
                    createEl('span', 'portal-class-chip', `${c.location_name} • ${c.class_name}`)
                );
            });
        }
        profileContent.appendChild(classesWrap);

        // Details grid
        profileContent.appendChild(createEl('div', 'portal-section-label', 'Student Information'));
        const grid = createEl('div', 'portal-details-grid');
        addDetailItem(grid, 'Date of Birth', formatDate(st.date_of_birth));
        addDetailItem(grid, 'Blood Group', st.blood_group || '—');
        addDetailItem(grid, 'Student Phone', st.phone || '—');
        addDetailItem(grid, 'Email', st.email || '—');
        addDetailItem(grid, 'Parent / Guardian', st.guardian_name || '—');
        addDetailItem(grid, 'Guardian Phone', st.guardian_phone || '—');
        addDetailItem(grid, 'Status', st.occupation_status || '—');
        if (st.occupation_status === 'School' || st.school_name || st.school_board) {
            addDetailItem(grid, 'School', st.school_name || '—');
            addDetailItem(grid, 'School Board', st.school_board || '—');
        } else if (st.occupation_status === 'College' || st.college_name) {
            addDetailItem(grid, 'College', st.college_name || '—');
        }
        addDetailItem(grid, 'Address', st.address || '—', true);
        profileContent.appendChild(grid);
    }

    function showSignedOut() {
        if (bootLoader) bootLoader.hidden = true;
        if (signinCard) signinCard.hidden = false;
        if (profileCard) profileCard.hidden = true;
        refreshBtns.forEach(btn => { btn.hidden = true; });
        signoutBtns.forEach(btn => { btn.hidden = true; });
    }

    function showProfile(sessionData, welcomeMsg = '') {
        if (bootLoader) bootLoader.hidden = true;
        if (signinCard) signinCard.hidden = true;
        if (profileCard) profileCard.hidden = false;
        refreshBtns.forEach(btn => { btn.hidden = false; });
        signoutBtns.forEach(btn => { btn.hidden = false; });
        renderProfile(sessionData, welcomeMsg);
    }

    async function loadFromServer(silent = true) {
        if (!window.SAMS_SESSION?.getToken()) {
            showSignedOut();
            return;
        }

        if (!silent) {
            refreshBtns.forEach(btn => {
                btn.disabled = true;
                btn.textContent = 'Refreshing...';
            });
        }

        try {
            const me = await window.SAMS_SESSION.fetchMe();
            if (!me) {
                showSignedOut();
                if (!silent) {
                    showToast('Session expired. Please sign in again.', 'error', 3500);
                }
                return;
            }
            const welcome = silent ? window.SAMS_SESSION.consumeWelcomeMessage() : '';
            showProfile(me, welcome);
            if (!silent) {
                showToast('Stats refreshed.', 'success', 3000);
            }
        } catch (err) {
            if (bootLoader && !bootLoader.hidden && signinCard?.hidden && profileCard?.hidden) {
                showSignedOut();
                showAlert(signinAlert, 'Connection timed out. Please sign in or try again.', 'info');
            } else if (!silent) {
                showToast(err.message || 'Could not refresh stats right now.', 'error', 3500);
            }
        } finally {
            if (!silent) {
                refreshBtns.forEach(btn => {
                    btn.disabled = false;
                    btn.textContent = 'Refresh Stats';
                });
            }
        }
    }

    // Always verify opaque token against Supabase on load (never trust cached PII)
    loadFromServer(true);

    refreshBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            closeMenu();
            loadFromServer(false);
        });
    });

    signoutBtns.forEach(btn => {
        btn.addEventListener('click', async () => {
            closeMenu();
            await window.SAMS_SESSION.logout();
            showAlert(signinAlert, '');
            showAlert(profileAlert, '');
            showSignedOut();
        });
    });

    signinForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        showAlert(signinAlert, '');

        const fullName = dashName.value.trim();
        const dob = dashDob.value;
        const phone = dashPhoneWrap.hidden ? null : (dashPhone.value.trim() || null);

        if (fullName.length < 2 || !dob) {
            showAlert(signinAlert, 'Please enter both your full name and date of birth.');
            return;
        }

        signinSubmit.disabled = true;
        signinSubmit.textContent = 'Checking...';

        try {
            const res = await window.samsRpc('student_portal_lookup', {
                p_full_name: fullName,
                p_date_of_birth: dob,
                p_phone: phone
            });

            if (res?.status === 'found' && res?.session_token) {
                dashPhoneWrap.hidden = true;
                dashPhone.value = '';
                window.SAMS_SESSION.setSession(res.session_token, res.expires_at);
                showProfile(res);
            } else if (res?.status === 'needs_phone_disambiguation') {
                dashPhoneWrap.hidden = false;
                dashPhone.focus();
                showAlert(signinAlert, res.message || 'Please also enter your registered phone number.', 'info');
            } else {
                showAlert(signinAlert, 'No student profile matched that name and date of birth.');
            }
        } catch (err) {
            showAlert(signinAlert, err.message || 'Could not sign in. Please try again.');
        } finally {
            signinSubmit.disabled = false;
            signinSubmit.textContent = 'Sign In & View Stats';
        }
    });
});
