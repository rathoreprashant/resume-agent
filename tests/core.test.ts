import { describe, expect, it } from 'vitest';
import { hashPassword, signJwt, verifyJwt, verifyPassword } from '../src/lib/crypto';
import { getPermissionsForRole, hasPermission } from '../src/lib/rbac';
import {
  enforceImmutableProfileFacts,
  extractJsonObject,
  heuristicExtractProfile,
  heuristicTailorResume,
} from '../src/lib/ai';
import { chatEditResumeWithAI, optimizeResumeWithAI } from '../src/lib/ai_optimize';
import { renderResumeHtml, RESUME_TEMPLATES } from '../src/lib/templates';
import { exportResumeToDocx, exportResumeToPdf } from '../src/lib/exporters';
import { Env, TemplateMetadata, UserProfile } from '../src/types';

describe('Crypto & JWT', () => {
  it('hashes and verifies passwords with per-user salt', async () => {
    const { hash, salt } = await hashPassword('StrongPass123!');
    expect(await verifyPassword('StrongPass123!', hash, salt)).toBe(true);
    expect(await verifyPassword('WrongPass123!', hash, salt)).toBe(false);
  });

  it('signs and verifies HMAC-SHA256 JWTs and rejects tampered tokens', async () => {
    const secret = 'test-secret-key-123';
    const token = await signJwt(
      { id: 'u1', email: 'a@b.com', name: 'Alice', role: 'admin', is_active: 1 },
      secret
    );
    const payload = await verifyJwt(token, secret);
    expect(payload?.sub).toBe('u1');
    expect(payload?.role).toBe('admin');

    const tampered = token.slice(0, -4) + 'xxxx';
    expect(await verifyJwt(tampered, secret)).toBeNull();
  });
});

describe('RBAC Permissions', () => {
  it('grants admin full permissions, member write permissions, and viewer read-only', () => {
    expect(hasPermission('admin', 'admin:users')).toBe(true);
    expect(hasPermission('member', 'admin:users')).toBe(false);
    expect(hasPermission('member', 'resume:write')).toBe(true);
    expect(hasPermission('viewer', 'resume:write')).toBe(false);
    expect(hasPermission('viewer', 'resume:export')).toBe(true);
    expect(getPermissionsForRole('viewer')).toEqual(['profile:read', 'resume:read', 'resume:export']);
  });
});

describe('AI Tailoring, Optimization, Chatbot, Templates & Exports', () => {
  const sampleProfile: UserProfile = {
    id: 'p1',
    user_id: 'u1',
    full_name: 'Jane Developer',
    headline: 'Senior Software Engineer',
    email: 'jane@example.com',
    phone: '+1-555-0100',
    location: 'Austin, TX',
    linkedin_url: 'https://linkedin.com/in/janedev',
    github_url: 'https://github.com/janedev',
    portfolio_url: '',
    domain: 'Software Engineering',
    experience_level: 'senior',
    career_preferences: {
      target_roles: ['Staff Engineer'],
      work_mode: 'remote',
      preferred_locations: ['Austin', 'Remote'],
      work_authorization: 'US Citizen',
      notice_period: '2 weeks',
    },
    summary: 'Built distributed TypeScript and Python cloud platforms.',
    skills: [
      { category: 'Backend', items: ['TypeScript', 'Python', 'PostgreSQL', 'Docker'] },
      { category: 'Cloud', items: ['Cloudflare Workers', 'AWS'] },
    ],
    experience: [
      {
        role: 'Senior Engineer',
        company: 'CloudCorp',
        location: 'Remote',
        start_date: '2021',
        end_date: 'Present',
        highlights: ['Reduced API p99 latency by 42% using edge caching and SQL tuning.'],
      },
    ],
    education: [
      { degree: 'B.S. Computer Science', institution: 'UT Austin', location: 'TX', start_date: '2015', end_date: '2019' },
    ],
    certifications: [{ name: 'AWS Solutions Architect', issuer: 'AWS', date: '2023' }],
    projects: [{ title: 'Edge Router', tags: ['TypeScript'], date_or_tag: 'OSS', points: ['Handled 50k RPS.'] }],
    achievements: ['Employee of the Year 2023'],
    extra_sections: {
      languages: [{ language: 'English', proficiency: 'Native' }],
      volunteer: [],
      publications: [],
      awards: [],
      interests: ['Distributed Systems'],
      section_titles: {},
    },
    source_cv_r2_key: null,
    source_cv_filename: null,
  };

  it('extracts contact fields from raw CV text', () => {
    const extracted = heuristicExtractProfile('Jane Developer\nStaff Engineer\njane@example.com\n+1 555 010 9999');
    expect(extracted.full_name).toBe('Jane Developer');
    expect(extracted.email).toBe('jane@example.com');
  });

  it('tailors resume and computes JD match analysis without fabrication', () => {
    const jd = 'Senior Software Engineer\nLooking for TypeScript, Python, PostgreSQL, Kubernetes, and Docker expertise.';
    const out = heuristicTailorResume(sampleProfile, jd, 'Senior Software Engineer');
    expect(out.content.experience[0].company).toBe('CloudCorp');
    expect(out.analysis.matched_keywords).toContain('TypeScript');
    expect(out.analysis.missing_skills.map((s) => s.toLowerCase())).toContain('kubernetes');
    expect(out.analysis.overall_match_score).toBeGreaterThan(0);
  });

  it('locks immutable company, role, dates, education and rejects unverified skills', () => {
    const base = heuristicTailorResume(sampleProfile, 'TypeScript Engineer').content;
    const tampered = enforceImmutableProfileFacts(
      {
        ...base,
        skills: [{ category: 'Invented', items: ['TypeScript', 'Rust', 'Kubernetes'] }],
        experience: [
          {
            role: 'CEO',
            company: 'FakeCorp',
            location: 'Mars',
            start_date: '1999',
            end_date: '2025',
            highlights: ['Tailored edge caching bullet for JD.'],
          },
        ],
        education: [
          { degree: 'PhD Quantum AI', institution: 'MIT', location: 'MA', start_date: '2010', end_date: '2014' },
        ],
      },
      sampleProfile,
      base
    );

    expect(tampered.experience[0].company).toBe('CloudCorp');
    expect(tampered.experience[0].role).toBe('Senior Engineer');
    expect(tampered.experience[0].start_date).toBe('2021');
    expect(tampered.experience[0].highlights[0]).toBe('Tailored edge caching bullet for JD.');
    expect(tampered.education[0].institution).toBe('UT Austin');
    expect(tampered.skills[0].items).toEqual(['TypeScript']);
  });

  it('optimizes toward 95%+ match and supports real-time natural-language chatbot edits', async () => {
    const jd = 'Senior Software Engineer\nSeeking TypeScript, Python, Docker, and Cloudflare Workers experience.';
    const initial = heuristicTailorResume(sampleProfile, jd, 'Senior Software Engineer');
    const mockEnv = {} as Env;

    const optimized = await optimizeResumeWithAI(mockEnv, sampleProfile, jd, 'Senior Software Engineer', initial.content);
    expect(optimized.analysis.overall_match_score).toBeGreaterThanOrEqual(95);
    expect(optimized.content.experience[0].company).toBe('CloudCorp');
    expect(optimized.content.education[0].degree).toBe('B.S. Computer Science');

    // Test extractJsonObject handles pre-parsed objects & fenced JSON
    expect(extractJsonObject({ reply: 'ok', applied: true })).toEqual({ reply: 'ok', applied: true });
    expect(extractJsonObject('```json\n{"reply":"ok"}\n```')).toEqual({ reply: 'ok' });

    // Natural-language skill replacement
    const skillSwap = await chatEditResumeWithAI(
      mockEnv,
      sampleProfile,
      jd,
      optimized.content,
      'i want to change this skill type script to n8n'
    );
    expect(skillSwap.applied).toBe(true);
    expect(skillSwap.updated_content.skills.flatMap((s) => s.items)).toContain('n8n');

    // Natural-language section/category removal
    const sectionDrop = await chatEditResumeWithAI(
      mockEnv,
      sampleProfile,
      jd,
      skillSwap.updated_content,
      'i want to remove this cloud section'
    );
    expect(sectionDrop.applied).toBe(true);
    expect(sectionDrop.updated_content.skills.some((s) => s.category.toLowerCase() === 'cloud')).toBe(false);

    // Natural-language duration update
    const dateUpdate = await chatEditResumeWithAI(
      mockEnv,
      sampleProfile,
      jd,
      sectionDrop.updated_content,
      'i want to change the work duration to feb 2022 to may 2024'
    );
    expect(dateUpdate.applied).toBe(true);
    expect(dateUpdate.updated_content.experience[0].start_date).toBe('feb 2022');
    expect(dateUpdate.updated_content.experience[0].end_date).toBe('may 2024');
  });

  it('renders all 10 built-in templates plus custom templates and exports PDF & DOCX', async () => {
    const out = heuristicTailorResume(sampleProfile, 'Software Engineer TypeScript');
    expect(RESUME_TEMPLATES).toHaveLength(10);
    for (const tpl of RESUME_TEMPLATES) {
      const html = renderResumeHtml(out.content, tpl.id);
      expect(html).toContain('Jane Developer');
    }

    const customTpl: TemplateMetadata = {
      id: 'tpl_custom1',
      name: 'Custom Indigo',
      category: 'Custom',
      description: 'Custom test template',
      accentColor: '#4f46e5',
      fontFamily: 'Inter, sans-serif',
      atsScore: '98%',
      bestFor: 'Tech',
      layout: 'banner',
      density: 'compact',
      isCustom: true,
    };
    const customHtml = renderResumeHtml(out.content, customTpl.id, customTpl);
    expect(customHtml).toContain('Jane Developer');
    expect(customHtml).toContain('#4f46e5');

    const pdfBytes = await exportResumeToPdf(out.content, customTpl.id, customTpl);
    expect(new TextDecoder().decode(pdfBytes.slice(0, 5))).toBe('%PDF-');

    const docxBytes = await exportResumeToDocx(out.content, customTpl.id, customTpl);
    expect(docxBytes[0]).toBe(0x50);
    expect(docxBytes[1]).toBe(0x4b);
  });
});
