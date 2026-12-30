// Shared UI & student-profile form helpers used by /portal/register/ and /portal/student.html
window.SAMS_FAMILY_UI = (() => {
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
        const parts = String(dobStr).split('-').map(Number);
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

    function todayLocalIso() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    function formatDate(isoDate) {
        if (!isoDate) return '—';
        const dt = new Date(`${isoDate}T00:00:00`);
        if (Number.isNaN(dt.getTime())) return isoDate;
        return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    function formatMonth(isoMonth) {
        if (!isoMonth) return '—';
        const dt = new Date(`${isoMonth}T00:00:00`);
        if (Number.isNaN(dt.getTime())) return isoMonth;
        return dt.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
    }

    function attachMobileDrawer() {
        const hamburger = document.getElementById('hamburger');
        const navLinks = document.getElementById('nav-links');
        if (!hamburger || !navLinks) {
            return () => {};
        }

        const navOverlay = document.createElement('div');
        navOverlay.className = 'nav-overlay';
        navOverlay.setAttribute('aria-hidden', 'true');
        document.body.appendChild(navOverlay);

        function closeMenu() {
            navLinks.classList.remove('open');
            hamburger.classList.remove('open');
            navOverlay.classList.remove('visible');
            document.body.classList.remove('menu-open');
        }

        hamburger.addEventListener('click', () => {
            const isOpen = navLinks.classList.toggle('open');
            hamburger.classList.toggle('open', Boolean(isOpen));
            navOverlay.classList.toggle('visible', Boolean(isOpen));
            document.body.classList.toggle('menu-open', Boolean(isOpen));
        });
        navOverlay.addEventListener('click', closeMenu);
        navLinks.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
        window.addEventListener('resize', () => {
            if (window.innerWidth > 768) closeMenu();
        });

        return closeMenu;
    }

    function bindPasswordToggles(root = document) {
        root.querySelectorAll('[data-toggle-password]').forEach(btn => {
            if (btn.dataset.boundToggle) return;
            btn.dataset.boundToggle = '1';
            btn.addEventListener('click', () => {
                const targetId = btn.getAttribute('data-toggle-password');
                const input = document.getElementById(targetId);
                if (!input) return;
                const showing = input.type === 'text';
                input.type = showing ? 'password' : 'text';
                btn.textContent = showing ? 'Show' : 'Hide';
                btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
            });
        });
    }

    function createStudentFieldsController(ids) {
        const el = {
            fullName: document.getElementById(ids.fullName),
            dob: document.getElementById(ids.dob),
            ageBadge: document.getElementById(ids.ageBadge),
            phone: document.getElementById(ids.phone),
            phoneReq: document.getElementById(ids.phoneReq),
            guardianName: document.getElementById(ids.guardianName),
            guardianNameReq: document.getElementById(ids.guardianNameReq),
            guardianPhone: document.getElementById(ids.guardianPhone),
            guardianPhoneReq: document.getElementById(ids.guardianPhoneReq),
            address: document.getElementById(ids.address),
            email: document.getElementById(ids.email),
            bloodGroup: document.getElementById(ids.bloodGroup),
            occupationStatus: document.getElementById(ids.occupationStatus),
            schoolFields: document.getElementById(ids.schoolFields),
            schoolName: document.getElementById(ids.schoolName),
            schoolBoard: document.getElementById(ids.schoolBoard),
            collegeFields: document.getElementById(ids.collegeFields),
            collegeName: document.getElementById(ids.collegeName)
        };

        if (el.dob) {
            el.dob.max = todayLocalIso();
        }

        function updateAgeRequirements() {
            const age = calculateAge(el.dob?.value);
            if (el.ageBadge) {
                el.ageBadge.textContent = age === null ? 'Age: —' : `Age: ${age} yrs`;
            }
            const isAdult = age !== null && age >= 18;
            if (el.phone) el.phone.required = isAdult;
            if (el.phoneReq) el.phoneReq.textContent = isAdult ? '*' : '(optional)';
            if (el.guardianName) el.guardianName.required = !isAdult;
            if (el.guardianNameReq) el.guardianNameReq.textContent = isAdult ? '(optional)' : '*';
            if (el.guardianPhone) el.guardianPhone.required = !isAdult;
            if (el.guardianPhoneReq) el.guardianPhoneReq.textContent = isAdult ? '(optional)' : '*';
        }

        function updateOccupationFields() {
            const status = el.occupationStatus?.value || '';
            const isSchool = status === 'School';
            const isCollege = status === 'College';

            if (el.schoolFields) el.schoolFields.hidden = !isSchool;
            if (el.schoolName) el.schoolName.required = isSchool;
            if (el.schoolBoard) el.schoolBoard.required = isSchool;

            if (el.collegeFields) el.collegeFields.hidden = !isCollege;
            if (el.collegeName) el.collegeName.required = isCollege;
        }

        el.dob?.addEventListener('change', updateAgeRequirements);
        el.dob?.addEventListener('input', updateAgeRequirements);
        el.occupationStatus?.addEventListener('change', updateOccupationFields);

        updateAgeRequirements();
        updateOccupationFields();

        function setDobLocked(locked, lockedValue = null) {
            if (!el.dob) return;
            if (lockedValue !== null) {
                el.dob.value = lockedValue || '';
            }
            el.dob.disabled = Boolean(locked);
            el.dob.readOnly = Boolean(locked);
            updateAgeRequirements();
        }

        function populate(student = {}) {
            if (el.fullName) el.fullName.value = student.full_name || '';
            if (el.dob) {
                el.dob.value = student.date_of_birth || '';
                el.dob.disabled = Boolean(student.dob_locked);
                el.dob.readOnly = Boolean(student.dob_locked);
            }
            if (el.phone) el.phone.value = student.phone || '';
            if (el.guardianName) el.guardianName.value = student.guardian_name || '';
            if (el.guardianPhone) el.guardianPhone.value = student.guardian_phone || '';
            if (el.address) el.address.value = student.address || '';
            if (el.email) el.email.value = student.email || '';
            if (el.bloodGroup) el.bloodGroup.value = student.blood_group || '';
            if (el.occupationStatus) el.occupationStatus.value = student.occupation_status || '';
            if (el.schoolName) el.schoolName.value = student.school_name || '';
            if (el.schoolBoard) el.schoolBoard.value = student.school_board || '';
            if (el.collegeName) el.collegeName.value = student.college_name || '';
            updateAgeRequirements();
            updateOccupationFields();
        }

        function validateAndBuildPayload() {
            const fullName = el.fullName?.value.trim() || '';
            const dob = el.dob?.value || '';
            const age = calculateAge(dob);
            const phone = el.phone?.value.trim() || '';
            const guardianName = el.guardianName?.value.trim() || '';
            const guardianPhone = el.guardianPhone?.value.trim() || '';
            const address = el.address?.value.trim() || '';
            const email = el.email?.value.trim() || '';
            const bloodGroup = el.bloodGroup?.value || '';
            const occupation = el.occupationStatus?.value || '';
            const schoolName = el.schoolName?.value.trim() || '';
            const schoolBoard = el.schoolBoard?.value || '';
            const collegeName = el.collegeName?.value.trim() || '';

            if (fullName.length < 2) {
                return { error: 'Full name must be at least 2 characters.' };
            }
            if (age === null) {
                return { error: 'Please enter a valid date of birth.' };
            }
            if (age < 18 && (!guardianName || !guardianPhone)) {
                return { error: 'Parent/guardian name and phone are required for students under 18.' };
            }
            if (age >= 18 && !phone && !guardianPhone) {
                return { error: 'Phone number is required for students 18 and above.' };
            }
            if (address.length < 3) {
                return { error: 'Please enter your residential address.' };
            }
            if (!occupation) {
                return { error: 'Please select a status (School, College, Working, or Other).' };
            }
            if (occupation === 'School' && (!schoolName || !schoolBoard)) {
                return { error: 'Please enter both school name and school board.' };
            }
            if (occupation === 'College' && !collegeName) {
                return { error: 'Please enter your college name.' };
            }

            return {
                error: null,
                payload: {
                    p_full_name: fullName,
                    p_date_of_birth: dob,
                    p_address: address,
                    p_phone: phone || null,
                    p_guardian_name: guardianName || null,
                    p_guardian_phone: guardianPhone || null,
                    p_email: email || null,
                    p_blood_group: bloodGroup || null,
                    p_occupation_status: occupation,
                    p_school_name: occupation === 'School' ? schoolName : null,
                    p_school_board: occupation === 'School' ? schoolBoard : null,
                    p_college_name: occupation === 'College' ? collegeName : null
                }
            };
        }

        return {
            elements: el,
            populate,
            setDobLocked,
            validateAndBuildPayload,
            refreshUi: () => {
                updateAgeRequirements();
                updateOccupationFields();
            }
        };
    }

    return {
        showAlert,
        calculateAge,
        todayLocalIso,
        formatDate,
        formatMonth,
        attachMobileDrawer,
        bindPasswordToggles,
        createStudentFieldsController
    };
})();
