document.addEventListener('DOMContentLoaded', () => {
    const DASHBOARD_URL = '/portal/student.html';

    // Navbar & contact auth state elements (index.html)
    const navSigninBtn = document.getElementById('nav-register-btn');
    const navProfileBtn = document.getElementById('nav-profile-btn');
    const navProfileInitials = document.getElementById('nav-profile-initials');
    const mobileSigninBtn = document.getElementById('mobile-register-btn');
    const mobileProfileBtn = document.getElementById('mobile-profile-btn');
    const contactSigninBtn = document.getElementById('btn-portal-signin');
    const contactRegisterBtn = document.getElementById('btn-portal-register');

    function getInitials(fullName) {
        const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
        if (parts.length === 0) return 'S';
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }

    function setHeaderAuthState(student) {
        const isSignedIn = Boolean(student);
        const initials = student ? getInitials(student.full_name) : '';
        const label = student ? `${student.full_name} (${student.student_code || 'Profile'})` : 'Student Profile';

        if (navSigninBtn) navSigninBtn.hidden = isSignedIn;
        if (mobileSigninBtn) mobileSigninBtn.hidden = isSignedIn;

        if (navProfileBtn) {
            navProfileBtn.hidden = !isSignedIn;
            if (student) navProfileBtn.title = label;
        }
        if (navProfileInitials) navProfileInitials.textContent = initials;

        if (mobileProfileBtn) mobileProfileBtn.hidden = !isSignedIn;
        if (contactSigninBtn) contactSigninBtn.hidden = isSignedIn;
        if (contactRegisterBtn) contactRegisterBtn.hidden = isSignedIn;
    }

    async function syncHeaderSession() {
        if (!navSigninBtn && !navProfileBtn) return;
        if (!window.SAMS_SESSION?.getToken()) {
            setHeaderAuthState(null);
            return;
        }
        try {
            const me = await window.SAMS_SESSION.fetchMe();
            setHeaderAuthState(me?.student || null);
        } catch (_) {
            // Keep Sign In / Register visible if offline or transient error
        }
    }

    syncHeaderSession();

    // Standalone /portal/register/ page logic
    const registerForm = document.getElementById('portal-register-form');
    if (!registerForm) return;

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

    if (regDob) {
        regDob.max = new Date().toISOString().split('T')[0];
    }
    updateAgeRequirements();
    updateOccupationFields();

    regDob?.addEventListener('change', updateAgeRequirements);
    regDob?.addEventListener('input', updateAgeRequirements);
    regOccupationStatus?.addEventListener('change', updateOccupationFields);

    // Mobile drawer toggle for standalone /portal/register/
    const hamburger = document.getElementById('hamburger');
    const navLinks = document.getElementById('nav-links');
    if (hamburger && navLinks) {
        const navOverlay = document.createElement('div');
        navOverlay.className = 'nav-overlay';
        navOverlay.setAttribute('aria-hidden', 'true');
        document.body.appendChild(navOverlay);
        const closeMenu = () => {
            navLinks.classList.remove('open');
            hamburger.classList.remove('open');
            navOverlay.classList.remove('visible');
            document.body.classList.remove('menu-open');
        };
        hamburger.addEventListener('click', () => {
            const isOpen = navLinks.classList.toggle('open');
            hamburger.classList.toggle('open', Boolean(isOpen));
            navOverlay.classList.toggle('visible', Boolean(isOpen));
            document.body.classList.toggle('menu-open', Boolean(isOpen));
        });
        navOverlay.addEventListener('click', closeMenu);
        navLinks.querySelectorAll('a').forEach(a => a.addEventListener('click', closeMenu));
    }

    registerForm.addEventListener('submit', async (e) => {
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
                regAlert.textContent = `${res.message} (Student ID: ${res.student_code}) `;
                const signInLink = document.createElement('a');
                signInLink.href = DASHBOARD_URL;
                signInLink.textContent = 'Sign in here';
                signInLink.style.fontWeight = '700';
                signInLink.style.textDecoration = 'underline';
                regAlert.appendChild(signInLink);
                regAlert.className = 'portal-alert is-visible portal-alert--info';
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
});
