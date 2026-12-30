document.addEventListener('DOMContentLoaded', () => {
    const DASHBOARD_URL = '/portal/student.html';
    const FAMILY_AUTH = window.SAMS_FAMILY_AUTH;

    const cb = FAMILY_AUTH ? FAMILY_AUTH.consumeCallbackFromUrl() : { handled: false };

    // Index page elements
    const navSigninBtn = document.getElementById('nav-register-btn');
    const navProfileBtn = document.getElementById('nav-profile-btn');
    const navProfileInitials = document.getElementById('nav-profile-initials');
    const mobileSigninBtn = document.getElementById('mobile-register-btn');
    const mobileProfileBtn = document.getElementById('mobile-profile-btn');
    const contactSigninBtn = document.getElementById('btn-portal-signin');
    const contactRegisterBtn = document.getElementById('btn-portal-register');

    const isRegisterPage = Boolean(document.getElementById('reg-account-card'));

    // Handle auth email redirects that land on index.html (Site URL fallback)
    if (!isRegisterPage && cb.handled) {
        if (cb.error) {
            FAMILY_AUTH.setPendingNotice(cb.error, 'error');
            window.location.replace(DASHBOARD_URL);
            return;
        }
        if (cb.isRecovery) {
            window.location.replace(`${DASHBOARD_URL}?mode=reset`);
            return;
        }
        if (cb.type === 'signup') {
            FAMILY_AUTH.setPendingNotice('Email verified! Complete your student registration from your profile.', 'success');
            window.location.replace(DASHBOARD_URL);
            return;
        }
        window.location.replace(DASHBOARD_URL);
        return;
    }

    function getInitials(labelSource) {
        const clean = String(labelSource || '').trim();
        if (!clean) return 'S';
        if (clean.includes('@')) {
            const prefix = clean.split('@')[0];
            return (prefix.slice(0, 2) || 'S').toUpperCase();
        }
        const parts = clean.split(/\s+/).filter(Boolean);
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }

    function setHeaderAuthState(user, dashboard) {
        const isSignedIn = Boolean(user);
        const children = Array.isArray(dashboard?.children) ? dashboard.children : [];
        const firstChildName = children[0]?.student?.full_name || '';
        const initials = isSignedIn ? getInitials(firstChildName || user.email) : '';

        let label = 'Student Profile';
        if (children.length === 1) {
            label = `${firstChildName} (${children[0].student.student_code || 'Profile'})`;
        } else if (children.length > 1) {
            label = `${user.email} (${children.length} students)`;
        } else if (user?.email) {
            label = `${user.email} (Student Portal)`;
        }

        if (navSigninBtn) navSigninBtn.hidden = isSignedIn;
        if (mobileSigninBtn) mobileSigninBtn.hidden = isSignedIn;

        if (navProfileBtn) {
            navProfileBtn.hidden = !isSignedIn;
            if (isSignedIn) navProfileBtn.title = label;
        }
        if (navProfileInitials) navProfileInitials.textContent = initials;

        if (mobileProfileBtn) mobileProfileBtn.hidden = !isSignedIn;
        if (contactSigninBtn) contactSigninBtn.hidden = isSignedIn;
        if (contactRegisterBtn) contactRegisterBtn.hidden = isSignedIn;
    }

    async function syncHeaderSession() {
        if (!navSigninBtn && !navProfileBtn) return;
        if (!FAMILY_AUTH || !FAMILY_AUTH.hasStoredSession()) {
            setHeaderAuthState(null, null);
            return;
        }
        try {
            const user = await FAMILY_AUTH.getCurrentUser();
            if (!user) {
                setHeaderAuthState(null, null);
                return;
            }
            const dashboard = await FAMILY_AUTH.rpc('family_portal_dashboard');
            setHeaderAuthState(user, dashboard);
        } catch (_) {
            // Keep Sign In / Register visible on offline or transient error
        }
    }

    if (!isRegisterPage) {
        syncHeaderSession();
        return;
    }

    // ------------------------------------------------------------------------
    // STANDALONE /portal/register/ CONTROLLER
    // ------------------------------------------------------------------------
    const UI = window.SAMS_FAMILY_UI;
    const closeMenu = UI.attachMobileDrawer();
    UI.bindPasswordToggles(document);

    const bootLoader = document.getElementById('reg-boot-loader');
    const accountCard = document.getElementById('reg-account-card');
    const verifyCard = document.getElementById('reg-verify-card');
    const studentCard = document.getElementById('reg-student-card');

    const navPortalLinks = document.querySelectorAll('[data-nav-portal-link]');
    const signoutBtns = document.querySelectorAll('[data-reg-signout]');

    const signupForm = document.getElementById('reg-signup-form');
    const signupAlert = document.getElementById('reg-signup-alert');
    const signupEmail = document.getElementById('signup-email');
    const signupDob = document.getElementById('signup-dob');
    const signupAgeBadge = document.getElementById('signup-age-badge');
    const signupDobNotice = document.getElementById('signup-dob-notice');
    const signupPassword = document.getElementById('signup-password');
    const signupPasswordConfirm = document.getElementById('signup-password-confirm');
    const signupSubmit = document.getElementById('reg-signup-submit');

    const verifyEmailLabel = document.getElementById('verify-email-label');
    const verifyAlert = document.getElementById('reg-verify-alert');
    const resendBtn = document.getElementById('btn-resend-verify');
    const changeEmailBtn = document.getElementById('btn-change-signup-email');

    const regStudentEyebrow = document.getElementById('reg-student-eyebrow');
    const regStudentHeading = document.getElementById('reg-student-heading');
    const regStudentSubtitle = document.getElementById('reg-student-subtitle');
    const regExistingProfiles = document.getElementById('reg-existing-profiles');
    const regModePicker = document.getElementById('reg-mode-picker');
    const modeSelfBtn = document.getElementById('btn-mode-self');
    const modeChildBtn = document.getElementById('btn-mode-child');
    const regLimitNotice = document.getElementById('reg-limit-notice');
    const regDobLockHint = document.getElementById('reg-dob-lock-hint');

    const registerForm = document.getElementById('portal-register-form');
    const regAlert = document.getElementById('portal-register-alert');
    const regSubmit = document.getElementById('portal-register-submit');

    const studentFields = UI.createStudentFieldsController({
        fullName: 'reg-full-name',
        dob: 'reg-dob',
        ageBadge: 'reg-age-badge',
        phone: 'reg-phone',
        phoneReq: 'reg-phone-req',
        guardianName: 'reg-guardian-name',
        guardianNameReq: 'reg-guardian-name-req',
        guardianPhone: 'reg-guardian-phone',
        guardianPhoneReq: 'reg-guardian-phone-req',
        address: 'reg-address',
        email: 'reg-email',
        bloodGroup: 'reg-blood-group',
        occupationStatus: 'reg-occupation-status',
        schoolFields: 'reg-school-fields',
        schoolName: 'reg-school-name',
        schoolBoard: 'reg-school-board',
        collegeFields: 'reg-college-fields',
        collegeName: 'reg-college-name'
    });

    if (signupDob) {
        signupDob.max = UI.todayLocalIso();
    }

    function updateSignupDobFeedback() {
        const age = UI.calculateAge(signupDob?.value);
        if (signupAgeBadge) {
            signupAgeBadge.textContent = age === null ? 'Age: —' : `Age: ${age} yrs`;
        }
        if (signupDobNotice) {
            signupDobNotice.classList.toggle('is-visible', age !== null && age < 18);
        }
    }
    signupDob?.addEventListener('change', updateSignupDobFeedback);
    signupDob?.addEventListener('input', updateSignupDobFeedback);
    updateSignupDobFeedback();

    let pendingVerifyEmail = '';
    let resendCooldownTimer = null;
    let currentUser = null;
    let currentDashboard = null;
    let activeRelationship = 'child';

    function showCard(view) {
        if (bootLoader) bootLoader.hidden = view !== 'boot';
        if (accountCard) accountCard.hidden = view !== 'account';
        if (verifyCard) verifyCard.hidden = view !== 'verify';
        if (studentCard) studentCard.hidden = view !== 'student';

        const authed = view === 'student';
        navPortalLinks.forEach(a => {
            a.textContent = authed ? 'My Portal' : 'Sign In';
        });
        signoutBtns.forEach(b => { b.hidden = !authed; });
    }

    function startResendCooldown(seconds = 60) {
        clearInterval(resendCooldownTimer);
        if (!resendBtn) return;
        let remaining = seconds;
        resendBtn.disabled = true;
        resendBtn.textContent = `Resend Email (${remaining}s)`;
        resendCooldownTimer = setInterval(() => {
            remaining -= 1;
            if (remaining <= 0) {
                clearInterval(resendCooldownTimer);
                resendBtn.disabled = false;
                resendBtn.textContent = 'Resend Verification Email';
            } else {
                resendBtn.textContent = `Resend Email (${remaining}s)`;
            }
        }, 1000);
    }

    function showVerificationView(email) {
        pendingVerifyEmail = email;
        if (verifyEmailLabel) verifyEmailLabel.textContent = email;
        showCard('verify');
    }

    function applyRegistrationMode(mode) {
        const acct = currentDashboard?.account || {};
        const children = Array.isArray(currentDashboard?.children) ? currentDashboard.children : [];
        const isAdult = Boolean(acct.is_adult);
        const els = studentFields.elements;

        // Enforce adult/minor capability boundaries in UI too
        if (!isAdult) {
            activeRelationship = 'self';
        } else if (!acct.can_register_self) {
            activeRelationship = 'child';
        } else {
            activeRelationship = mode === 'self' ? 'self' : 'child';
        }

        if (modeSelfBtn) {
            modeSelfBtn.classList.toggle('is-active', activeRelationship === 'self');
            modeSelfBtn.setAttribute('aria-selected', activeRelationship === 'self' ? 'true' : 'false');
        }
        if (modeChildBtn) {
            modeChildBtn.classList.toggle('is-active', activeRelationship === 'child');
            modeChildBtn.setAttribute('aria-selected', activeRelationship === 'child' ? 'true' : 'false');
        }

        UI.showAlert(regAlert, '');

        if (!isAdult) {
            if (regStudentEyebrow) regStudentEyebrow.textContent = 'Student Registration';
            if (regStudentHeading) regStudentHeading.textContent = 'Register My Profile';
            if (regStudentSubtitle) {
                regStudentSubtitle.textContent = 'Under-18 accounts can register their own skater profile. Parent/guardian contact details are required.';
            }
            studentFields.setDobLocked(true, acct.holder_date_of_birth);
            if (regDobLockHint) regDobLockHint.hidden = false;
            if (els.email && !els.email.value && currentUser?.email) {
                els.email.value = currentUser.email;
            }
            return;
        }

        if (activeRelationship === 'self') {
            if (regStudentEyebrow) regStudentEyebrow.textContent = 'Self Registration';
            if (regStudentHeading) regStudentHeading.textContent = 'Register Myself';
            if (regStudentSubtitle) {
                regStudentSubtitle.textContent = 'Your date of birth is pre-filled from your account. Parent/guardian fields are optional.';
            }
            studentFields.setDobLocked(true, acct.holder_date_of_birth);
            if (regDobLockHint) regDobLockHint.hidden = false;
            if (els.email && currentUser?.email) {
                els.email.value = currentUser.email;
            }
            // Clear guardian prefill if toggled from child -> self when blank/identical
            if (els.phone && !els.phone.value && acct.primary_phone) {
                els.phone.value = acct.primary_phone;
            }
        } else {
            const hasChildAlready = children.some(c => c.student?.relationship === 'child');
            if (regStudentEyebrow) regStudentEyebrow.textContent = 'Child Registration';
            if (regStudentHeading) regStudentHeading.textContent = hasChildAlready ? 'Add Another Child' : 'Register My Child';
            if (regStudentSubtitle) {
                regStudentSubtitle.textContent = 'Enter your child\'s details below. You can add as many children as needed from your profile.';
            }
            studentFields.setDobLocked(false, '');
            if (regDobLockHint) regDobLockHint.hidden = true;

            const selfProfile = children.find(c => c.student?.relationship === 'self')?.student;
            const firstChild = children.find(c => c.student?.relationship === 'child')?.student;
            const contactSource = selfProfile || firstChild;

            if (els.email && !els.email.value && currentUser?.email) {
                els.email.value = currentUser.email;
            }
            if (contactSource) {
                if (els.guardianName && !els.guardianName.value) {
                    els.guardianName.value = selfProfile ? selfProfile.full_name : (firstChild?.guardian_name || '');
                }
                if (els.guardianPhone && !els.guardianPhone.value) {
                    els.guardianPhone.value = selfProfile
                        ? (selfProfile.phone || acct.primary_phone || '')
                        : (firstChild?.guardian_phone || acct.primary_phone || '');
                }
                if (els.address && !els.address.value && contactSource.address) {
                    els.address.value = contactSource.address;
                }
            } else if (acct.primary_phone && els.guardianPhone && !els.guardianPhone.value) {
                els.guardianPhone.value = acct.primary_phone;
            }
            studentFields.refreshUi();
        }
    }

    function showStudentStep(user, dashboard) {
        currentUser = user;
        currentDashboard = dashboard;
        const acct = dashboard?.account || {};
        const children = Array.isArray(dashboard?.children) ? dashboard.children : [];

        // Require holder DOB before registering students
        if (!acct.holder_date_of_birth) {
            FAMILY_AUTH.setPendingNotice('Please confirm your account date of birth before adding a student.', 'info');
            window.location.replace(DASHBOARD_URL);
            return;
        }

        if (regExistingProfiles) {
            regExistingProfiles.innerHTML = '';
            if (children.length > 0) {
                const label = document.createElement('span');
                label.className = 'portal-hint';
                label.textContent = 'Already registered: ';
                regExistingProfiles.appendChild(label);
                children.forEach(c => {
                    const chip = document.createElement('span');
                    chip.className = 'portal-class-chip';
                    chip.textContent = `${c.student.student_code} · ${c.student.full_name}`;
                    regExistingProfiles.appendChild(chip);
                });
                regExistingProfiles.hidden = false;
            } else {
                regExistingProfiles.hidden = true;
            }
        }

        // Minor (< 18) with existing profile cannot add another profile
        if (!acct.is_adult && children.length >= 1) {
            if (regStudentEyebrow) regStudentEyebrow.textContent = 'Student Registration';
            if (regStudentHeading) regStudentHeading.textContent = 'Profile Limit Reached';
            if (regStudentSubtitle) regStudentSubtitle.textContent = '';
            if (regModePicker) regModePicker.hidden = true;
            if (registerForm) registerForm.hidden = true;
            if (regLimitNotice) regLimitNotice.hidden = false;
            showCard('student');
            return;
        }

        if (registerForm) registerForm.hidden = false;
        if (regLimitNotice) regLimitNotice.hidden = true;

        const showPicker = Boolean(acct.is_adult && acct.can_register_self);
        if (regModePicker) regModePicker.hidden = !showPicker;

        const params = new URLSearchParams(window.location.search || '');
        const requestedMode = (params.get('mode') || '').toLowerCase();

        let initialMode = 'child';
        if (!acct.is_adult) {
            initialMode = 'self';
        } else if (!acct.can_register_self) {
            initialMode = 'child';
        } else if (requestedMode === 'child') {
            initialMode = 'child';
        } else {
            initialMode = 'self';
        }

        applyRegistrationMode(initialMode);
        showCard('student');
    }

    modeSelfBtn?.addEventListener('click', () => applyRegistrationMode('self'));
    modeChildBtn?.addEventListener('click', () => applyRegistrationMode('child'));

    async function bootRegisterFlow() {
        const pendingNotice = FAMILY_AUTH.consumePendingNotice();

        if (cb.handled && cb.isRecovery) {
            window.location.replace(`${DASHBOARD_URL}?mode=reset`);
            return;
        }

        if (cb.handled && cb.error) {
            showCard('account');
            UI.showAlert(signupAlert, `${cb.error} Please sign up again or sign in on the Student Portal.`, 'error');
            return;
        }

        if (FAMILY_AUTH.hasStoredSession()) {
            try {
                const user = await FAMILY_AUTH.getCurrentUser();
                if (user) {
                    if (FAMILY_AUTH.isRecoveryPending()) {
                        window.location.replace(`${DASHBOARD_URL}?mode=reset`);
                        return;
                    }
                    const dashboard = await FAMILY_AUTH.rpc('family_portal_dashboard');
                    showStudentStep(user, dashboard);
                    if (pendingNotice?.message) {
                        UI.showAlert(regAlert, pendingNotice.message, pendingNotice.type || 'success');
                    }
                    return;
                }
            } catch (err) {
                showCard('account');
                UI.showAlert(signupAlert, err.message || 'Could not load your account. Please sign in or try again.');
                return;
            }
        }

        showCard('account');
        if (pendingNotice?.message) {
            UI.showAlert(signupAlert, pendingNotice.message, pendingNotice.type || 'info');
        }
    }

    signupForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        UI.showAlert(signupAlert, '');

        const email = signupEmail.value.trim().toLowerCase();
        const dob = signupDob?.value || '';
        const age = UI.calculateAge(dob);
        const password = signupPassword.value;
        const confirmPw = signupPasswordConfirm.value;

        if (!email || !email.includes('@')) {
            UI.showAlert(signupAlert, 'Please enter a valid email address.');
            return;
        }
        if (age === null) {
            UI.showAlert(signupAlert, 'Please enter the account holder\'s date of birth.');
            return;
        }
        if (password.length < 8) {
            UI.showAlert(signupAlert, 'Password must be at least 8 characters long.');
            return;
        }
        if (password !== confirmPw) {
            UI.showAlert(signupAlert, 'Passwords do not match.');
            return;
        }

        signupSubmit.disabled = true;
        signupSubmit.textContent = 'Creating Account...';

        try {
            const redirectUrl = `${window.location.origin}${DASHBOARD_URL}`;
            const res = await FAMILY_AUTH.signUp(email, password, redirectUrl, { holder_dob: dob });

            if (res.hasSession) {
                await FAMILY_AUTH.rpc('family_ensure_account', { p_holder_dob: dob }).catch(() => null);
                FAMILY_AUTH.setPendingNotice('Account created! Choose how you would like to register below.', 'success');
                window.location.href = DASHBOARD_URL;
                return;
            } else if (res.accountExistsHint) {
                signupAlert.innerHTML = '';
                signupAlert.appendChild(document.createTextNode('An account with this email already exists. '));
                const link = document.createElement('a');
                link.href = DASHBOARD_URL;
                link.textContent = 'Sign in or reset password here';
                link.style.fontWeight = '700';
                link.style.textDecoration = 'underline';
                signupAlert.appendChild(link);
                signupAlert.className = 'portal-alert is-visible portal-alert--info';
            } else {
                showVerificationView(email);
                startResendCooldown(45);
            }
        } catch (err) {
            UI.showAlert(signupAlert, err.message || 'Could not create your account. Please try again.');
        } finally {
            signupSubmit.disabled = false;
            signupSubmit.textContent = 'Create Account';
        }
    });

    resendBtn?.addEventListener('click', async () => {
        if (!pendingVerifyEmail) return;
        UI.showAlert(verifyAlert, '');
        resendBtn.disabled = true;
        try {
            await FAMILY_AUTH.resendSignupConfirmation(pendingVerifyEmail, `${window.location.origin}${DASHBOARD_URL}`);
            UI.showAlert(verifyAlert, `Confirmation link re-sent to ${pendingVerifyEmail}. Please check your Inbox and Spam folder.`, 'success');
            startResendCooldown(60);
        } catch (err) {
            UI.showAlert(verifyAlert, err.message || 'Could not resend email right now. Please wait a minute.');
            resendBtn.disabled = false;
        }
    });

    changeEmailBtn?.addEventListener('click', () => {
        clearInterval(resendCooldownTimer);
        if (resendBtn) {
            resendBtn.disabled = false;
            resendBtn.textContent = 'Resend Verification Email';
        }
        showCard('account');
        signupEmail?.focus();
    });

    signoutBtns.forEach(btn => {
        btn.addEventListener('click', async () => {
            closeMenu();
            await FAMILY_AUTH.signOut();
            UI.showAlert(signupAlert, '');
            UI.showAlert(regAlert, '');
            showCard('account');
        });
    });

    registerForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        UI.showAlert(regAlert, '');

        const { error, payload } = studentFields.validateAndBuildPayload();
        if (error) {
            UI.showAlert(regAlert, error);
            return;
        }

        regSubmit.disabled = true;
        regSubmit.textContent = 'Saving Student...';

        try {
            const res = await FAMILY_AUTH.rpc('family_register_student', {
                ...payload,
                p_relationship: activeRelationship
            });

            if (res?.status === 'created' && res?.student) {
                FAMILY_AUTH.setPendingNotice(
                    `Registration successful! ${res.student.full_name} has been assigned ID ${res.student.student_code}.`,
                    'success'
                );
                window.location.href = DASHBOARD_URL;
            } else if (res?.status === 'duplicate') {
                regAlert.innerHTML = '';
                const codeSuffix = res.student_code ? ` (Student ID: ${res.student_code}) ` : ' ';
                regAlert.appendChild(document.createTextNode(`${res.message}${codeSuffix}`));
                const link = document.createElement('a');
                link.href = DASHBOARD_URL;
                link.textContent = 'Open Student Portal';
                link.style.fontWeight = '700';
                link.style.textDecoration = 'underline';
                regAlert.appendChild(link);
                regAlert.className = 'portal-alert is-visible portal-alert--info';
            } else {
                UI.showAlert(regAlert, 'Unexpected response from server. Please try again.');
            }
        } catch (err) {
            if (err.status === 401) {
                FAMILY_AUTH.clearAuth();
                showCard('account');
                UI.showAlert(signupAlert, 'Your session expired. Please sign in on the Student Portal to continue.', 'info');
                return;
            }
            UI.showAlert(regAlert, err.message || 'Registration failed. Please check your details and try again.');
        } finally {
            regSubmit.disabled = false;
            regSubmit.textContent = 'Complete Student Registration';
        }
    });

    bootRegisterFlow();
});
