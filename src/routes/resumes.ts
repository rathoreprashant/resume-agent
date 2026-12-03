import { Hono } from 'hono';
import {
  AppVariables,
  Env,
  ResumeAnalysis,
  ResumeRecord,
  TailoredResumeContent,
  TemplateDensity,
  TemplateId,
  TemplateLayout,
  TemplateMetadata,
} from '../types';
import { requireAuth, requirePermission } from '../lib/rbac';
import { getOrCreateProfile } from './profile';
import { fetchJobDescriptionFromUrl } from '../lib/jd-fetcher';
import { computeMatchAnalysisFromContent, tailorResumeWithAI } from '../lib/ai';
import { chatEditResumeWithAI, ChatMessage, optimizeResumeWithAI } from '../lib/ai_optimize';
import { generateId, verifyJwt } from '../lib/crypto';
import {
  getTemplateMeta,
  isValidTemplateId,
  renderResumeHtml,
  RESUME_TEMPLATES,
} from '../lib/templates';
import { exportResumeToDocx, exportResumeToPdf } from '../lib/exporters';
import { writeAuditLog } from '../lib/audit';

const resumeRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

interface ResumeRow {
  id: string;
  user_id: string;
  profile_id: string;
  title: string;
  target_role: string;
  target_company: string;
  job_url: string;
  jd_text: string;
  template_id: TemplateId;
  content_json: string;
  analysis_json: string;
  status: 'draft' | 'final';
  version: number;
  parent_resume_id: string | null;
  created_at: string;
  updated_at: string;
}

interface CustomTemplateRow {
  id: string;
  user_id: string;
  name: string;
  category: string;
  description: string;
  accent_color: string;
  font_family: string;
  layout: TemplateLayout;
  density: TemplateDensity;
  best_for: string;
}

async function getUserCustomTemplates(env: Env, userId: string): Promise<TemplateMetadata[]> {
  try {
    const { results } = await env.DB.prepare(
      'SELECT * FROM custom_templates WHERE user_id = ? ORDER BY created_at DESC'
    )
      .bind(userId)
      .all<CustomTemplateRow>();

    return (results || []).map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category || 'Custom',
      description: row.description || 'User-created custom resume template',
      accentColor: row.accent_color || '#2563eb',
      fontFamily: row.font_family || 'Inter, system-ui, sans-serif',
      atsScore: row.layout === 'sidebar' ? '94%' : '98%',
      bestFor: row.best_for || 'Custom Tailored Layout',
      layout: row.layout || 'single',
      density: row.density || 'balanced',
      isCustom: true,
    }));
  } catch {
    return [];
  }
}

function serializeResumeRow(
  row: ResumeRow,
  customTemplates: TemplateMetadata[] = []
): ResumeRecord & { preview_html: string } {
  const content = JSON.parse(row.content_json) as TailoredResumeContent;
  const analysis = JSON.parse(row.analysis_json) as ResumeAnalysis;
  const meta = getTemplateMeta(row.template_id, customTemplates);
  return {
    id: row.id,
    user_id: row.user_id,
    profile_id: row.profile_id,
    title: row.title,
    target_role: row.target_role,
    target_company: row.target_company,
    job_url: row.job_url,
    jd_text: row.jd_text,
    template_id: row.template_id,
    content,
    analysis,
    status: row.status,
    version: row.version,
    parent_resume_id: row.parent_resume_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    preview_html: renderResumeHtml(content, row.template_id, meta),
  };
}

// Template gallery metadata (returns built-in + authenticated user's custom templates)
resumeRoutes.get('/templates/gallery', async (c) => {
  const authHeader = c.req.header('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  let customTemplates: TemplateMetadata[] = [];
  if (token) {
    const payload = await verifyJwt(token, c.env.JWT_SECRET);
    if (payload?.sub) {
      customTemplates = await getUserCustomTemplates(c.env, payload.sub);
    }
  }
  return c.json({ templates: [...RESUME_TEMPLATES, ...customTemplates] });
});

resumeRoutes.use('*', requireAuth);

// Create a custom resume template
resumeRoutes.post('/templates/custom', requirePermission('resume:write'), async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{
      name?: string;
      description?: string;
      accentColor?: string;
      fontFamily?: string;
      layout?: TemplateLayout;
      density?: TemplateDensity;
      bestFor?: string;
    }>()
    .catch(() => ({} as {
      name?: string;
      description?: string;
      accentColor?: string;
      fontFamily?: string;
      layout?: TemplateLayout;
      density?: TemplateDensity;
      bestFor?: string;
    }));

  const name = (body.name || '').trim();
  if (!name) {
    return c.json({ error: 'Template name is required' }, 400);
  }

  const validLayouts: TemplateLayout[] = ['single', 'sidebar', 'centered', 'banner'];
  const validDensities: TemplateDensity[] = ['compact', 'balanced', 'spacious'];
  const layout: TemplateLayout = validLayouts.includes(body.layout as TemplateLayout)
    ? (body.layout as TemplateLayout)
    : 'single';
  const density: TemplateDensity = validDensities.includes(body.density as TemplateDensity)
    ? (body.density as TemplateDensity)
    : 'balanced';
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(body.accentColor || '')
    ? body.accentColor!
    : '#2563eb';
  const fontFamily = (body.fontFamily || 'Inter, system-ui, sans-serif').slice(0, 120);
  const description = (body.description || 'Custom styled ATS-ready resume template').trim();
  const bestFor = (body.bestFor || 'Custom Career Profile').trim();

  const id = `tpl_${generateId().slice(0, 12)}`;
  await c.env.DB.prepare(
    `INSERT INTO custom_templates (
      id, user_id, name, category, description, accent_color, font_family, layout, density, best_for
    ) VALUES (?, ?, ?, 'Custom', ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, user.id, name, description, accentColor, fontFamily, layout, density, bestFor)
    .run();

  await writeAuditLog(c.env, user.id, 'template.create', 'custom_template', id, { name, layout });

  const customTemplates = await getUserCustomTemplates(c.env, user.id);
  const created = customTemplates.find((t) => t.id === id);
  return c.json({ template: created, templates: [...RESUME_TEMPLATES, ...customTemplates] }, 201);
});

resumeRoutes.delete('/templates/custom/:tplId', requirePermission('resume:write'), async (c) => {
  const user = c.get('user');
  const tplId = c.req.param('tplId');
  const res = await c.env.DB.prepare('DELETE FROM custom_templates WHERE id = ? AND user_id = ?')
    .bind(tplId, user.id)
    .run();

  if (!res.meta.changes) {
    return c.json({ error: 'Custom template not found' }, 404);
  }

  const customTemplates = await getUserCustomTemplates(c.env, user.id);
  return c.json({ deleted: true, templates: [...RESUME_TEMPLATES, ...customTemplates] });
});

resumeRoutes.get('/', requirePermission('resume:read'), async (c) => {
  const user = c.get('user');
  const { results } = await c.env.DB.prepare(
    `SELECT id, user_id, profile_id, title, target_role, target_company, job_url,
            template_id, analysis_json, status, version, parent_resume_id, created_at, updated_at
     FROM resumes
     WHERE user_id = ?
     ORDER BY updated_at DESC`
  )
    .bind(user.id)
    .all<Omit<ResumeRow, 'content_json' | 'jd_text'>>();

  const resumes = (results || []).map((r) => ({
    ...r,
    analysis: JSON.parse(r.analysis_json || '{}') as ResumeAnalysis,
  }));

  return c.json({ resumes });
});

resumeRoutes.get('/:id', requirePermission('resume:read'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();

  if (!row) {
    return c.json({ error: 'Resume not found' }, 404);
  }
  const customTemplates = await getUserCustomTemplates(c.env, user.id);
  return c.json({ resume: serializeResumeRow(row, customTemplates) });
});

resumeRoutes.post('/generate', requirePermission('resume:write'), async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{
      job_url?: string;
      jd_text?: string;
      target_role?: string;
      template_id?: string;
      title?: string;
    }>()
    .catch(() => ({} as {
      job_url?: string;
      jd_text?: string;
      target_role?: string;
      template_id?: string;
      title?: string;
    }));

  const jobUrl = (body.job_url || '').trim();
  let jdText = (body.jd_text || '').trim();
  const customTemplates = await getUserCustomTemplates(c.env, user.id);
  const templateId: TemplateId =
    body.template_id && isValidTemplateId(body.template_id, customTemplates)
      ? body.template_id
      : 'modern';

  if (!jobUrl && !jdText) {
    return c.json({ error: 'Please provide a Job URL or paste a Job Description.' }, 400);
  }

  if (jobUrl && !jdText) {
    try {
      jdText = await fetchJobDescriptionFromUrl(jobUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch job link';
      if (msg.startsWith('BLOCKED_URL:')) {
        return c.json({ error: msg.replace('BLOCKED_URL:', '').trim(), code: 'BLOCKED_URL' }, 422);
      }
      return c.json({ error: msg }, 400);
    }
  }

  const profile = await getOrCreateProfile(c.env, user.id, user.name, user.email);
  if (!profile.full_name && !profile.summary && profile.experience.length === 0) {
    return c.json(
      { error: 'Your profile is empty. Please complete your profile or upload your CV first.' },
      400
    );
  }

  const tailored = await tailorResumeWithAI(c.env, profile, jdText, body.target_role?.trim());
  const resumeId = generateId();
  const title =
    body.title?.trim() ||
    `${tailored.target_role}${tailored.target_company && tailored.target_company !== 'Target Company' ? ` — ${tailored.target_company}` : ''}`;

  await c.env.DB.prepare(
    `INSERT INTO resumes (
      id, user_id, profile_id, title, target_role, target_company,
      job_url, jd_text, template_id, content_json, analysis_json, status, version
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 1)`
  )
    .bind(
      resumeId,
      user.id,
      profile.id,
      title,
      tailored.target_role,
      tailored.target_company,
      jobUrl,
      jdText,
      templateId,
      JSON.stringify(tailored.content),
      JSON.stringify(tailored.analysis)
    )
    .run();

  await writeAuditLog(c.env, user.id, 'resume.generate', 'resume', resumeId, {
    templateId,
    targetRole: tailored.target_role,
    matchScore: tailored.analysis.overall_match_score,
  });

  const created = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(resumeId, user.id)
    .first<ResumeRow>();

  return c.json({ resume: serializeResumeRow(created!, customTemplates) }, 201);
});

resumeRoutes.put('/:id', requirePermission('resume:write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();

  if (!existing) {
    return c.json({ error: 'Resume not found' }, 404);
  }

  const customTemplates = await getUserCustomTemplates(c.env, user.id);
  const body = await c.req
    .json<{
      title?: string;
      target_role?: string;
      target_company?: string;
      status?: 'draft' | 'final';
      template_id?: string;
      content?: TailoredResumeContent;
      analysis?: ResumeAnalysis;
    }>()
    .catch(() => ({} as {
      title?: string;
      target_role?: string;
      target_company?: string;
      status?: 'draft' | 'final';
      template_id?: string;
      content?: TailoredResumeContent;
      analysis?: ResumeAnalysis;
    }));

  const nextTemplate =
    body.template_id && isValidTemplateId(body.template_id, customTemplates)
      ? body.template_id
      : existing.template_id;
  const nextStatus = body.status === 'final' || body.status === 'draft' ? body.status : existing.status;

  let nextAnalysisJson = existing.analysis_json;
  if (body.analysis) {
    nextAnalysisJson = JSON.stringify(body.analysis);
  } else if (body.content && existing.jd_text) {
    const profile = await getOrCreateProfile(c.env, user.id, user.name, user.email);
    const recomputed = computeMatchAnalysisFromContent(body.content, profile, existing.jd_text);
    nextAnalysisJson = JSON.stringify(recomputed);
  }

  await c.env.DB.prepare(
    `UPDATE resumes SET
      title = ?, target_role = ?, target_company = ?,
      status = ?, template_id = ?, content_json = ?, analysis_json = ?,
      updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  )
    .bind(
      body.title?.trim() || existing.title,
      body.target_role?.trim() || existing.target_role,
      body.target_company?.trim() || existing.target_company,
      nextStatus,
      nextTemplate,
      body.content ? JSON.stringify(body.content) : existing.content_json,
      nextAnalysisJson,
      id,
      user.id
    )
    .run();

  await writeAuditLog(c.env, user.id, 'resume.update', 'resume', id);
  const updated = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();

  return c.json({ resume: serializeResumeRow(updated!, customTemplates) });
});

/**
 * Switch template without regenerating resume content.
 */
resumeRoutes.patch('/:id/template', requirePermission('resume:write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req
    .json<{ template_id?: string }>()
    .catch(() => ({}) as { template_id?: string });

  const customTemplates = await getUserCustomTemplates(c.env, user.id);
  if (!body.template_id || !isValidTemplateId(body.template_id, customTemplates)) {
    return c.json({ error: 'Invalid template_id' }, 400);
  }

  const res = await c.env.DB.prepare(
    `UPDATE resumes SET template_id = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  )
    .bind(body.template_id, id, user.id)
    .run();

  if (!res.meta.changes) {
    return c.json({ error: 'Resume not found' }, 404);
  }

  const updated = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();

  return c.json({ resume: serializeResumeRow(updated!, customTemplates) });
});

/**
 * Optimize an existing resume toward 95%+ JD relevance using only Master Profile facts.
 * Supports preview=true (default for approval modal) or immediate apply (preview=false).
 */
resumeRoutes.post('/:id/optimize', requirePermission('resume:write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req
    .json<{ preview?: boolean }>()
    .catch(() => ({ preview: true }));
  const previewOnly = body.preview !== false;

  const existing = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();

  if (!existing) {
    return c.json({ error: 'Resume not found' }, 404);
  }

  const profile = await getOrCreateProfile(c.env, user.id, user.name, user.email);
  const currentContent = JSON.parse(existing.content_json) as TailoredResumeContent;
  const currentAnalysis = JSON.parse(existing.analysis_json) as ResumeAnalysis;
  const customTemplates = await getUserCustomTemplates(c.env, user.id);
  const meta = getTemplateMeta(existing.template_id, customTemplates);

  const optimized = await optimizeResumeWithAI(
    c.env,
    profile,
    existing.jd_text,
    existing.target_role,
    currentContent
  );

  if (previewOnly) {
    return c.json({
      resume_id: existing.id,
      current_analysis: currentAnalysis,
      optimized_content: optimized.content,
      optimized_analysis: optimized.analysis,
      optimization_notes: optimized.optimization_notes,
      preview_html: renderResumeHtml(optimized.content, existing.template_id, meta),
    });
  }

  await c.env.DB.prepare(
    `UPDATE resumes SET
      content_json = ?, analysis_json = ?, version = version + 1,
      updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  )
    .bind(JSON.stringify(optimized.content), JSON.stringify(optimized.analysis), id, user.id)
    .run();

  await writeAuditLog(c.env, user.id, 'resume.optimize', 'resume', id, {
    newMatchScore: optimized.analysis.overall_match_score,
  });

  const updated = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();

  return c.json({ resume: serializeResumeRow(updated!, customTemplates) });
});

/**
 * Real-time AI Resume Copilot chat endpoint to inspect or edit the resume live.
 */
resumeRoutes.post('/:id/chat', requirePermission('resume:write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req
    .json<{ message?: string; history?: ChatMessage[] }>()
    .catch(() => ({} as { message?: string; history?: ChatMessage[] }));

  const message = (body.message || '').trim();
  if (!message) {
    return c.json({ error: 'Chat message is required' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();

  if (!existing) {
    return c.json({ error: 'Resume not found' }, 404);
  }

  const profile = await getOrCreateProfile(c.env, user.id, user.name, user.email);
  const currentContent = JSON.parse(existing.content_json) as TailoredResumeContent;
  const customTemplates = await getUserCustomTemplates(c.env, user.id);

  const chatRes = await chatEditResumeWithAI(
    c.env,
    profile,
    existing.jd_text,
    currentContent,
    message,
    Array.isArray(body.history) ? body.history : []
  );

  if (chatRes.applied) {
    await c.env.DB.prepare(
      `UPDATE resumes SET
        content_json = ?, analysis_json = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    )
      .bind(
        JSON.stringify(chatRes.updated_content),
        JSON.stringify(chatRes.updated_analysis),
        id,
        user.id
      )
      .run();

    await writeAuditLog(c.env, user.id, 'resume.chat_edit', 'resume', id, {
      instruction: message.slice(0, 120),
    });
  }

  const latest = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();

  return c.json({
    reply: chatRes.reply,
    applied: chatRes.applied,
    resume: serializeResumeRow(latest!, customTemplates),
  });
});

resumeRoutes.post('/:id/duplicate', requirePermission('resume:write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();

  if (!existing) {
    return c.json({ error: 'Resume not found' }, 404);
  }

  const newId = generateId();
  await c.env.DB.prepare(
    `INSERT INTO resumes (
      id, user_id, profile_id, title, target_role, target_company,
      job_url, jd_text, template_id, content_json, analysis_json,
      status, version, parent_resume_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`
  )
    .bind(
      newId,
      user.id,
      existing.profile_id,
      `${existing.title} (Copy)`,
      existing.target_role,
      existing.target_company,
      existing.job_url,
      existing.jd_text,
      existing.template_id,
      existing.content_json,
      existing.analysis_json,
      existing.version + 1,
      existing.id
    )
    .run();

  await writeAuditLog(c.env, user.id, 'resume.duplicate', 'resume', newId, { sourceId: id });
  const created = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(newId, user.id)
    .first<ResumeRow>();
  const customTemplates = await getUserCustomTemplates(c.env, user.id);

  return c.json({ resume: serializeResumeRow(created!, customTemplates) }, 201);
});

resumeRoutes.post('/:id/regenerate', requirePermission('resume:write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();

  if (!existing) {
    return c.json({ error: 'Resume not found' }, 404);
  }

  const profile = await getOrCreateProfile(c.env, user.id, user.name, user.email);
  const tailored = await tailorResumeWithAI(c.env, profile, existing.jd_text, existing.target_role);

  await c.env.DB.prepare(
    `UPDATE resumes SET
      content_json = ?, analysis_json = ?, version = version + 1,
      updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  )
    .bind(JSON.stringify(tailored.content), JSON.stringify(tailored.analysis), id, user.id)
    .run();

  await writeAuditLog(c.env, user.id, 'resume.regenerate', 'resume', id);
  const updated = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();
  const customTemplates = await getUserCustomTemplates(c.env, user.id);

  return c.json({ resume: serializeResumeRow(updated!, customTemplates) });
});

resumeRoutes.delete('/:id', requirePermission('resume:delete'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const res = await c.env.DB.prepare('DELETE FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .run();

  if (!res.meta.changes) {
    return c.json({ error: 'Resume not found' }, 404);
  }

  await writeAuditLog(c.env, user.id, 'resume.delete', 'resume', id);
  return c.json({ deleted: true });
});

resumeRoutes.get('/:id/export', requirePermission('resume:export'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const format = (c.req.query('format') || 'pdf').toLowerCase();

  const row = await c.env.DB.prepare('SELECT * FROM resumes WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<ResumeRow>();

  if (!row) {
    return c.json({ error: 'Resume not found' }, 404);
  }

  const content = JSON.parse(row.content_json) as TailoredResumeContent;
  const safeBase = `${row.title || 'resume'}`.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
  const customTemplates = await getUserCustomTemplates(c.env, user.id);
  const meta = getTemplateMeta(row.template_id, customTemplates);

  if (format === 'docx') {
    const bytes = await exportResumeToDocx(content, row.template_id, meta);
    return new Response(bytes, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${safeBase}.docx"`,
      },
    });
  }

  if (format === 'html') {
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${safeBase}</title></head><body style="max-width:820px;margin:32px auto;padding:0 24px;">${renderResumeHtml(content, row.template_id, meta)}</body></html>`;
    return new Response(html, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  const pdfBytes = await exportResumeToPdf(content, row.template_id, meta);
  return new Response(pdfBytes, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${safeBase}.pdf"`,
    },
  });
});

export default resumeRoutes;
