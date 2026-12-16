document.addEventListener('DOMContentLoaded', () => {
    const modal = document.getElementById('modal-student-portal');
    if (!modal) return;

    const modalBox = modal.querySelector('.modal-box');
    const closeBtn = modal.querySelector('.close-modal-btn');

    const views = {
        signin: document.getElementById('portal-view-signin'),
        register: document.getElementById('portal-view-register')
    };

    const headerEyebrow = document.getElementById('portal-header-eyebrow');
    const headerTitle = document.getElementById('portal-header-title');
    const headerSubtitle = document.getElementById('portal-header-subtitle');

    // Navbar auth state elements
    const navRegisterBtn = document.getElementById('nav-register-btn');
    const navProfileBtn = document.getElementById('nav-profile-btn');
    const navProfileInitials = document.getElementById('nav-profile-initials');
    const mobileRegisterBtn = document.getElementById('mobile-register-btn');
    const mobileProfileBtn = document.getElementById('mobile-profile-btn');
    const contactSigninBtn = document.getElementById('btn-portal-signin');
    const contactRegisterBtn = document.getElementById('btn-portal-register');

    // Sign-in form elements
    const signinForm = document.getElementById('portal-signin-form');
    const signinName = document.getElementById('signin-full-name');
    const signinDob = document.getElementById('signin-dob');
    const signinPhoneWrap = document.getElementById('signin-phone-wrap');
    const signinPhone = document.getElementById('signin-phone');
    const signinAlert = document.getElementById('portal-signin-alert');
    const signinSubmit = document.getElementById('portal-signin-submit');

    // Register form elements
    const registerForm = document.getElementById('portal-register-form');
    const regName = document.getElementById('reg-full-name');
    const regDob = document.getElementById('reg-dob');
    const regAgeBadge = document.getElementById('reg-age-badge');
    const regPhone = document.getElementById('reg-phone');
    const regPhoneReq = document.getElementById('reg-phone-req');
    const regGuardianName = document.getElementById('reg-guardian-name');
    const regGuardianNameReq = document.getElementById('reg-guardian-name-req');
    const regGuardianPhone = document.getElementById('reg-guardian-phone');
    const regGuardianPhoneReq = document.getElementById('reg-guardian-phone-req');
    const regAddress = document.getElementById('reg-address');
    const regEmail = document.getElementById('reg-email');
    const regBloodGroup = document.getElementById('reg-blood-group');
    const regOccupationStatus = document.getElementById('reg-occupation-status');
    const regSchoolFields = document.getElementById('reg-school-fields');
    const regSchoolName = document.getElementById('reg-school-name');
    const regSchoolBoard = document.getElementById('reg-school-board');
    const regCollegeFields = document.getElementById('reg-college-fields');
    const regCollegeName = document.getElementById('reg-college-name');
    const regAlert = document.getElementById('portal-register-alert');
    const regSubmit = document.getElementById('portal-register-submit');

    const DASHBOARD_URL = 'portal/student.html';
    let isSessionVerified = false;

    function getInitials(fullName) {
        const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
        if (parts.length === 0) return 'S';
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }

    function setHeaderAuthState(student) {
        isSessionVerified = Boolean(student);
        const initials = student ? getInitials(student.full_name) : '';
        const label = student ? `${student.full_name} (${student.student_code || 'Profile'})` : 'Student Profile';

        if (navRegisterBtn) navRegisterBtn.hidden = isSessionVerified;
        if (mobileRegisterBtn) mobileRegisterBtn.hidden = isSessionVerified;

        if (navProfileBtn) {
            navProfileBtn.hidden = !isSessionVerified;
            if (student) navProfileBtn.title = label;
        }
        if (navProfileInitials) navProfileInitials.textContent = initials;

        if (mobileProfileBtn) mobileProfileBtn.hidden = !isSessionVerified;
        if (contactSigninBtn) contactSigninBtn.hidden = isSessionVerified;
        if (contactRegisterBtn) contactRegisterBtn.hidden = isSessionVerified;
    }

    async function syncHeaderSession() {
        if (!window.SAMS_SESSION?.getToken()) {
            setHeaderAuthState(null);
            return;
        }
        try {
            const me = await window.SAMS_SESSION.fetchMe();
            setHeaderAuthState(me?.student || null);
        } catch (_) {
            // Keep Register visible if offline/transient error
        }
    }

    function calculateAge(dobStr) {
        if (!dobStr) return null;
        const parts = dobStr.split('-').map(Number);
        if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
        const [y, m, d] = parts;
        const today = new Date();
        let age = today.getFullYear() - y;
        const monthDiff = (today.getMonth() + 1) - m;
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < d)) {
            age -= 1;
        }
        return age >= 0 && age <= 120 ? age : null;
    }

    function setMaxDobBounds() {
        const todayIso = new Date().toISOString().split('T')[0];
        if (signinDob) signinDob.max = todayIso;
        if (regDob) regDob.max = todayIso;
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

    function updateAgeRequirements() {
        const age = calculateAge(regDob?.value);
        if (regAgeBadge) {
            regAgeBadge.textContent = age === null ? 'Age: —' : `Age: ${age} yrs`;
        }
        const isAdult = age !== null && age >= 18;
        if (regPhone) regPhone.required = isAdult;
        if (regPhoneReq) regPhoneReq.textContent = isAdult ? '*' : '(optional)';
        if (regGuardianName) regGuardianName.required = !isAdult;
        if (regGuardianNameReq) regGuardianNameReq.textContent = isAdult ? '(optional)' : '*';
        if (regGuardianPhone) regGuardianPhone.required = !isAdult;
        if (regGuardianPhoneReq) regGuardianPhoneReq.textContent = isAdult ? '(optional)' : '*';
    }

    function updateOccupationFields() {
        const status = regOccupationStatus?.value || '';
        const isSchool = status === 'School';
        const isCollege = status === 'College';

        if (regSchoolFields) regSchoolFields.hidden = !isSchool;
        if (regSchoolName) regSchoolName.required = isSchool;
        if (regSchoolBoard) regSchoolBoard.required = isSchool;

        if (regCollegeFields) regCollegeFields.hidden = !isCollege;
        if (regCollegeName) regCollegeName.required = isCollege;
    }

    function switchView(viewName) {
        const target = viewName === 'register' ? 'register' : 'signin';
        Object.entries(views).forEach(([key, el]) => {
            if (el) el.hidden = key !== target;
        });

        if (target === 'signin') {
            headerEyebrow.textContent = 'Student Portal';
            headerTitle.textContent = 'Sign In';
            headerSubtitle.textContent = 'Enter your full name and date of birth to view your profile, attendance, and fee status.';
        } else {
            headerEyebrow.textContent = 'Student Registration';
            headerTitle.textContent = 'Register with Skeelers';
            headerSubtitle.textContent = 'Create your student profile once. Parents can register siblings using the same phone or email.';
        }

        if (modalBox) modalBox.scrollTop = 0;
    }

    async function openPortal(requestedView) {
        const target = requestedView || 'signin';
        if (target === 'signin' && window.SAMS_SESSION?.getToken()) {
            if (isSessionVerified) {
                window.location.href = DASHBOARD_URL;
                return;
            }
            try {
                const me = await window.SAMS_SESSION.fetchMe();
                if (me?.student) {
                    setHeaderAuthState(me.student);
                    window.location.href = DASHBOARD_URL;
                    return;
                }
                setHeaderAuthState(null);
            } catch (_) {
                // Fall through to Sign In modal if check fails
            }
        }

        setMaxDobBounds();
        updateAgeRequirements();
        updateOccupationFields();
        switchView(target);
        modal.classList.add('is-open');
        document.body.classList.add('modal-open');
        closeBtn?.focus();
    }

    function closePortal() {
        modal.classList.remove('is-open');
        document.body.classList.remove('modal-open');
    }

    // Trigger buttons across navbar & contacts section
    document.querySelectorAll('[data-portal-open]').forEach(trigger => {
        trigger.addEventListener('click', (e) => {
            e.preventDefault();
            openPortal(trigger.dataset.portalOpen || 'signin');
        });
    });

    // Switch view links inside overlay
    document.querySelectorAll('[data-portal-switch]').forEach(btn => {
        btn.addEventListener('click', () => {
            showAlert(signinAlert, '');
            showAlert(regAlert, '');
            switchView(btn.dataset.portalSwitch);
        });
    });

    closeBtn?.addEventListener('click', closePortal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closePortal();
    });

    regDob?.addEventListener('change', updateAgeRequirements);
    regDob?.addEventListener('input', updateAgeRequirements);
    regOccupationStatus?.addEventListener('change', updateOccupationFields);

    // Sign In submission -> store opaque server token & redirect
    signinForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        showAlert(signinAlert, '');

        const fullName = signinName.value.trim();
        const dob = signinDob.value;
        const phone = signinPhoneWrap.hidden ? null : (signinPhone.value.trim() || null);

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
                window.SAMS_SESSION.setSession(res.session_token, res.expires_at);
                window.location.href = DASHBOARD_URL;
            } else if (res?.status === 'needs_phone_disambiguation') {
                signinPhoneWrap.hidden = false;
                signinPhone.focus();
                showAlert(signinAlert, res.message || 'Please also enter your registered phone number.', 'info');
            } else {
                showAlert(
                    signinAlert,
                    'No student profile matched that name and date of birth. Check spelling or click "Register here" below.'
                );
            }
        } catch (err) {
            showAlert(signinAlert, err.message || 'Could not look up your profile. Please try again.');
        } finally {
            signinSubmit.disabled = false;
            signinSubmit.textContent = 'Sign In & View Profile';
        }
    });

    // Student Registration submission -> store opaque server token & redirect
    registerForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        showAlert(regAlert, '');

        const age = calculateAge(regDob.value);
        if (age === null) {
            showAlert(regAlert, 'Please enter a valid date of birth.');
            return;
        }
        if (age < 18 && (!regGuardianName.value.trim() || !regGuardianPhone.value.trim())) {
            showAlert(regAlert, 'Parent/guardian name and phone are required for students under 18.');
            return;
        }
        if (age >= 18 && !regPhone.value.trim() && !regGuardianPhone.value.trim()) {
            showAlert(regAlert, 'Phone number is required for students 18 and above.');
            return;
        }

        const occupation = regOccupationStatus.value;
        if (!occupation) {
            showAlert(regAlert, 'Please select your current status (School, College, Working, or Other).');
            return;
        }
        if (occupation === 'School' && (!regSchoolName.value.trim() || !regSchoolBoard.value)) {
            showAlert(regAlert, 'Please enter both school name and school board.');
            return;
        }
        if (occupation === 'College' && !regCollegeName.value.trim()) {
            showAlert(regAlert, 'Please enter your college name.');
            return;
        }

        regSubmit.disabled = true;
        regSubmit.textContent = 'Registering...';

        try {
            const res = await window.samsRpc('register_student', {
                p_full_name: regName.value.trim(),
                p_date_of_birth: regDob.value,
                p_address: regAddress.value.trim(),
                p_phone: regPhone.value.trim() || null,
                p_guardian_name: regGuardianName.value.trim() || null,
                p_guardian_phone: regGuardianPhone.value.trim() || null,
                p_email: regEmail.value.trim() || null,
                p_blood_group: regBloodGroup.value || null,
                p_occupation_status: occupation,
                p_school_name: occupation === 'School' ? regSchoolName.value.trim() : null,
                p_school_board: occupation === 'School' ? regSchoolBoard.value : null,
                p_college_name: occupation === 'College' ? regCollegeName.value.trim() : null
            });

            if (res?.status === 'created' && res?.session_token) {
                window.SAMS_SESSION.setSession(
                    res.session_token,
                    res.expires_at,
                    `Registration successful! Your Student ID is ${res.student.student_code}.`
                );
                window.location.href = DASHBOARD_URL;
            } else if (res?.status === 'duplicate') {
                signinName.value = regName.value.trim();
                signinDob.value = regDob.value;
                switchView('signin');
                showAlert(
                    signinAlert,
                    `${res.message} (Student ID: ${res.student_code})`,
                    'info'
                );
            } else {
                showAlert(regAlert, 'Unexpected response from server. Please try again.');
            }
        } catch (err) {
            showAlert(regAlert, err.message || 'Registration failed. Please check your details and try again.');
        } finally {
            regSubmit.disabled = false;
            regSubmit.textContent = 'Complete Registration';
        }
    });

    // Verify existing session token with Supabase to toggle header profile icon
    syncHeaderSession();
});
