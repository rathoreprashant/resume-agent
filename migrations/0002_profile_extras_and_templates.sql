-- Migration 0002: Extended Profile Fields, Custom Section Titles, and Custom Resume Templates

ALTER TABLE profiles ADD COLUMN extra_sections_json TEXT NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS custom_templates (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Custom',
  description TEXT NOT NULL DEFAULT '',
  accent_color TEXT NOT NULL DEFAULT '#2563eb',
  font_family TEXT NOT NULL DEFAULT 'Inter, system-ui, sans-serif',
  layout TEXT NOT NULL DEFAULT 'single' CHECK (layout IN ('single', 'sidebar', 'centered', 'banner')),
  density TEXT NOT NULL DEFAULT 'balanced' CHECK (density IN ('compact', 'balanced', 'spacious')),
  best_for TEXT NOT NULL DEFAULT 'Custom Tailored Layout',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_custom_templates_user_id ON custom_templates(user_id);

-- Recreate resumes table without static template_id CHECK constraint so new built-in & user custom templates work
CREATE TABLE resumes_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  title TEXT NOT NULL,
  target_role TEXT NOT NULL DEFAULT '',
  target_company TEXT NOT NULL DEFAULT '',
  job_url TEXT NOT NULL DEFAULT '',
  jd_text TEXT NOT NULL DEFAULT '',
  template_id TEXT NOT NULL DEFAULT 'modern',
  content_json TEXT NOT NULL DEFAULT '{}',
  analysis_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'final')),
  version INTEGER NOT NULL DEFAULT 1,
  parent_resume_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

INSERT INTO resumes_new (
  id, user_id, profile_id, title, target_role, target_company,
  job_url, jd_text, template_id, content_json, analysis_json,
  status, version, parent_resume_id, created_at, updated_at
)
SELECT
  id, user_id, profile_id, title, target_role, target_company,
  job_url, jd_text, template_id, content_json, analysis_json,
  status, version, parent_resume_id, created_at, updated_at
FROM resumes;

DROP TABLE resumes;
ALTER TABLE resumes_new RENAME TO resumes;

CREATE INDEX IF NOT EXISTS idx_resumes_user_id ON resumes(user_id);
CREATE INDEX IF NOT EXISTS idx_resumes_user_updated ON resumes(user_id, updated_at DESC);
