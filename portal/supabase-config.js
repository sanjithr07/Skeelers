// Client-safe Supabase configuration (publishable key only — never put secret/service_role keys here)
window.SAMS_CONFIG = {
    url: 'https://dqrdrpibwghatgxpawmc.supabase.co',
    publishableKey: 'sb_publishable_kGnWfwMIsV0Svl8Ck9Kb7Q_Z5Lf0r5w'
};

window.samsFetchWithTimeout = async function samsFetchWithTimeout(resource, options = {}, timeoutMs = 15000) {
    if (typeof AbortController === 'undefined' || !timeoutMs) {
        return fetch(resource, options);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        return await fetch(resource, { ...options, signal: ctrl.signal });
    } catch (err) {
        if (err && err.name === 'AbortError') {
            const timeoutErr = new Error('Request timed out on slow connection. Please try again.');
            timeoutErr.name = 'AbortError';
            throw timeoutErr;
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
};

window.samsRpc = async function samsRpc(functionName, payload, accessToken = null) {
    const { url, publishableKey } = window.SAMS_CONFIG || {};
    if (!url || !publishableKey) {
        throw new Error('Supabase configuration is missing.');
    }

    const headers = {
        'Content-Type': 'application/json',
        'apikey': publishableKey
    };
    if (accessToken) {
        headers['Authorization'] = `Bearer ${accessToken}`;
    }

    const res = await window.samsFetchWithTimeout(`${url}/rest/v1/rpc/${encodeURIComponent(functionName)}`, {
        method: 'POST',
        headers,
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

// Security-backed student portal session manager: stores ONLY an opaque random token + expiry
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

// Staff Auth + PostgREST client for Admin & Coach web consoles
window.SAMS_AUTH = (() => {
    const AUTH_KEY = 'skeelers_staff_auth_v1';

    function readAuth() {
        try {
            const raw = localStorage.getItem(AUTH_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    function saveAuth(authData) {
        if (!authData || !authData.access_token) return null;
        const expiresIn = Number(authData.expires_in || 3600);
        const stored = {
            access_token: authData.access_token,
            refresh_token: authData.refresh_token,
            expires_at_ms: Date.now() + expiresIn * 1000,
            user: authData.user || null
        };
        try {
            localStorage.setItem(AUTH_KEY, JSON.stringify(stored));
        } catch (_) {
            // Ignore storage errors
        }
        return stored;
    }

    function clearAuth() {
        try {
            localStorage.removeItem(AUTH_KEY);
        } catch (_) {
            // Ignore
        }
    }

    async function signInWithPassword(email, password) {
        const { url, publishableKey } = window.SAMS_CONFIG || {};
        const res = await window.samsFetchWithTimeout(`${url}/auth/v1/token?grant_type=password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': publishableKey
            },
            body: JSON.stringify({ email, password })
        }, 20000);
        const data = await res.json().catch(() => null);
        if (!res.ok) {
            throw new Error((data && (data.error_description || data.msg || data.message)) || 'Invalid email or password.');
        }
        return saveAuth(data);
    }

    async function refreshSession() {
        const current = readAuth();
        if (!current?.refresh_token) {
            clearAuth();
            return null;
        }
        const { url, publishableKey } = window.SAMS_CONFIG || {};
        const res = await window.samsFetchWithTimeout(`${url}/auth/v1/token?grant_type=refresh_token`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': publishableKey
            },
            body: JSON.stringify({ refresh_token: current.refresh_token })
        });
        if (!res.ok) {
            clearAuth();
            return null;
        }
        const data = await res.json().catch(() => null);
        return saveAuth(data);
    }

    async function getValidAccessToken() {
        const current = readAuth();
        if (!current?.access_token) return null;
        if (!current.expires_at_ms || current.expires_at_ms <= Date.now() + 60000) {
            const refreshed = await refreshSession();
            return refreshed ? refreshed.access_token : null;
        }
        return current.access_token;
    }

    async function getCurrentUser() {
        const token = await getValidAccessToken();
        if (!token) return null;
        const { url, publishableKey } = window.SAMS_CONFIG || {};
        const res = await window.samsFetchWithTimeout(`${url}/auth/v1/user`, {
            headers: {
                'apikey': publishableKey,
                'Authorization': `Bearer ${token}`
            }
        });
        if (!res.ok) {
            if (res.status === 401) clearAuth();
            return null;
        }
        return res.json();
    }

    async function signOut() {
        const current = readAuth();
        clearAuth();
        if (!current?.access_token) return;
        const { url, publishableKey } = window.SAMS_CONFIG || {};
        try {
            await fetch(`${url}/auth/v1/logout`, {
                method: 'POST',
                headers: {
                    'apikey': publishableKey,
                    'Authorization': `Bearer ${current.access_token}`
                }
            });
        } catch (_) {
            // Local session is already cleared
        }
    }

    async function rest(pathWithQuery, options = {}) {
        const token = await getValidAccessToken();
        if (!token) {
            throw new Error('Your session expired. Please sign in again.');
        }
        const { url, publishableKey } = window.SAMS_CONFIG || {};
        const method = options.method || 'GET';
        const headers = {
            'apikey': publishableKey,
            'Authorization': `Bearer ${token}`
        };
        if (options.body !== undefined) {
            headers['Content-Type'] = 'application/json';
        }
        if (options.prefer) {
            headers['Prefer'] = options.prefer;
        } else if (method === 'POST' || method === 'PATCH') {
            headers['Prefer'] = 'return=representation';
        }

        const res = await window.samsFetchWithTimeout(`${url}/rest/v1/${pathWithQuery}`, {
            method,
            headers,
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined
        });

        let data = null;
        const text = await res.text();
        if (text) {
            try {
                data = JSON.parse(text);
            } catch (_) {
                data = text;
            }
        }

        if (!res.ok) {
            const msg = (data && typeof data === 'object' && (data.message || data.details || data.hint))
                || `Request failed (${res.status})`;
            const err = new Error(msg);
            err.status = res.status;
            err.code = data && data.code;
            throw err;
        }

        return data;
    }

    async function rpc(functionName, payload = {}) {
        const token = await getValidAccessToken();
        if (!token) {
            throw new Error('Your session expired. Please sign in again.');
        }
        return window.samsRpc(functionName, payload, token);
    }

    function hasStoredSession() {
        const current = readAuth();
        return Boolean(current?.access_token && current?.refresh_token);
    }

    return {
        hasStoredSession,
        signInWithPassword,
        getCurrentUser,
        getValidAccessToken,
        signOut,
        rest,
        rpc
    };
})();
