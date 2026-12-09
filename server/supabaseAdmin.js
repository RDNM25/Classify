const getBase = () => (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const getSecret = () => process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const defaultUserPassword = process.env.SUPABASE_DEFAULT_PASSWORD || '12345678';

function requireConfig() {
  if (!getBase() || !getSecret()) throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY before using the Supabase API.');
  return { base: getBase(), key: getSecret() };
}

async function request(path, { method = 'GET', body, token, allowNotFound = false } = {}) {
  const { base, key } = requireConfig();
  const response = await fetch(base + path, {
    method,
    headers: {
      apikey: key,
      Authorization: 'Bearer ' + (token || key),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok && !(allowNotFound && response.status === 404)) {
    const error = new Error(payload.msg || payload.message || payload.error_description || payload.error || 'Permintaan Supabase gagal.');
    error.status = response.status;
    error.code = payload.code || payload.error || '';
    throw error;
  }
  return allowNotFound && response.status === 404 ? null : payload;
}

export const supabaseAuth = {
  async getUser(token) {
    const user = await request('/auth/v1/user', { token });
    return {
      uid: user.id,
      email: user.email || '',
      displayName: user.user_metadata?.full_name || user.user_metadata?.display_name || '',
      role: user.app_metadata?.role || '',
      schoolId: user.app_metadata?.schoolId || '',
      appMetadata: user.app_metadata || {},
      userMetadata: user.user_metadata || {},
    };
  },
  async createUser({ email, displayName, role, schoolId }) {
    try {
      const user = await request('/auth/v1/admin/users', {
        method: 'POST',
        body: {
          email,
          password: defaultUserPassword,
          email_confirm: true,
          user_metadata: { full_name: displayName },
          app_metadata: { provider: 'email', providers: ['email'], role, schoolId },
        },
      });
      try {
        const link = await request('/auth/v1/admin/generate_link', {
          method: 'POST',
          body: {
            type: 'recovery',
            email,
            options: { redirectTo: process.env.SUPABASE_AUTH_REDIRECT_URL || 'https://classify.rdnm.my.id/' },
          },
        });
        const setupLink = link.action_link || link.properties?.action_link || '';
        if (!setupLink) throw new Error('Supabase tidak menghasilkan tautan pengaturan kata sandi.');
        return { uid: user.id, setupLink };
      } catch (error) {
        await request('/auth/v1/admin/users/' + encodeURIComponent(user.id), { method: 'DELETE' }).catch(() => {});
        throw error;
      }
    } catch (error) {
      if (error.status === 422 && /already|registered/i.test(error.message)) error.code = 'auth/email-already-exists';
      throw error;
    }
  },
  async updateUser(uid, patch) {
    const body = {};
    if (patch.email) { body.email = patch.email; body.email_confirm = true; }
    if (patch.displayName) body.user_metadata = { full_name: patch.displayName };
    if (Object.hasOwn(patch, 'disabled')) body.ban_duration = patch.disabled ? '876000h' : 'none';
    if (patch.role || patch.schoolId) body.app_metadata = { role: patch.role, schoolId: patch.schoolId, provider: 'email', providers: ['email'] };
    try { return await request('/auth/v1/admin/users/' + encodeURIComponent(uid), { method: 'PUT', body }); }
    catch (error) {
      if (error.status === 422 && /already/i.test(error.message)) error.code = 'auth/email-already-exists';
      if (error.status === 422 && /email/i.test(error.message)) error.code = 'auth/invalid-email';
      throw error;
    }
  },
  async deleteUser(uid) { return request('/auth/v1/admin/users/' + encodeURIComponent(uid), { method: 'DELETE' }); },
  async setAppMetadata(uid, metadata) {
    const user = await request('/auth/v1/admin/users/' + encodeURIComponent(uid));
    return request('/auth/v1/admin/users/' + encodeURIComponent(uid), {
      method: 'PUT',
      body: { app_metadata: { ...user.app_metadata, ...metadata } },
    });
  },
};
