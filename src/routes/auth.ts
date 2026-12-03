import { Hono } from 'hono';
import { AppVariables, AuthUser, Env, UserRole } from '../types';
import { generateId, hashPassword, signJwt, verifyPassword } from '../lib/crypto';
import { getPermissionsForRole, requireAuth } from '../lib/rbac';
import { writeAuditLog } from '../lib/audit';

const auth = new Hono<{ Bindings: Env; Variables: AppVariables }>();

auth.post('/register', async (c) => {
  const body = await c.req
    .json<{ email?: string; password?: string; name?: string }>()
    .catch(() => ({}) as { email?: string; password?: string; name?: string });
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';
  const name = (body.name || '').trim();

  if (!email || !email.includes('@')) {
    return c.json({ error: 'Valid email is required' }, 400);
  }
  if (password.length < 8) {
    return c.json({ error: 'Password must be at least 8 characters' }, 400);
  }
  if (!name) {
    return c.json({ error: 'Full name is required' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (existing) {
    return c.json({ error: 'An account with this email already exists' }, 409);
  }

  // First registered user becomes admin; subsequent users default to member
  const countRow = await c.env.DB.prepare('SELECT COUNT(*) as cnt FROM users').first<{ cnt: number }>();
  const role: UserRole = (countRow?.cnt ?? 0) === 0 ? 'admin' : 'member';

  const userId = generateId();
  const profileId = generateId();
  const { hash, salt } = await hashPassword(password);

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO users (id, email, password_hash, salt, name, role, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`
    ).bind(userId, email, hash, salt, name, role),
    c.env.DB.prepare(
      `INSERT INTO profiles (id, user_id, full_name, email)
       VALUES (?, ?, ?, ?)`
    ).bind(profileId, userId, name, email),
  ]);

  const user: AuthUser = { id: userId, email, name, role, is_active: 1 };
  const token = await signJwt(user, c.env.JWT_SECRET);
  await writeAuditLog(c.env, userId, 'user.register', 'user', userId, { role });

  return c.json(
    {
      token,
      user: { ...user, permissions: getPermissionsForRole(role) },
    },
    201
  );
});

auth.post('/login', async (c) => {
  const body = await c.req
    .json<{ email?: string; password?: string }>()
    .catch(() => ({}) as { email?: string; password?: string });
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';

  if (!email || !password) {
    return c.json({ error: 'Email and password are required' }, 400);
  }

  const row = await c.env.DB.prepare(
    'SELECT id, email, password_hash, salt, name, role, is_active FROM users WHERE email = ?'
  )
    .bind(email)
    .first<AuthUser & { password_hash: string; salt: string }>();

  if (!row || !(await verifyPassword(password, row.password_hash, row.salt))) {
    return c.json({ error: 'Invalid email or password' }, 401);
  }

  if (row.is_active !== 1) {
    return c.json({ error: 'Account is disabled. Contact an administrator.' }, 403);
  }

  const user: AuthUser = {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    is_active: row.is_active,
  };

  const token = await signJwt(user, c.env.JWT_SECRET);
  await writeAuditLog(c.env, user.id, 'user.login', 'user', user.id);

  return c.json({
    token,
    user: { ...user, permissions: getPermissionsForRole(user.role) },
  });
});

auth.get('/me', requireAuth, async (c) => {
  const user = c.get('user');
  return c.json({
    user: {
      ...user,
      permissions: getPermissionsForRole(user.role),
    },
  });
});

export default auth;
