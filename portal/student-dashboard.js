document.addEventListener('DOMContentLoaded', () => {
    const PORTAL_URL = '/portal/student.html';
    const REGISTER_URL = '/portal/register/';
    const FAMILY_AUTH = window.SAMS_FAMILY_AUTH;
    const UI = window.SAMS_FAMILY_UI;

    const cb = FAMILY_AUTH ? FAMILY_AUTH.consumeCallbackFromUrl() : { handled: false };
    const closeMenu = UI.attachMobileDrawer();
    UI.bindPasswordToggles(document);

    // Cards
    const bootLoader = document.getElementById('student-boot-loader');
    const signinCard = document.getElementById('dashboard-signin-card');
    const forgotCard = document.getElementById('dashboard-forgot-card');
    const resetCard = document.getElementById('dashboard-reset-card');
    const dobCard = document.getElementById('dashboard-dob-card');
    const profileCard = document.getElementById('dashboard-profile-card');

    // Header auth-only buttons/links
    const refreshBtns = document.querySelectorAll('[data-action="refresh"]');
    const changePwBtns = document.querySelectorAll('[data-action="change-password"]');
    const signoutBtns = document.querySelectorAll('[data-action="signout"]');
    const addStudentNavLinks = document.querySelectorAll('[data-add-student-nav]');

    // Confirm Holder DOB elements (legacy/fallback)
    const dobForm = document.getElementById('dashboard-dob-form');
    const dobAlert = document.getElementById('dashboard-dob-alert');
    const holderDobInput = document.getElementById('dash-holder-dob');
    const holderAgeBadge = document.getElementById('dash-holder-age-badge');
    const holderDobNotice = document.getElementById('dash-holder-dob-notice');
    const dobSubmit = document.getElementById('dashboard-dob-submit');

    // Sign In elements
    const signinForm = document.getElementById('dashboard-signin-form');
    const signinEmail = document.getElementById('signin-email');
    const signinPassword = document.getElementById('signin-password');
    const signinAlert = document.getElementById('dashboard-signin-alert');
    const signinSubmit = document.getElementById('dashboard-signin-submit');
    const openForgotBtn = document.getElementById('btn-open-forgot');

    // Forgot Password elements
    const forgotForm = document.getElementById('dashboard-forgot-form');
    const forgotEmail = document.getElementById('forgot-email');
    const forgotAlert = document.getElementById('dashboard-forgot-alert');
    const forgotSubmit = document.getElementById('dashboard-forgot-submit');
    const backToSigninBtn = document.getElementById('btn-back-to-signin');

    // Reset / Change Password elements
    const resetEyebrow = document.getElementById('reset-eyebrow');
    const resetHeading = document.getElementById('reset-heading');
    const resetSubtitle = document.getElementById('reset-subtitle');
    const resetForm = document.getElementById('dashboard-reset-form');
    const resetPassword = document.getElementById('reset-password');
    const resetPasswordConfirm = document.getElementById('reset-password-confirm');
    const resetAlert = document.getElementById('dashboard-reset-alert');
    const resetSubmit = document.getElementById('dashboard-reset-submit');
    const resetCancelBtn = document.getElementById('btn-reset-cancel');

    // Family Dashboard elements
    const dashFamilyEmail = document.getElementById('dash-family-email');
    const dashAccountActions = document.getElementById('dash-account-actions');
    const siblingTabs = document.getElementById('dashboard-sibling-tabs');
    const headingEyebrow = document.getElementById('dash-eyebrow');
    const headingName = document.getElementById('dash-heading-name');
    const agePill = document.getElementById('dash-age-pill');
    const profileAlert = document.getElementById('dashboard-alert');
    const profileContent = document.getElementById('dashboard-profile-content');

    // Inline Edit Child elements
    const editForm = document.getElementById('dashboard-edit-form');
    const editAlert = document.getElementById('dashboard-edit-alert');
    const editDobLockHint = document.getElementById('edit-dob-lock-hint');
    const editSubmit = document.getElementById('dashboard-edit-submit');
    const editCancelBtn = document.getElementById('btn-edit-cancel');
    const editCancelTopBtn = document.getElementById('btn-edit-cancel-top');

    const editFields = UI.createStudentFieldsController({
        fullName: 'edit-full-name',
        dob: 'edit-dob',
        ageBadge: 'edit-age-badge',
        phone: 'edit-phone',
        phoneReq: 'edit-phone-req',
        guardianName: 'edit-guardian-name',
        guardianNameReq: 'edit-guardian-name-req',
        guardianPhone: 'edit-guardian-phone',
        guardianPhoneReq: 'edit-guardian-phone-req',
        address: 'edit-address',
        email: 'edit-email',
        bloodGroup: 'edit-blood-group',
        occupationStatus: 'edit-occupation-status',
        schoolFields: 'edit-school-fields',
        schoolName: 'edit-school-name',
        schoolBoard: 'edit-school-board',
        collegeFields: 'edit-college-fields',
        collegeName: 'edit-college-name'
    });

    const toastEl = document.getElementById('portal-toast');
    let toastTimer = null;
    let toastHideTimer = null;

    const state = {
        user: null,
        dashboard: null,
        selectedStudentId: null,
        editingStudentId: null,
        isEditing: false,
        forgotCooldownTimer: null
    };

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

    function showView(view) {
        if (bootLoader) bootLoader.hidden = view !== 'boot';
        if (signinCard) signinCard.hidden = view !== 'signin';
        if (forgotCard) forgotCard.hidden = view !== 'forgot';
        if (resetCard) resetCard.hidden = view !== 'reset';
        if (dobCard) dobCard.hidden = view !== 'dob';
        if (profileCard) profileCard.hidden = view !== 'profile';

        const isAuthed = view === 'profile' || view === 'reset' || view === 'dob';
        const showDashActions = view === 'profile';
        refreshBtns.forEach(btn => { btn.hidden = !showDashActions; });
        changePwBtns.forEach(btn => { btn.hidden = !showDashActions; });
        if (!showDashActions) {
            addStudentNavLinks.forEach(el => { el.hidden = true; });
        }
        signoutBtns.forEach(btn => { btn.hidden = !isAuthed; });
    }

    function cleanModeQuery() {
        try {
            const url = new URL(window.location.href);
            if (url.searchParams.has('mode')) {
                url.searchParams.delete('mode');
                window.history.replaceState(null, '', url.pathname + url.search + url.hash);
            }
        } catch (_) {
            // Ignore
        }
    }

    function openResetView({ isRecovery = false } = {}) {
        UI.showAlert(resetAlert, '');
        if (resetPassword) resetPassword.value = '';
        if (resetPasswordConfirm) resetPasswordConfirm.value = '';

        if (resetEyebrow) resetEyebrow.textContent = isRecovery ? 'Password Recovery' : 'Account Security';
        if (resetHeading) resetHeading.textContent = isRecovery ? 'Set New Password' : 'Change Password';
        if (resetSubtitle) {
            resetSubtitle.textContent = isRecovery
                ? 'Choose a new password (at least 8 characters) to complete your password reset.'
                : 'Enter a new password (at least 8 characters) for your Skeelers account.';
        }
        if (resetCancelBtn) resetCancelBtn.hidden = isRecovery;
        showView('reset');
        resetPassword?.focus();
    }

    function closeEditMode() {
        state.isEditing = false;
        state.editingStudentId = null;
        if (editForm) editForm.hidden = true;
        if (profileContent) profileContent.hidden = false;
        UI.showAlert(editAlert, '');
    }

    function openEditMode(student) {
        if (!student || !student.active) return;
        state.isEditing = true;
        state.editingStudentId = student.id;
        editFields.populate(student);
        if (editDobLockHint) editDobLockHint.hidden = !student.dob_locked;
        UI.showAlert(editAlert, '');
        if (profileContent) profileContent.hidden = true;
        if (editForm) editForm.hidden = false;
        editFields.elements.fullName?.focus();
    }

    function formatInr(amount) {
        if (amount === null || amount === undefined || amount === '') return '—';
        const n = Number(amount);
        if (!Number.isFinite(n)) return '—';
        return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
    }

    function renderSelectedChild(childData) {
        const st = childData?.student || {};
        const stats = childData?.stats || {};
        const classes = Array.isArray(childData?.enrolled_classes) ? childData.enrolled_classes : [];
        const feeHistory = Array.isArray(childData?.fee_history) ? childData.fee_history : [];

        if (headingEyebrow) {
            const relTag = st.relationship === 'self' ? ' · Self' : (st.relationship === 'child' ? ' · Child' : '');
            const statusTag = st.active === false ? ' · Inactive' : '';
            headingEyebrow.textContent = st.student_code ? `Student Record · ${st.student_code}${relTag}${statusTag}` : 'Student Record';
        }
        if (headingName) {
            headingName.textContent = st.full_name || 'Student Profile';
        }
        if (agePill) {
            agePill.textContent = st.age_years != null ? `Age ${st.age_years} yrs` : 'Active';
            agePill.hidden = false;
        }

        profileContent.innerHTML = '';

        // Stats row (3 cards)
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
        feeCard.appendChild(createEl('span', 'portal-stat-label', 'This Month Fee'));
        const feeStatus = (st.fee_status || 'pending').toLowerCase();
        const feeBadgeWrap = createEl('div');
        feeBadgeWrap.appendChild(createEl('span', `portal-fee-badge portal-fee-badge--${feeStatus}`, feeStatus));
        feeCard.appendChild(feeBadgeWrap);
        feeCard.appendChild(
            createEl(
                'span',
                'portal-stat-sub',
                st.last_fee_paid_on ? `Last paid: ${UI.formatDate(st.last_fee_paid_on)}` : 'Updated by club admin'
            )
        );
        statsRow.appendChild(feeCard);

        profileContent.appendChild(statsRow);

        // Enrolled classes + weekly slots
        profileContent.appendChild(createEl('div', 'portal-section-label', 'Enrolled Classes'));
        const classesWrap = createEl('div', 'portal-classes-list');
        if (classes.length === 0) {
            classesWrap.appendChild(
                createEl('p', 'portal-hint', 'Not assigned to a class yet — your coach will add you at your training location.')
            );
        } else {
            classes.forEach(c => {
                const slots = Array.isArray(c.slots) && c.slots.length > 0 ? ` (${c.slots.join(', ')})` : '';
                classesWrap.appendChild(
                    createEl('span', 'portal-class-chip', `${c.location_name} • ${c.class_name}${slots}`)
                );
            });
        }
        profileContent.appendChild(classesWrap);

        // Recent Monthly Fee History
        if (feeHistory.length > 0) {
            profileContent.appendChild(createEl('div', 'portal-section-label', 'Recent Monthly Fees'));
            const feeList = createEl('div', 'portal-fee-history');
            feeHistory.forEach(rec => {
                const row = createEl('div', 'portal-fee-history-row');
                const left = createEl('div', 'portal-fee-history-month');
                left.appendChild(createEl('strong', null, UI.formatMonth(rec.fee_month)));
                const metaParts = [];
                if (rec.amount != null) metaParts.push(formatInr(rec.amount));
                if (rec.paid_on) metaParts.push(`Paid ${UI.formatDate(rec.paid_on)}`);
                if (rec.payment_method) metaParts.push(rec.payment_method);
                if (metaParts.length > 0) {
                    left.appendChild(createEl('span', 'portal-hint', metaParts.join(' · ')));
                }
                const stLower = String(rec.status || 'pending').toLowerCase();
                const badge = createEl('span', `portal-fee-badge portal-fee-badge--${stLower}`, stLower);
                row.append(left, badge);
                feeList.appendChild(row);
            });
            profileContent.appendChild(feeList);
        }

        // Student Information + Edit button
        const infoHeader = createEl('div', 'portal-section-header-row');
        infoHeader.appendChild(createEl('div', 'portal-section-label', 'Student Information'));
        if (st.active !== false) {
            const editBtn = createEl('button', 'btn-outline portal-nav-btn portal-btn-sm', 'Edit Details');
            editBtn.type = 'button';
            editBtn.addEventListener('click', () => openEditMode(st));
            infoHeader.appendChild(editBtn);
        } else {
            infoHeader.appendChild(createEl('span', 'portal-hint', 'Inactive profile (contact admin to edit)'));
        }
        profileContent.appendChild(infoHeader);

        const grid = createEl('div', 'portal-details-grid');
        addDetailItem(grid, 'Date of Birth', UI.formatDate(st.date_of_birth));
        addDetailItem(grid, 'Blood Group', st.blood_group || '—');
        addDetailItem(grid, 'Student Phone', st.phone || '—');
        addDetailItem(grid, 'Contact Email', st.email || '—');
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

    function updateAccountActionControls(acct, children) {
        const isAdult = Boolean(acct.is_adult);
        const canSelf = Boolean(acct.can_register_self);
        const canChild = Boolean(acct.can_register_child);
        const canAddAny = canSelf || canChild;
        const hasChildAlready = children.some(c => c.student?.relationship === 'child');

        addStudentNavLinks.forEach(link => {
            link.hidden = !canAddAny;
            if (canAddAny) {
                link.href = (!canSelf && canChild) ? `${REGISTER_URL}?mode=child` : REGISTER_URL;
                link.textContent = (!canSelf && canChild) ? '+ Add Child' : '+ Add Student';
            }
        });

        if (!dashAccountActions) return;
        dashAccountActions.innerHTML = '';

        if (isAdult) {
            if (canSelf) {
                const selfBtn = createEl('a', 'btn-outline portal-nav-btn', 'Register Myself');
                selfBtn.href = `${REGISTER_URL}?mode=self`;
                dashAccountActions.appendChild(selfBtn);
            }
            const childBtn = createEl(
                'a',
                'btn-outline portal-nav-btn',
                hasChildAlready ? '+ Add Child' : 'Register My Child'
            );
            childBtn.href = `${REGISTER_URL}?mode=child`;
            dashAccountActions.appendChild(childBtn);
        } else if (canSelf) {
            const minorBtn = createEl('a', 'btn-outline portal-nav-btn', 'Register My Profile');
            minorBtn.href = `${REGISTER_URL}?mode=self`;
            dashAccountActions.appendChild(minorBtn);
        }
    }

    function renderDashboard(dashboard, bannerMessage = '') {
        state.dashboard = dashboard;
        closeEditMode();

        const acct = dashboard?.account || {};
        const email = acct.email || state.user?.email || FAMILY_AUTH.getStoredUserEmail() || '—';
        if (dashFamilyEmail) dashFamilyEmail.textContent = email;

        const children = Array.isArray(dashboard?.children) ? dashboard.children : [];
        updateAccountActionControls(acct, children);
        UI.showAlert(profileAlert, bannerMessage, bannerMessage ? 'success' : 'info');

        if (children.length === 0) {
            state.selectedStudentId = null;
            if (siblingTabs) {
                siblingTabs.innerHTML = '';
                siblingTabs.hidden = true;
            }
            if (headingEyebrow) headingEyebrow.textContent = 'Account Ready';
            if (headingName) {
                headingName.textContent = acct.is_adult ? 'No Student Profiles Yet' : 'Complete Your Student Profile';
            }
            if (agePill) agePill.hidden = true;

            profileContent.innerHTML = '';
            const emptyCard = createEl('div', 'portal-empty-card');
            if (acct.is_adult) {
                emptyCard.appendChild(
                    createEl(
                        'p',
                        'portal-subtitle',
                        'You can register yourself as a skater, register your child, or both.'
                    )
                );
                const btnRow = createEl('div', 'portal-empty-actions');
                const selfCta = createEl('a', 'btn-primary portal-nav-btn', 'Register Myself');
                selfCta.href = `${REGISTER_URL}?mode=self`;
                const childCta = createEl('a', 'btn-outline portal-nav-btn', 'Register My Child');
                childCta.href = `${REGISTER_URL}?mode=child`;
                btnRow.append(selfCta, childCta);
                emptyCard.appendChild(btnRow);
            } else {
                emptyCard.appendChild(
                    createEl(
                        'p',
                        'portal-subtitle',
                        'Under-18 accounts can register their own skater profile (parent/guardian contact details required).'
                    )
                );
                const cta = createEl('a', 'btn-primary portal-nav-btn', 'Register My Profile');
                cta.href = `${REGISTER_URL}?mode=self`;
                emptyCard.appendChild(cta);
            }
            profileContent.appendChild(emptyCard);
            return;
        }

        // Preserve selected sibling if still present, otherwise pick first
        const stillExists = children.find(c => c.student?.id === state.selectedStudentId);
        const activeChild = stillExists || children[0];
        state.selectedStudentId = activeChild.student.id;

        if (siblingTabs) {
            siblingTabs.innerHTML = '';
            if (children.length > 1) {
                children.forEach(c => {
                    const s = c.student;
                    const tabBtn = createEl('button', `portal-sibling-tab${s.id === state.selectedStudentId ? ' is-active' : ''}`);
                    tabBtn.type = 'button';
                    tabBtn.setAttribute('role', 'tab');
                    tabBtn.setAttribute('aria-selected', s.id === state.selectedStudentId ? 'true' : 'false');
                    tabBtn.textContent = `${s.student_code} · ${s.full_name}`;
                    tabBtn.addEventListener('click', () => {
                        state.selectedStudentId = s.id;
                        renderDashboard(state.dashboard);
                    });
                    siblingTabs.appendChild(tabBtn);
                });
                siblingTabs.hidden = false;
            } else {
                siblingTabs.hidden = true;
            }
        }

        renderSelectedChild(activeChild);
    }

    async function loadFromServer(silent = true) {
        if (!FAMILY_AUTH || !FAMILY_AUTH.hasStoredSession()) {
            showView('signin');
            return;
        }

        if (!silent) {
            refreshBtns.forEach(btn => {
                btn.disabled = true;
                btn.textContent = 'Refreshing...';
            });
        }

        try {
            const user = await FAMILY_AUTH.getCurrentUser();
            if (!user) {
                showView('signin');
                if (!silent) {
                    showToast('Session expired. Please sign in again.', 'error', 3500);
                }
                return;
            }
            state.user = user;

            if (FAMILY_AUTH.isRecoveryPending()) {
                openResetView({ isRecovery: true });
                return;
            }

            const dashboard = await FAMILY_AUTH.rpc('family_portal_dashboard');
            const notice = silent ? FAMILY_AUTH.consumePendingNotice() : null;
            if (!dashboard?.account?.holder_date_of_birth) {
                UI.showAlert(dobAlert, notice?.message || '');
                showView('dob');
                holderDobInput?.focus();
                return;
            }
            showView('profile');
            renderDashboard(dashboard, notice?.message || '');
            if (!silent) {
                showToast('Stats refreshed.', 'success', 3000);
            }
        } catch (err) {
            if (bootLoader && !bootLoader.hidden) {
                showView('signin');
                UI.showAlert(signinAlert, err.message || 'Could not reach server. Please sign in again.', 'info');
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

    // Boot sequence
    async function init() {
        const pendingNotice = FAMILY_AUTH.consumePendingNotice();
        const urlParams = new URLSearchParams(window.location.search || '');
        const resetModeRequested = urlParams.get('mode') === 'reset';

        if (cb.handled && cb.error) {
            showView('signin');
            UI.showAlert(signinAlert, `${cb.error} Try requesting a fresh verification or password reset link.`, 'error');
            return;
        }

        if (cb.handled && cb.isRecovery) {
            openResetView({ isRecovery: true });
            return;
        }

        if (FAMILY_AUTH.hasStoredSession() && (resetModeRequested || FAMILY_AUTH.isRecoveryPending())) {
            const user = await FAMILY_AUTH.getCurrentUser().catch(() => null);
            if (user) {
                state.user = user;
                openResetView({ isRecovery: FAMILY_AUTH.isRecoveryPending() || resetModeRequested });
                return;
            }
        }

        if (!FAMILY_AUTH.hasStoredSession()) {
            showView('signin');
            if (pendingNotice?.message) {
                UI.showAlert(signinAlert, pendingNotice.message, pendingNotice.type || 'info');
            }
            return;
        }

        if (cb.handled && cb.type === 'signup') {
            FAMILY_AUTH.setPendingNotice('Email verified! Click + Add Student to add a student profile.', 'success');
        } else if (pendingNotice?.message) {
            FAMILY_AUTH.setPendingNotice(pendingNotice.message, pendingNotice.type);
        }
        await loadFromServer(true);
    }

    init();

    // Navigation & Utility Actions
    refreshBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            closeMenu();
            loadFromServer(false);
        });
    });

    changePwBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            closeMenu();
            openResetView({ isRecovery: false });
        });
    });

    signoutBtns.forEach(btn => {
        btn.addEventListener('click', async () => {
            closeMenu();
            await FAMILY_AUTH.signOut();
            state.user = null;
            state.dashboard = null;
            state.selectedStudentId = null;
            cleanModeQuery();
            UI.showAlert(signinAlert, '');
            UI.showAlert(profileAlert, '');
            showView('signin');
        });
    });

    openForgotBtn?.addEventListener('click', () => {
        UI.showAlert(forgotAlert, '');
        if (forgotEmail && signinEmail?.value.trim()) {
            forgotEmail.value = signinEmail.value.trim();
        }
        showView('forgot');
        forgotEmail?.focus();
    });

    backToSigninBtn?.addEventListener('click', () => {
        UI.showAlert(signinAlert, '');
        showView('signin');
        signinEmail?.focus();
    });

    resetCancelBtn?.addEventListener('click', () => {
        FAMILY_AUTH.clearRecoveryPending();
        cleanModeQuery();
        showView('profile');
    });

    editCancelBtn?.addEventListener('click', closeEditMode);
    editCancelTopBtn?.addEventListener('click', closeEditMode);

    // Sign In submit (Email + Password)
    signinForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        UI.showAlert(signinAlert, '');

        const email = signinEmail.value.trim().toLowerCase();
        const password = signinPassword.value;

        if (!email || !password) {
            UI.showAlert(signinAlert, 'Please enter both your email address and password.');
            return;
        }

        signinSubmit.disabled = true;
        signinSubmit.textContent = 'Signing In...';

        try {
            await FAMILY_AUTH.signInWithPassword(email, password);
            signinPassword.value = '';
            await loadFromServer(true);
        } catch (err) {
            const msg = String(err.message || 'Sign in failed.');
            if (err.code === 'email_not_confirmed' || msg.toLowerCase().includes('email not confirmed')) {
                signinAlert.innerHTML = '';
                signinAlert.appendChild(document.createTextNode('Your email address is not verified yet. Check your Gmail or '));
                const resendBtn = document.createElement('button');
                resendBtn.type = 'button';
                resendBtn.className = 'portal-inline-link-btn';
                resendBtn.textContent = 'resend verification email';
                resendBtn.addEventListener('click', async () => {
                    resendBtn.disabled = true;
                    try {
                        await FAMILY_AUTH.resendSignupConfirmation(email, `${window.location.origin}${PORTAL_URL}`);
                        UI.showAlert(signinAlert, `Verification email sent to ${email}. Click the link inside to open your profile.`, 'success');
                    } catch (resendErr) {
                        UI.showAlert(signinAlert, resendErr.message || 'Could not resend verification email.');
                    }
                });
                signinAlert.appendChild(resendBtn);
                signinAlert.className = 'portal-alert is-visible portal-alert--info';
            } else {
                UI.showAlert(signinAlert, msg);
            }
        } finally {
            signinSubmit.disabled = false;
            signinSubmit.textContent = 'Sign In to Portal';
        }
    });

    // Forgot Password submit
    forgotForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        UI.showAlert(forgotAlert, '');

        const email = forgotEmail.value.trim().toLowerCase();
        if (!email || !email.includes('@')) {
            UI.showAlert(forgotAlert, 'Please enter a valid email address.');
            return;
        }

        forgotSubmit.disabled = true;
        forgotSubmit.textContent = 'Sending...';

        try {
            await FAMILY_AUTH.resetPasswordForEmail(email, `${window.location.origin}${PORTAL_URL}`);
            UI.showAlert(
                forgotAlert,
                `If an account exists for ${email}, a password reset link has been sent. Please check your Inbox and Spam folder.`,
                'success'
            );
            let waitSec = 45;
            clearInterval(state.forgotCooldownTimer);
            forgotSubmit.textContent = `Wait ${waitSec}s to resend`;
            state.forgotCooldownTimer = setInterval(() => {
                waitSec -= 1;
                if (waitSec <= 0) {
                    clearInterval(state.forgotCooldownTimer);
                    forgotSubmit.disabled = false;
                    forgotSubmit.textContent = 'Send Reset Link';
                } else {
                    forgotSubmit.textContent = `Wait ${waitSec}s to resend`;
                }
            }, 1000);
            return;
        } catch (err) {
            UI.showAlert(forgotAlert, err.message || 'Could not send reset email. Please try again shortly.');
            forgotSubmit.disabled = false;
            forgotSubmit.textContent = 'Send Reset Link';
        }
    });

    // Reset / Update Password submit
    resetForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        UI.showAlert(resetAlert, '');

        const pw = resetPassword.value;
        const pwConfirm = resetPasswordConfirm.value;

        if (pw.length < 8) {
            UI.showAlert(resetAlert, 'Password must be at least 8 characters long.');
            return;
        }
        if (pw !== pwConfirm) {
            UI.showAlert(resetAlert, 'Passwords do not match.');
            return;
        }

        resetSubmit.disabled = true;
        resetSubmit.textContent = 'Saving...';

        try {
            await FAMILY_AUTH.updatePassword(pw);
            cleanModeQuery();
            resetPassword.value = '';
            resetPasswordConfirm.value = '';
            await loadFromServer(true);
            showToast('Password updated successfully.', 'success', 3500);
        } catch (err) {
            UI.showAlert(resetAlert, err.message || 'Could not update password. Please request a fresh reset link.');
        } finally {
            resetSubmit.disabled = false;
            resetSubmit.textContent = 'Save New Password';
        }
    });

    if (holderDobInput) {
        holderDobInput.max = UI.todayLocalIso();
        const updateHolderDobUi = () => {
            const age = UI.calculateAge(holderDobInput.value);
            if (holderAgeBadge) holderAgeBadge.textContent = age === null ? 'Age: —' : `Age: ${age} yrs`;
            if (holderDobNotice) holderDobNotice.classList.toggle('is-visible', age !== null && age < 18);
        };
        holderDobInput.addEventListener('change', updateHolderDobUi);
        holderDobInput.addEventListener('input', updateHolderDobUi);
        updateHolderDobUi();
    }

    dobForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        UI.showAlert(dobAlert, '');
        const dob = holderDobInput?.value || '';
        const age = UI.calculateAge(dob);
        if (age === null) {
            UI.showAlert(dobAlert, 'Please enter a valid date of birth.');
            return;
        }
        dobSubmit.disabled = true;
        dobSubmit.textContent = 'Saving...';
        try {
            await FAMILY_AUTH.rpc('family_ensure_account', { p_holder_dob: dob });
            await loadFromServer(true);
        } catch (err) {
            UI.showAlert(dobAlert, err.message || 'Could not save date of birth.');
        } finally {
            dobSubmit.disabled = false;
            dobSubmit.textContent = 'Continue to Profile';
        }
    });

    // Save Edited Child Profile submit
    editForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        UI.showAlert(editAlert, '');

        if (!state.editingStudentId) return;
        const { error, payload } = editFields.validateAndBuildPayload();
        if (error) {
            UI.showAlert(editAlert, error);
            return;
        }

        editSubmit.disabled = true;
        editSubmit.textContent = 'Saving Changes...';

        try {
            await FAMILY_AUTH.rpc('family_update_student', {
                p_student_id: state.editingStudentId,
                ...payload
            });
            closeEditMode();
            await loadFromServer(true);
            showToast('Student details updated.', 'success', 3000);
        } catch (err) {
            UI.showAlert(editAlert, err.message || 'Could not update student details.');
        } finally {
            editSubmit.disabled = false;
            editSubmit.textContent = 'Save Student Details';
        }
    });
});
