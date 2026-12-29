// Client-safe Supabase configuration (publishable key only — never put secret/service_role keys here)
window.SAMS_CONFIG = {
    url: 'https://dqrdrpibwghatgxpawmc.supabase.co',
    publishableKey: 'sb_publishable_kGnWfwMIsV0Svl8Ck9Kb7Q_Z5Lf0r5w'
};

window.samsRpc = async function samsRpc(functionName, payload) {
    const { url, publishableKey } = window.SAMS_CONFIG || {};
    if (!url || !publishableKey) {
        throw new Error('Supabase configuration is missing.');
    }

    const res = await fetch(`${url}/rest/v1/rpc/${encodeURIComponent(functionName)}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'apikey': publishableKey
        },
        body: JSON.stringify(payload || {})
    });

    let data = null;
    try {
        data = await res.json();
    } catch (_) {
        data = null;
    }

    if (!res.ok) {
        const msg = (data && (data.message || data.error_description || data.hint)) || `Request failed (${res.status})`;
        const err = new Error(msg);
        err.code = data && data.code;
        err.status = res.status;
        throw err;
    }

    return data;
};

// Security-backed session manager: stores ONLY an opaque random token + expiry
// (zero student PII is stored in browser storage; profile & stats always come from Supabase).
window.SAMS_SESSION = (() => {
    const TOKEN_KEY = 'skeelers_portal_token_v1';

    function readRecord() {
        try {
            const raw = localStorage.getItem(TOKEN_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed.token !== 'string' || parsed.token.length < 32) {
                clear();
                return null;
            }
            if (parsed.expiresAt && Date.parse(parsed.expiresAt) <= Date.now()) {
                clear();
                return null;
            }
            return parsed;
        } catch (_) {
            clear();
            return null;
        }
    }

    function getToken() {
        const rec = readRecord();
        return rec ? rec.token : null;
    }

    function setSession(token, expiresAt, welcomeMessage = '') {
        if (!token) return;
        try {
            const rec = { token, expiresAt };
            if (welcomeMessage) rec.welcomeMessage = welcomeMessage;
            localStorage.setItem(TOKEN_KEY, JSON.stringify(rec));
        } catch (_) {
            // Ignore storage errors in restricted environments
        }
    }

    function consumeWelcomeMessage() {
        const rec = readRecord();
        if (!rec || !rec.welcomeMessage) return '';
        const msg = rec.welcomeMessage;
        delete rec.welcomeMessage;
        try {
            localStorage.setItem(TOKEN_KEY, JSON.stringify(rec));
        } catch (_) {
            // Ignore
        }
        return msg;
    }

    function clear() {
        try {
            localStorage.removeItem(TOKEN_KEY);
            sessionStorage.removeItem('skeelers_student_portal_v1');
        } catch (_) {
            // Ignore
        }
    }

    async function fetchMe() {
        const token = getToken();
        if (!token) return null;

        const res = await window.samsRpc('student_portal_me', {
            p_session_token: token
        });

        if (res && res.status === 'found' && res.student) {
            return res;
        }

        clear();
        return null;
    }

    async function logout() {
        const token = getToken();
        clear();
        if (!token) return;
        try {
            await window.samsRpc('student_portal_logout', {
                p_session_token: token
            });
        } catch (_) {
            // Client state is already cleared even if network is unavailable
        }
    }

    return {
        getToken,
        setSession,
        consumeWelcomeMessage,
        clear,
        fetchMe,
        logout
    };
})();
