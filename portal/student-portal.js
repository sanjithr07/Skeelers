document.addEventListener('DOMContentLoaded', () => {
    const DASHBOARD_URL = '/portal/student.html';
    const REGISTER_URL = '/portal/register/';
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

    // Handle auth email redirects that land on index.html (Site URL fallback, e.g. dashboard password reset)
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
            FAMILY_AUTH.setPendingNotice('Email verified! Complete your student registration below.', 'success');
            window.location.replace(REGISTER_URL);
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
    // STANDALONE /portal/register/ CONTROLLER (2-Step Account -> Student Flow)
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
    const signupPassword = document.getElementById('signup-password');
    const signupPasswordConfirm = document.getElementById('signup-password-confirm');
    const signupSubmit = document.getElementById('reg-signup-submit');

    const verifyEmailLabel = document.getElementById('verify-email-label');
    const verifyAlert = document.getElementById('reg-verify-alert');
    const resendBtn = document.getElementById('btn-resend-verify');
    const changeEmailBtn = document.getElementById('btn-change-signup-email');

    const regFamilyEmail = document.getElementById('reg-family-email');
    const regStudentEyebrow = document.getElementById('reg-student-eyebrow');
    const regStudentHeading = document.getElementById('reg-student-heading');
    const regStudentSubtitle = document.getElementById('reg-student-subtitle');
    const regExistingSiblings = document.getElementById('reg-existing-siblings');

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

    let pendingVerifyEmail = '';
    let resendCooldownTimer = null;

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

    function showStudentStep(user, dashboard) {
        const children = Array.isArray(dashboard?.children) ? dashboard.children : [];
        const hasExisting = children.length > 0;
        const firstChild = hasExisting ? children[0].student : null;

        if (regFamilyEmail) regFamilyEmail.textContent = user.email || dashboard?.account?.email || '';
        if (regStudentEyebrow) {
            regStudentEyebrow.textContent = hasExisting ? 'Student Registration · Add Student' : 'Step 2 of 2 · Student Details';
        }
        if (regStudentHeading) {
            regStudentHeading.textContent = hasExisting ? 'Add Another Student / Sibling' : 'Register Student';
        }
        if (regStudentSubtitle) {
            regStudentSubtitle.textContent = hasExisting
                ? 'Saved contact details are pre-filled below. Update anything specific for this student.'
                : 'Complete the student details below. You can add additional students or siblings anytime from your portal.';
        }

        if (regExistingSiblings) {
            regExistingSiblings.innerHTML = '';
            if (hasExisting) {
                const label = document.createElement('span');
                label.className = 'portal-hint';
                label.textContent = 'Already on this account: ';
                regExistingSiblings.appendChild(label);
                children.forEach(c => {
                    const chip = document.createElement('span');
                    chip.className = 'portal-class-chip';
                    chip.textContent = `${c.student.student_code} · ${c.student.full_name}`;
                    regExistingSiblings.appendChild(chip);
                });
                regExistingSiblings.hidden = false;
            } else {
                regExistingSiblings.hidden = true;
            }
        }

        // Pre-fill family defaults safely without overwriting user edits
        const els = studentFields.elements;
        if (els.email && !els.email.value && user.email) {
            els.email.value = user.email;
        }
        if (firstChild) {
            if (els.guardianName && !els.guardianName.value && firstChild.guardian_name) {
                els.guardianName.value = firstChild.guardian_name;
            }
            if (els.guardianPhone && !els.guardianPhone.value && (firstChild.guardian_phone || dashboard?.account?.primary_phone)) {
                els.guardianPhone.value = firstChild.guardian_phone || dashboard.account.primary_phone;
            }
            if (els.address && !els.address.value && firstChild.address) {
                els.address.value = firstChild.address;
            }
        } else if (dashboard?.account?.primary_phone && els.guardianPhone && !els.guardianPhone.value) {
            els.guardianPhone.value = dashboard.account.primary_phone;
        }
        studentFields.refreshUi();
        showCard('student');
    }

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
                    } else if (cb.handled && cb.type === 'signup') {
                        UI.showAlert(regAlert, 'Email verified! Now fill in the student details to finish registration.', 'success');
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
        const password = signupPassword.value;
        const confirmPw = signupPasswordConfirm.value;

        if (!email || !email.includes('@')) {
            UI.showAlert(signupAlert, 'Please enter a valid email address.');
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
            const redirectUrl = `${window.location.origin}${REGISTER_URL}`;
            const res = await FAMILY_AUTH.signUp(email, password, redirectUrl);

            if (res.hasSession) {
                const user = res.user || await FAMILY_AUTH.getCurrentUser();
                const dashboard = await FAMILY_AUTH.rpc('family_portal_dashboard');
                showStudentStep(user, dashboard);
                UI.showAlert(regAlert, 'Account created! Fill in the student details below to finish registration.', 'success');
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
            signupSubmit.textContent = 'Create Account & Continue';
        }
    });

    resendBtn?.addEventListener('click', async () => {
        if (!pendingVerifyEmail) return;
        UI.showAlert(verifyAlert, '');
        resendBtn.disabled = true;
        try {
            await FAMILY_AUTH.resendSignupConfirmation(pendingVerifyEmail, `${window.location.origin}${REGISTER_URL}`);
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
            const res = await FAMILY_AUTH.rpc('family_register_student', payload);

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
