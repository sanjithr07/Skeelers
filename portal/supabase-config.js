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

// Clear deprecated passwordless student portal storage keys if present from older visits
try {
    localStorage.removeItem('skeelers_portal_token_v1');
    sessionStorage.removeItem('skeelers_student_portal_v1');
} catch (_) {
    // Ignore storage restrictions
}

// Shared Supabase Auth + PostgREST client factory so Staff (SAMS_AUTH) and Family (SAMS_FAMILY_AUTH)
// stay completely isolated on the same browser without duplicating token/refresh/RPC logic.
function createSamsAuthClient(storageKey, noticeKey) {
    function readAuth() {
        try {
            const raw = localStorage.getItem(storageKey);
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    function writeAuth(record) {
        try {
            if (!record) {
                localStorage.removeItem(storageKey);
            } else {
                localStorage.setItem(storageKey, JSON.stringify(record));
            }
        } catch (_) {
            // Ignore storage errors in restricted environments
        }
        return record;
    }

    function saveAuth(authData, extras = {}) {
        if (!authData || !authData.access_token) return null;
        const expiresIn = Number(authData.expires_in || 3600);
        const existing = readAuth();
        const stored = {
            access_token: authData.access_token,
            refresh_token: authData.refresh_token || null,
            expires_at_ms: Date.now() + expiresIn * 1000,
            user: authData.user || existing?.user || null,
            recovery_pending: Boolean(extras.recovery_pending)
        };
        return writeAuth(stored);
    }

    function clearAuth() {
        writeAuth(null);
    }

    function extractAuthErrorMessage(data, fallbackMsg) {
        return (data && (data.error_description || data.msg || data.message)) || fallbackMsg;
    }

    function safeRedirectTarget(redirectTo) {
        if (!redirectTo) return '';
        try {
            const parsed = new URL(redirectTo, window.location.origin);
            if (parsed.origin !== window.location.origin) return '';
            return parsed.href;
        } catch (_) {
            return '';
        }
    }

    async function authRequest(path, payload, { method = 'POST', accessToken = null, timeoutMs = 20000 } = {}) {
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

        const res = await window.samsFetchWithTimeout(`${url}/auth/v1/${path}`, {
            method,
            headers,
            body: payload !== undefined ? JSON.stringify(payload) : undefined
        }, timeoutMs);

        const data = await res.json().catch(() => null);
        return { ok: res.ok, status: res.status, data };
    }

    async function signUp(email, password, redirectTo = '', userData = null) {
        const cleanRedirect = safeRedirectTarget(redirectTo);
        const qs = cleanRedirect ? `?redirect_to=${encodeURIComponent(cleanRedirect)}` : '';
        const body = {
            email: String(email || '').trim(),
            password: String(password || '')
        };
        if (userData && typeof userData === 'object') {
            body.data = userData;
        }
        const { ok, status, data } = await authRequest(`signup${qs}`, body);

        if (!ok) {
            const err = new Error(extractAuthErrorMessage(data, 'Could not create your account. Please try again.'));
            err.status = status;
            err.code = data && (data.error_code || data.code);
            throw err;
        }

        if (data && data.access_token) {
            const session = saveAuth(data);
            return {
                hasSession: true,
                confirmationSent: false,
                accountExistsHint: false,
                session,
                user: session.user
            };
        }

        // Supabase returns user with empty identities array when email is already confirmed (anti-enumeration)
        const identities = Array.isArray(data?.identities) ? data.identities : null;
        const accountExistsHint = Boolean(identities && identities.length === 0);

        return {
            hasSession: false,
            confirmationSent: !accountExistsHint,
            accountExistsHint,
            session: null,
            user: data || null
        };
    }

    async function signInWithPassword(email, password) {
        const { ok, status, data } = await authRequest('token?grant_type=password', {
            email: String(email || '').trim(),
            password: String(password || '')
        });

        if (!ok) {
            const err = new Error(extractAuthErrorMessage(data, 'Invalid email or password.'));
            err.status = status;
            err.code = data && (data.error_code || data.code);
            throw err;
        }

        return saveAuth(data);
    }

    async function resendSignupConfirmation(email, redirectTo = '') {
        const cleanRedirect = safeRedirectTarget(redirectTo);
        const qs = cleanRedirect ? `?redirect_to=${encodeURIComponent(cleanRedirect)}` : '';
        const body = {
            type: 'signup',
            email: String(email || '').trim()
        };
        if (cleanRedirect) body.redirect_to = cleanRedirect;

        const { ok, status, data } = await authRequest(`resend${qs}`, body);
        if (!ok) {
            const err = new Error(extractAuthErrorMessage(data, 'Could not resend verification email.'));
            err.status = status;
            err.code = data && (data.error_code || data.code);
            throw err;
        }
        return true;
    }

    async function resetPasswordForEmail(email, redirectTo = '') {
        const cleanRedirect = safeRedirectTarget(redirectTo);
        const qs = cleanRedirect ? `?redirect_to=${encodeURIComponent(cleanRedirect)}` : '';
        const { ok, status, data } = await authRequest(`recover${qs}`, {
            email: String(email || '').trim()
        });
        if (!ok) {
            const err = new Error(extractAuthErrorMessage(data, 'Could not send password reset email.'));
            err.status = status;
            err.code = data && (data.error_code || data.code);
            throw err;
        }
        return true;
    }

    async function refreshSession() {
        const current = readAuth();
        if (!current?.refresh_token) {
            clearAuth();
            return null;
        }
        const { ok, data } = await authRequest('token?grant_type=refresh_token', {
            refresh_token: current.refresh_token
        }, { timeoutMs: 15000 });

        if (!ok) {
            clearAuth();
            return null;
        }
        return saveAuth(data, { recovery_pending: Boolean(current.recovery_pending) });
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
        const user = await res.json();
        const current = readAuth();
        if (current) {
            current.user = user;
            writeAuth(current);
        }
        return user;
    }

    async function updatePassword(newPassword) {
        const token = await getValidAccessToken();
        if (!token) {
            throw new Error('Your password reset link has expired. Please request a new reset email.');
        }

        const { ok, status, data } = await authRequest('user', {
            password: String(newPassword || '')
        }, { method: 'PUT', accessToken: token });

        if (!ok) {
            const err = new Error(extractAuthErrorMessage(data, 'Could not update password.'));
            err.status = status;
            err.code = data && (data.error_code || data.code);
            throw err;
        }

        const current = readAuth();
        if (current) {
            current.user = data || current.user;
            current.recovery_pending = false;
            writeAuth(current);
        }
        return data;
    }

    async function signOut() {
        const current = readAuth();
        clearAuth();
        if (!current?.access_token) return;
        const { url, publishableKey } = window.SAMS_CONFIG || {};
        try {
            await fetch(`${url}/auth/v1/logout?scope=local`, {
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

    function consumeCallbackFromUrl() {
        const rawHash = window.location.hash ? window.location.hash.slice(1) : '';
        const hashParams = new URLSearchParams(rawHash);
        const searchParams = new URLSearchParams(window.location.search || '');

        const accessToken = hashParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token');
        const expiresIn = hashParams.get('expires_in');
        const type = (hashParams.get('type') || '').toLowerCase();
        const errDesc = hashParams.get('error_description') || searchParams.get('error_description')
            || hashParams.get('error') || searchParams.get('error');
        const errCode = hashParams.get('error_code') || searchParams.get('error_code') || '';

        const hasToken = Boolean(accessToken && accessToken.length > 20);
        const hasError = Boolean(errDesc || errCode);

        if (!hasToken && !hasError) {
            return { handled: false };
        }

        // Immediately strip sensitive auth tokens or error params from the URL bar/history
        try {
            const cleanUrl = new URL(window.location.href);
            if (hasToken || hashParams.has('error') || hashParams.has('error_description') || hashParams.has('error_code')) {
                cleanUrl.hash = '';
            }
            ['error', 'error_code', 'error_description'].forEach(k => cleanUrl.searchParams.delete(k));
            window.history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
        } catch (_) {
            // Ignore history restrictions
        }

        if (hasError) {
            return {
                handled: true,
                type,
                isRecovery: type === 'recovery',
                error: errDesc || 'Authentication link is invalid or has expired.',
                errorCode: errCode
            };
        }

        const session = saveAuth({
            access_token: accessToken,
            refresh_token: refreshToken || null,
            expires_in: Number(expiresIn || 3600)
        }, {
            recovery_pending: type === 'recovery'
        });

        return {
            handled: true,
            type,
            isRecovery: type === 'recovery',
            session,
            error: null,
            errorCode: ''
        };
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
        return Boolean(current?.access_token);
    }

    function getStoredUserEmail() {
        const current = readAuth();
        return current?.user?.email || '';
    }

    function isRecoveryPending() {
        const current = readAuth();
        return Boolean(current?.recovery_pending);
    }

    function clearRecoveryPending() {
        const current = readAuth();
        if (!current) return;
        current.recovery_pending = false;
        writeAuth(current);
    }

    function setPendingNotice(message, type = 'success') {
        if (!noticeKey || !message) return;
        try {
            sessionStorage.setItem(noticeKey, JSON.stringify({ message, type }));
        } catch (_) {
            // Ignore
        }
    }

    function consumePendingNotice() {
        if (!noticeKey) return null;
        try {
            const raw = sessionStorage.getItem(noticeKey);
            if (!raw) return null;
            sessionStorage.removeItem(noticeKey);
            return JSON.parse(raw);
        } catch (_) {
            return null;
        }
    }

    return {
        hasStoredSession,
        getStoredUserEmail,
        isRecoveryPending,
        clearRecoveryPending,
        setPendingNotice,
        consumePendingNotice,
        signUp,
        signInWithPassword,
        resendSignupConfirmation,
        resetPasswordForEmail,
        updatePassword,
        consumeCallbackFromUrl,
        getCurrentUser,
        getValidAccessToken,
        signOut,
        clearAuth,
        rest,
        rpc
    };
}

window.SAMS_AUTH = createSamsAuthClient('skeelers_staff_auth_v1');
window.SAMS_FAMILY_AUTH = createSamsAuthClient('skeelers_family_auth_v1', 'skeelers_family_notice_v1');
