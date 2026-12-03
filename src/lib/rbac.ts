import { Context, Next } from 'hono';
import { AppVariables, AuthUser, Env, UserRole } from '../types';
import { verifyJwt } from './crypto';

export type Permission =
  | 'profile:read'
  | 'profile:write'
  | 'cv:upload'
  | 'resume:read'
  | 'resume:write'
  | 'resume:delete'
  | 'resume:export'
  | 'admin:users'
  | 'admin:audit';

const ROLE_PERMISSIONS: Record<UserRole, Set<Permission>> = {
  admin: new Set([
    'profile:read',
    'profile:write',
    'cv:upload',
    'resume:read',
    'resume:write',
    'resume:delete',
    'resume:export',
    'admin:users',
    'admin:audit',
  ]),
  member: new Set([
    'profile:read',
    'profile:write',
    'cv:upload',
    'resume:read',
    'resume:write',
    'resume:delete',
    'resume:export',
  ]),
  viewer: new Set(['profile:read', 'resume:read', 'resume:export']),
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function getPermissionsForRole(role: UserRole): Permission[] {
  return Array.from(ROLE_PERMISSIONS[role] ?? []);
}

export async function requireAuth(c: Context<{ Bindings: Env; Variables: AppVariables }>, next: Next) {
  const authHeader = c.req.header('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token) {
    return c.json({ error: 'Authentication required' }, 401);
  }

  const payload = await verifyJwt(token, c.env.JWT_SECRET);
  if (!payload) {
    return c.json({ error: 'Invalid or expired token' }, 401);
  }

  const dbUser = await c.env.DB.prepare(
    'SELECT id, email, name, role, is_active FROM users WHERE id = ?'
  )
    .bind(payload.sub)
    .first<AuthUser>();

  if (!dbUser || dbUser.is_active !== 1) {
    return c.json({ error: 'Account is disabled or no longer exists' }, 401);
  }

  c.set('user', dbUser);
  await next();
}

export function requirePermission(permission: Permission) {
  return async (c: Context<{ Bindings: Env; Variables: AppVariables }>, next: Next) => {
    const user = c.get('user');
    if (!user) {
      return c.json({ error: 'Authentication required' }, 401);
    }
    if (!hasPermission(user.role, permission)) {
      return c.json(
        {
          error: `Forbidden: role '${user.role}' lacks permission '${permission}'`,
        },
        403
      );
    }
    await next();
  };
}
