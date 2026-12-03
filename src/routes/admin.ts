import { Hono } from 'hono';
import { AppVariables, Env, UserRole } from '../types';
import { requireAuth, requirePermission } from '../lib/rbac';
import { writeAuditLog } from '../lib/audit';

const adminRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

adminRoutes.use('*', requireAuth);

adminRoutes.get('/users', requirePermission('admin:users'), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.is_active, u.created_at,
            (SELECT COUNT(*) FROM resumes r WHERE r.user_id = u.id) as resume_count
     FROM users u
     ORDER BY u.created_at DESC`
  ).all();
  return c.json({ users: results || [] });
});

adminRoutes.patch('/users/:id', requirePermission('admin:users'), async (c) => {
  const currentUser = c.get('user');
  const targetId = c.req.param('id');
  const body = await c.req.json<{ role?: UserRole; is_active?: boolean }>().catch(
    () => ({}) as { role?: UserRole; is_active?: boolean }
  );

  if (targetId === currentUser.id && (body.role && body.role !== 'admin' || body.is_active === false)) {
    return c.json({ error: 'Administrators cannot demote or disable their own account.' }, 400);
  }

  const validRoles: UserRole[] = ['admin', 'member', 'viewer'];
  if (body.role && !validRoles.includes(body.role)) {
    return c.json({ error: 'Invalid role' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT id, role, is_active FROM users WHERE id = ?')
    .bind(targetId)
    .first<{ id: string; role: UserRole; is_active: number }>();

  if (!existing) {
    return c.json({ error: 'User not found' }, 404);
  }

  const nextRole = body.role ?? existing.role;
  const nextActive = typeof body.is_active === 'boolean' ? (body.is_active ? 1 : 0) : existing.is_active;

  await c.env.DB.prepare(
    `UPDATE users SET role = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?`
  )
    .bind(nextRole, nextActive, targetId)
    .run();

  await writeAuditLog(c.env, currentUser.id, 'admin.user_update', 'user', targetId, {
    role: nextRole,
    is_active: nextActive,
  });

  return c.json({ id: targetId, role: nextRole, is_active: nextActive });
});

adminRoutes.get('/audit-logs', requirePermission('admin:audit'), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT a.*, u.email as user_email
     FROM audit_logs a
     LEFT JOIN users u ON a.user_id = u.id
     ORDER BY a.created_at DESC
     LIMIT 100`
  ).all();
  return c.json({ logs: results || [] });
});

export default adminRoutes;
