import { Hono } from 'hono';
import { AppVariables, Env, ProfileExtraSections, UserProfile } from '../types';
import { requireAuth, requirePermission } from '../lib/rbac';
import { extractCvText } from '../lib/cv-parser';
import { extractProfileWithAI } from '../lib/ai';
import { generateId } from '../lib/crypto';
import { writeAuditLog } from '../lib/audit';

const profileRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

profileRoutes.use('*', requireAuth);

interface ProfileRow {
  id: string;
  user_id: string;
  full_name: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  linkedin_url: string;
  github_url: string;
  portfolio_url: string;
  domain: string;
  experience_level: UserProfile['experience_level'];
  career_preferences_json: string;
  summary: string;
  skills_json: string;
  experience_json: string;
  education_json: string;
  certifications_json: string;
  projects_json: string;
  achievements_json: string;
  extra_sections_json?: string;
  source_cv_r2_key: string | null;
  source_cv_filename: string | null;
  created_at: string;
  updated_at: string;
}

const DEFAULT_EXTRA_SECTIONS: ProfileExtraSections = {
  languages: [],
  volunteer: [],
  publications: [],
  awards: [],
  interests: [],
  section_titles: {},
};

export function serializeProfileRow(row: ProfileRow): UserProfile {
  const safeParse = <T>(val: string | undefined, fallback: T): T => {
    if (!val) return fallback;
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  };
  const parsedExtra = safeParse<Partial<ProfileExtraSections>>(row.extra_sections_json, {});
  return {
    id: row.id,
    user_id: row.user_id,
    full_name: row.full_name,
    headline: row.headline,
    email: row.email,
    phone: row.phone,
    location: row.location,
    linkedin_url: row.linkedin_url,
    github_url: row.github_url,
    portfolio_url: row.portfolio_url,
    domain: row.domain,
    experience_level: row.experience_level,
    career_preferences: safeParse(row.career_preferences_json, {
      target_roles: [],
      work_mode: 'any',
      preferred_locations: [],
    }),
    summary: row.summary,
    skills: safeParse(row.skills_json, []),
    experience: safeParse(row.experience_json, []),
    education: safeParse(row.education_json, []),
    certifications: safeParse(row.certifications_json, []),
    projects: safeParse(row.projects_json, []),
    achievements: safeParse(row.achievements_json, []),
    extra_sections: {
      ...DEFAULT_EXTRA_SECTIONS,
      ...parsedExtra,
      languages: Array.isArray(parsedExtra.languages) ? parsedExtra.languages : [],
      volunteer: Array.isArray(parsedExtra.volunteer) ? parsedExtra.volunteer : [],
      publications: Array.isArray(parsedExtra.publications) ? parsedExtra.publications : [],
      awards: Array.isArray(parsedExtra.awards) ? parsedExtra.awards : [],
      interests: Array.isArray(parsedExtra.interests) ? parsedExtra.interests : [],
      section_titles: parsedExtra.section_titles || {},
    },
    source_cv_r2_key: row.source_cv_r2_key,
    source_cv_filename: row.source_cv_filename,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function getOrCreateProfile(env: Env, userId: string, name: string, email: string): Promise<UserProfile> {
  let row = await env.DB.prepare('SELECT * FROM profiles WHERE user_id = ?').bind(userId).first<ProfileRow>();
  if (!row) {
    const id = generateId();
    await env.DB.prepare('INSERT INTO profiles (id, user_id, full_name, email) VALUES (?, ?, ?, ?)')
      .bind(id, userId, name, email)
      .run();
    row = await env.DB.prepare('SELECT * FROM profiles WHERE id = ?').bind(id).first<ProfileRow>();
  }
  return serializeProfileRow(row!);
}

profileRoutes.get('/', requirePermission('profile:read'), async (c) => {
  const user = c.get('user');
  const profile = await getOrCreateProfile(c.env, user.id, user.name, user.email);
  return c.json({ profile });
});

profileRoutes.put('/', requirePermission('profile:write'), async (c) => {
  const user = c.get('user');
  const existing = await getOrCreateProfile(c.env, user.id, user.name, user.email);
  const body = await c.req.json<Partial<UserProfile>>().catch(() => ({}) as Partial<UserProfile>);

  const merged: UserProfile = {
    ...existing,
    ...body,
    id: existing.id,
    user_id: user.id,
    career_preferences: body.career_preferences ?? existing.career_preferences,
    skills: body.skills ?? existing.skills,
    experience: body.experience ?? existing.experience,
    education: body.education ?? existing.education,
    certifications: body.certifications ?? existing.certifications,
    projects: body.projects ?? existing.projects,
    achievements: body.achievements ?? existing.achievements,
    extra_sections: body.extra_sections
      ? { ...DEFAULT_EXTRA_SECTIONS, ...existing.extra_sections, ...body.extra_sections }
      : existing.extra_sections,
  };

  await c.env.DB.prepare(
    `UPDATE profiles SET
      full_name = ?, headline = ?, email = ?, phone = ?, location = ?,
      linkedin_url = ?, github_url = ?, portfolio_url = ?,
      domain = ?, experience_level = ?, career_preferences_json = ?,
      summary = ?, skills_json = ?, experience_json = ?,
      education_json = ?, certifications_json = ?, projects_json = ?,
      achievements_json = ?, extra_sections_json = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`
  )
    .bind(
      merged.full_name,
      merged.headline,
      merged.email,
      merged.phone,
      merged.location,
      merged.linkedin_url,
      merged.github_url,
      merged.portfolio_url,
      merged.domain,
      merged.experience_level,
      JSON.stringify(merged.career_preferences),
      merged.summary,
      JSON.stringify(merged.skills),
      JSON.stringify(merged.experience),
      JSON.stringify(merged.education),
      JSON.stringify(merged.certifications),
      JSON.stringify(merged.projects),
      JSON.stringify(merged.achievements),
      JSON.stringify(merged.extra_sections),
      existing.id,
      user.id
    )
    .run();

  await writeAuditLog(c.env, user.id, 'profile.update', 'profile', existing.id);
  const updated = await getOrCreateProfile(c.env, user.id, user.name, user.email);
  return c.json({ profile: updated, message: 'Profile saved successfully' });
});

profileRoutes.post('/upload-cv', requirePermission('cv:upload'), async (c) => {
  const user = c.get('user');
  const existing = await getOrCreateProfile(c.env, user.id, user.name, user.email);

  const formData = await c.req.formData().catch(() => null);
  const file = formData?.get('file');
  if (!file || !(file instanceof File)) {
    return c.json({ error: 'Please upload a PDF, DOCX, or TXT file in the "file" field.' }, 400);
  }

  if (file.size > 10 * 1024 * 1024) {
    return c.json({ error: 'File size exceeds 10 MB limit.' }, 400);
  }

  const buffer = await file.arrayBuffer();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const r2Key = `cvs/${user.id}/${Date.now()}-${safeName}`;

  await c.env.CV_BUCKET.put(r2Key, buffer, {
    httpMetadata: { contentType: file.type || 'application/octet-stream' },
    customMetadata: { userId: user.id, originalName: file.name },
  });

  let rawText = '';
  try {
    rawText = await extractCvText(file.name, file.type, buffer);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Failed to parse CV file' }, 400);
  }

  if (!rawText || rawText.length < 30) {
    return c.json(
      { error: 'Could not extract readable text from this file. If it is a scanned image PDF, please upload a text-based PDF or DOCX.' },
      422
    );
  }

  const extracted = await extractProfileWithAI(c.env, rawText);

  const applyImmediately = formData?.get('auto_apply') !== 'false';
  if (applyImmediately) {
    await c.env.DB.prepare(
      `UPDATE profiles SET
        full_name = COALESCE(NULLIF(?, ''), full_name),
        headline = COALESCE(NULLIF(?, ''), headline),
        email = COALESCE(NULLIF(?, ''), email),
        phone = COALESCE(NULLIF(?, ''), phone),
        location = COALESCE(NULLIF(?, ''), location),
        linkedin_url = COALESCE(NULLIF(?, ''), linkedin_url),
        github_url = COALESCE(NULLIF(?, ''), github_url),
        portfolio_url = COALESCE(NULLIF(?, ''), portfolio_url),
        domain = COALESCE(NULLIF(?, ''), domain),
        experience_level = COALESCE(NULLIF(?, ''), experience_level),
        summary = COALESCE(NULLIF(?, ''), summary),
        skills_json = ?,
        experience_json = ?,
        education_json = ?,
        certifications_json = ?,
        projects_json = ?,
        achievements_json = ?,
        source_cv_r2_key = ?,
        source_cv_filename = ?,
        updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    )
      .bind(
        extracted.full_name || '',
        extracted.headline || '',
        extracted.email || '',
        extracted.phone || '',
        extracted.location || '',
        extracted.linkedin_url || '',
        extracted.github_url || '',
        extracted.portfolio_url || '',
        extracted.domain || '',
        extracted.experience_level || '',
        extracted.summary || '',
        JSON.stringify(extracted.skills?.length ? extracted.skills : existing.skills),
        JSON.stringify(extracted.experience?.length ? extracted.experience : existing.experience),
        JSON.stringify(extracted.education?.length ? extracted.education : existing.education),
        JSON.stringify(extracted.certifications?.length ? extracted.certifications : existing.certifications),
        JSON.stringify(extracted.projects?.length ? extracted.projects : existing.projects),
        JSON.stringify(extracted.achievements?.length ? extracted.achievements : existing.achievements),
        r2Key,
        file.name,
        existing.id,
        user.id
      )
      .run();
  }

  await writeAuditLog(c.env, user.id, 'profile.cv_upload', 'profile', existing.id, {
    filename: file.name,
    r2Key,
  });

  const updatedProfile = await getOrCreateProfile(c.env, user.id, user.name, user.email);
  return c.json({
    profile: updatedProfile,
    extracted,
    extracted_text_preview: rawText.slice(0, 12000),
    message: 'CV uploaded and extracted! Review and edit any section card below.',
  });
});

profileRoutes.get('/cv', requirePermission('profile:read'), async (c) => {
  const user = c.get('user');
  const profile = await getOrCreateProfile(c.env, user.id, user.name, user.email);
  if (!profile.source_cv_r2_key || !profile.source_cv_r2_key.startsWith(`cvs/${user.id}/`)) {
    return c.json({ error: 'No uploaded CV found' }, 404);
  }
  const obj = await c.env.CV_BUCKET.get(profile.source_cv_r2_key);
  if (!obj) {
    return c.json({ error: 'CV file not found in storage' }, 404);
  }
  const inline = c.req.query('inline') === '1';
  const filename = profile.source_cv_filename || 'cv';
  const inferredType =
    obj.httpMetadata?.contentType && obj.httpMetadata.contentType !== 'application/octet-stream'
      ? obj.httpMetadata.contentType
      : filename.toLowerCase().endsWith('.pdf')
        ? 'application/pdf'
        : filename.toLowerCase().endsWith('.txt')
          ? 'text/plain; charset=utf-8'
          : 'application/octet-stream';

  return new Response(obj.body, {
    headers: {
      'Content-Type': inferredType,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${filename}"`,
    },
  });
});

profileRoutes.get('/cv/preview', requirePermission('profile:read'), async (c) => {
  const user = c.get('user');
  const profile = await getOrCreateProfile(c.env, user.id, user.name, user.email);
  if (!profile.source_cv_r2_key || !profile.source_cv_r2_key.startsWith(`cvs/${user.id}/`)) {
    return c.json({ error: 'No uploaded CV found' }, 404);
  }
  const obj = await c.env.CV_BUCKET.get(profile.source_cv_r2_key);
  if (!obj) {
    return c.json({ error: 'CV file not found in storage' }, 404);
  }
  const filename = profile.source_cv_filename || 'cv';
  const mimeType = obj.httpMetadata?.contentType || 'application/octet-stream';
  const isPdf = filename.toLowerCase().endsWith('.pdf') || mimeType === 'application/pdf';

  let textPreview = '';
  try {
    const buf = await obj.arrayBuffer();
    textPreview = await extractCvText(filename, mimeType, buf);
  } catch {
    textPreview = '';
  }

  return c.json({
    filename,
    mime_type: mimeType,
    is_pdf: isPdf,
    text_preview: textPreview,
  });
});

export default profileRoutes;
