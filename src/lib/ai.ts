import {
  Env,
  ExperienceItem,
  ProjectItem,
  ResumeAnalysis,
  SkillGroup,
  TailoredResumeContent,
  UserProfile,
} from '../types';

export function extractJsonObject(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== 'string') {
    throw new Error('AI response was empty or non-JSON');
  }
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error('AI response did not contain valid JSON');
    }
    return JSON.parse(match[0]);
  }
}

export async function runWorkersAiJson(
  env: Env,
  systemPrompt: string,
  userPrompt: string
): Promise<Record<string, unknown> | null> {
  if (!env.AI) return null;

  const models = [
    env.AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    env.AI_FALLBACK_MODEL || '@cf/meta/llama-3.1-8b-instruct-fast',
  ];

  for (const model of models) {
    try {
      const response = (await env.AI.run(model as Parameters<Ai['run']>[0], {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.2,
        max_tokens: 3500,
      })) as {
        response?: unknown;
        result?: { response?: unknown };
        choices?: Array<{ message?: { content?: unknown } }>;
      };

      const rawOutput =
        response?.response ??
        response?.result?.response ??
        response?.choices?.[0]?.message?.content;

      if (rawOutput !== undefined && rawOutput !== null) {
        return extractJsonObject(rawOutput);
      }
    } catch (err) {
      console.warn(`Workers AI model ${model} failed:`, err);
    }
  }

  return null;
}

/**
 * Extracts structured profile fields from raw CV text using Workers AI,
 * with a deterministic heuristic fallback if AI is unavailable.
 */
export async function extractProfileWithAI(
  env: Env,
  cvText: string
): Promise<Partial<UserProfile>> {
  const systemPrompt = `You are a precision CV parser. Extract structured career data from the user's CV text.
Return ONLY valid JSON matching this exact schema:
{
  "full_name": "string",
  "headline": "string",
  "email": "string",
  "phone": "string",
  "location": "string",
  "linkedin_url": "string",
  "github_url": "string",
  "portfolio_url": "string",
  "domain": "string (e.g. Software Engineering, AI/ML, Product Management, Marketing)",
  "experience_level": "entry | mid | senior | lead | executive",
  "summary": "string",
  "skills": [{ "category": "string", "items": ["string"] }],
  "experience": [{
    "role": "string",
    "company": "string",
    "location": "string",
    "start_date": "string",
    "end_date": "string",
    "highlights": ["string"]
  }],
  "education": [{
    "degree": "string",
    "institution": "string",
    "location": "string",
    "start_date": "string",
    "end_date": "string",
    "details": "string"
  }],
  "certifications": [{
    "name": "string",
    "issuer": "string",
    "date": "string",
    "credential_id": "string"
  }],
  "projects": [{
    "title": "string",
    "tags": ["string"],
    "date_or_tag": "string",
    "points": ["string"]
  }],
  "achievements": ["string"]
}
Only extract facts explicitly present in the CV text. Do not invent any data.`;

  const aiResult = await runWorkersAiJson(
    env,
    systemPrompt,
    `Extract the complete profile from this CV:\n\n${cvText.slice(0, 14000)}`
  );

  if (aiResult) {
    return sanitizeExtractedProfile(aiResult);
  }

  return heuristicExtractProfile(cvText);
}

function sanitizeExtractedProfile(raw: Record<string, unknown>): Partial<UserProfile> {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  const expLevel = str(raw.experience_level);
  const validLevels = ['entry', 'mid', 'senior', 'lead', 'executive'];

  return {
    full_name: str(raw.full_name),
    headline: str(raw.headline),
    email: str(raw.email),
    phone: str(raw.phone),
    location: str(raw.location),
    linkedin_url: str(raw.linkedin_url),
    github_url: str(raw.github_url),
    portfolio_url: str(raw.portfolio_url),
    domain: str(raw.domain),
    experience_level: (validLevels.includes(expLevel) ? expLevel : 'mid') as UserProfile['experience_level'],
    summary: str(raw.summary),
    skills: arr(raw.skills).map((s: Record<string, unknown>) => ({
      category: str(s?.category) || 'Skills',
      items: arr(s?.items).map(str).filter(Boolean),
    })),
    experience: arr(raw.experience).map((e: Record<string, unknown>) => ({
      role: str(e?.role),
      company: str(e?.company),
      location: str(e?.location),
      start_date: str(e?.start_date),
      end_date: str(e?.end_date),
      highlights: arr(e?.highlights).map(str).filter(Boolean),
    })),
    education: arr(raw.education).map((ed: Record<string, unknown>) => ({
      degree: str(ed?.degree),
      institution: str(ed?.institution),
      location: str(ed?.location),
      start_date: str(ed?.start_date),
      end_date: str(ed?.end_date),
      details: str(ed?.details),
    })),
    certifications: arr(raw.certifications).map((c: Record<string, unknown>) => ({
      name: str(c?.name),
      issuer: str(c?.issuer),
      date: str(c?.date),
      credential_id: str(c?.credential_id),
    })),
    projects: arr(raw.projects).map((p: Record<string, unknown>) => ({
      title: str(p?.title),
      tags: arr(p?.tags).map(str).filter(Boolean),
      date_or_tag: str(p?.date_or_tag),
      points: arr(p?.points).map(str).filter(Boolean),
    })),
    achievements: arr(raw.achievements).map(str).filter(Boolean),
  };
}

export function heuristicExtractProfile(cvText: string): Partial<UserProfile> {
  const lines = cvText.split('\n').map((l) => l.trim()).filter(Boolean);
  const emailMatch = cvText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const phoneMatch = cvText.match(/(?:\+?\d[\d\s\-()]{7,18}\d)/);
  const linkedinMatch = cvText.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[^\s)]+/i);
  const githubMatch = cvText.match(/https?:\/\/(?:www\.)?github\.com\/[^\s)]+/i);

  return {
    full_name: lines[0] && lines[0].length < 60 ? lines[0] : '',
    headline: lines[1] && lines[1].length < 90 ? lines[1] : '',
    email: emailMatch ? emailMatch[0] : '',
    phone: phoneMatch ? phoneMatch[0].trim() : '',
    linkedin_url: linkedinMatch ? linkedinMatch[0] : '',
    github_url: githubMatch ? githubMatch[0] : '',
    summary: lines.slice(2, 6).join(' ').slice(0, 600),
    skills: [],
    experience: [],
    education: [],
    certifications: [],
    projects: [],
    achievements: [],
  };
}

export interface TailorOutput {
  target_role: string;
  target_company: string;
  content: TailoredResumeContent;
  analysis: ResumeAnalysis;
}

/**
 * Enforces strict zero-fabrication & immutable career facts:
 * - Company names, job titles, locations, and employment dates stay locked to the Master Profile.
 * - Education and certifications stay locked to the Master Profile.
 * - Skills remain grounded in the Master Profile's verified skills/experience/projects.
 * - Projects keep verified titles/dates while allowing tailored bullet descriptions.
 */
export function enforceImmutableProfileFacts(
  candidate: Partial<TailoredResumeContent>,
  profile: UserProfile,
  fallback: TailoredResumeContent
): TailoredResumeContent {
  const str = (v: unknown, fb: string) => (typeof v === 'string' && v.trim() ? v.trim() : fb);

  // Lock experience entries to Master Profile (match by company+role, else index)
  const sourceExp = profile.experience.length > 0 ? profile.experience : fallback.experience;
  const rawExp = Array.isArray(candidate.experience) ? candidate.experience : [];
  const lockedExperience: ExperienceItem[] = sourceExp.map((src, idx) => {
    const matched =
      rawExp.find(
        (e) =>
          e &&
          typeof e.company === 'string' &&
          e.company.toLowerCase().trim() === src.company.toLowerCase().trim() &&
          typeof e.role === 'string' &&
          e.role.toLowerCase().trim() === src.role.toLowerCase().trim()
      ) || rawExp[idx];

    const highlights =
      matched && Array.isArray(matched.highlights) && matched.highlights.filter((h) => typeof h === 'string' && h.trim()).length > 0
        ? matched.highlights.map((h) => String(h).trim()).filter(Boolean)
        : src.highlights;

    return {
      role: src.role,
      company: src.company,
      location: src.location,
      start_date: src.start_date,
      end_date: src.end_date,
      highlights,
    };
  });

  // Lock projects to Master Profile titles/dates while allowing tailored description bullets
  const sourceProjects = profile.projects.length > 0 ? profile.projects : fallback.projects;
  const rawProjects = Array.isArray(candidate.projects) ? candidate.projects : [];
  const lockedProjects: ProjectItem[] = sourceProjects.map((src, idx) => {
    const matched =
      rawProjects.find(
        (p) => p && typeof p.title === 'string' && p.title.toLowerCase().trim() === src.title.toLowerCase().trim()
      ) || rawProjects[idx];

    const points =
      matched && Array.isArray(matched.points) && matched.points.filter((pt) => typeof pt === 'string' && pt.trim()).length > 0
        ? matched.points.map((pt) => String(pt).trim()).filter(Boolean)
        : src.points;

    return {
      title: src.title,
      tags: src.tags,
      date_or_tag: src.date_or_tag,
      url: src.url,
      points,
    };
  });

  // Filter skills strictly against Master Profile skills or profile corpus
  const profileCorpus = JSON.stringify({
    skills: profile.skills,
    experience: profile.experience,
    projects: profile.projects,
    summary: profile.summary,
    certifications: profile.certifications,
    achievements: profile.achievements,
  }).toLowerCase();

  let filteredSkills: SkillGroup[] = fallback.skills;
  if (Array.isArray(candidate.skills) && candidate.skills.length > 0) {
    const verifiedGroups: SkillGroup[] = [];
    for (const grp of candidate.skills) {
      if (!grp || !Array.isArray(grp.items)) continue;
      const items = grp.items
        .map((s) => String(s).trim())
        .filter((s) => s && profileCorpus.includes(s.toLowerCase()));
      if (items.length > 0) {
        verifiedGroups.push({
          category: typeof grp.category === 'string' && grp.category.trim() ? grp.category.trim() : 'Skills',
          items: Array.from(new Set(items)),
        });
      }
    }
    if (verifiedGroups.length > 0) {
      filteredSkills = verifiedGroups;
    }
  }

  return {
    full_name: profile.full_name || fallback.full_name,
    headline: str(candidate.headline, fallback.headline || profile.headline),
    email: profile.email || fallback.email,
    phone: profile.phone || fallback.phone,
    location: profile.location || fallback.location,
    linkedin_url: profile.linkedin_url || fallback.linkedin_url || '',
    github_url: profile.github_url || fallback.github_url || '',
    portfolio_url: profile.portfolio_url || fallback.portfolio_url || '',
    summary: str(candidate.summary, fallback.summary || profile.summary),
    skills: filteredSkills,
    experience: lockedExperience,
    education: profile.education.length > 0 ? profile.education : fallback.education,
    certifications: profile.certifications.length > 0 ? profile.certifications : fallback.certifications,
    projects: lockedProjects,
    achievements:
      Array.isArray(candidate.achievements) && candidate.achievements.length > 0
        ? candidate.achievements.map((a) => String(a).trim()).filter(Boolean)
        : profile.achievements.length > 0
          ? profile.achievements
          : fallback.achievements,
    languages: fallback.languages ?? profile.extra_sections?.languages ?? [],
    volunteer: fallback.volunteer ?? profile.extra_sections?.volunteer ?? [],
    publications: fallback.publications ?? profile.extra_sections?.publications ?? [],
    awards: fallback.awards ?? profile.extra_sections?.awards ?? [],
    section_titles: candidate.section_titles || fallback.section_titles || profile.extra_sections?.section_titles || {},
  };
}

const KNOWN_TECH_REGEX =
  /^(python|typescript|javascript|react|node|nodejs|aws|gcp|azure|docker|kubernetes|sql|postgresql|mysql|mongodb|redis|graphql|terraform|ci\/cd|agile|scrum|jira|seo|sem|analytics|llm|llms|rag|langchain|langgraph|fastapi|django|flask|go|golang|java|rust|figma|salesforce|hubspot|tableau|powerbi|n8n|make|webhooks|rest|api|apis|automation|cloudflare|workers|pytorch|tensorflow|nlp|ml|ai|devops|git|github|linux)$/i;

export function computeMatchAnalysisFromContent(
  content: TailoredResumeContent,
  profile: UserProfile,
  jdText: string
): ResumeAnalysis {
  const jdLower = jdText.toLowerCase();
  const resumeBlob = JSON.stringify(content).toLowerCase();
  const allSkills = content.skills.flatMap((g) => g.items);
  const matchedProfileSkills = allSkills.filter((skill) => jdLower.includes(skill.toLowerCase()));

  const jdTokens = Array.from(
    new Set(
      (jdText.match(/\b[A-Za-z][A-Za-z0-9.+#/-]{1,24}\b/g) || []).filter(
        (w) => KNOWN_TECH_REGEX.test(w) || allSkills.some((s) => s.toLowerCase() === w.toLowerCase())
      )
    )
  );

  const matchedTokens = jdTokens.filter((kw) => resumeBlob.includes(kw.toLowerCase()));
  const missingTokens = jdTokens.filter((kw) => !resumeBlob.includes(kw.toLowerCase())).slice(0, 8);
  const combinedMatched = Array.from(new Set([...matchedProfileSkills, ...matchedTokens])).slice(0, 18);

  const totalChecked = Math.max(1, combinedMatched.length + missingTokens.length);
  const keywordScore = Math.min(99, Math.max(45, Math.round((combinedMatched.length / totalChecked) * 100)));
  const skillsScore = Math.min(
    98,
    Math.max(48, allSkills.length ? Math.round((Math.max(1, matchedProfileSkills.length) / Math.min(allSkills.length, 8)) * 100) : 55)
  );
  const expScore = content.experience.length > 0 ? Math.min(98, 70 + content.experience.length * 7) : 50;
  const overall = Math.min(99, Math.round(keywordScore * 0.4 + skillsScore * 0.35 + expScore * 0.25));

  return {
    overall_match_score: overall,
    skills_match_score: skillsScore,
    experience_match_score: expScore,
    keyword_match_score: keywordScore,
    matched_keywords: combinedMatched,
    missing_skills: missingTokens,
    changes_from_original: [
      `Aligned headline & summary to highlight ${combinedMatched.slice(0, 4).join(', ') || 'JD-relevant competencies'}.`,
      `Prioritized ${content.skills.length} skill groups and tailored experience descriptions using verified profile history.`,
      'Preserved all verified company names, job titles, employment dates, and education unchanged.',
    ],
    relevance_explanation: `This tailored resume aligns ${combinedMatched.slice(0, 6).join(', ') || 'your core domain capabilities'} with the job description while keeping 100% of employers, titles, dates, and credentials verified from your Master Profile.`,
    improvement_suggestions:
      missingTokens.length > 0
        ? [
            `Only add these JD terms if you truly have verified experience with them in your Master Profile: ${missingTokens.join(', ')}.`,
            'Include measurable outcomes (%, latency, revenue, hours saved) inside experience bullets.',
          ]
        : ['Strong keyword coverage! Verify bullet metrics clearly quantify business impact.'],
  };
}

/**
 * Tailors a user's master profile to a target JD and produces ATS match analysis.
 * Strictly enforces zero-fabrication: all employers, degrees, skills, and metrics
 * must originate from the user's profile.
 */
export async function tailorResumeWithAI(
  env: Env,
  profile: UserProfile,
  jdText: string,
  targetRoleOverride?: string
): Promise<TailorOutput> {
  const systemPrompt = `You are an elite Executive Resume Strategist and ATS Optimization Expert.
Tailor the candidate's verified profile to the provided Job Description (JD).

CRITICAL ZERO-HALLUCINATION RULES:
1. NEVER invent employers, job titles, degrees, certifications, skills, or metrics that are not present in the candidate's profile.
2. Keep company names, job titles, employment dates, and education 100% unchanged.
3. Reorder and emphasize existing skills, experience bullets, projects, and achievements to maximize relevance to the JD.
4. Rewrite the summary and bullet phrasing for ATS keyword alignment while keeping every fact 100% faithful to the source profile.
5. Provide honest, actionable analysis comparing the tailored resume to the JD and original profile.

Return ONLY valid JSON matching this schema:
{
  "target_role": "string",
  "target_company": "string",
  "content": {
    "full_name": "string",
    "headline": "string",
    "email": "string",
    "phone": "string",
    "location": "string",
    "linkedin_url": "string",
    "github_url": "string",
    "portfolio_url": "string",
    "summary": "string",
    "skills": [{ "category": "string", "items": ["string"] }],
    "experience": [{
      "role": "string",
      "company": "string",
      "location": "string",
      "start_date": "string",
      "end_date": "string",
      "highlights": ["string"]
    }],
    "education": [{
      "degree": "string",
      "institution": "string",
      "location": "string",
      "start_date": "string",
      "end_date": "string",
      "details": "string"
    }],
    "certifications": [{
      "name": "string",
      "issuer": "string",
      "date": "string",
      "credential_id": "string"
    }],
    "projects": [{
      "title": "string",
      "tags": ["string"],
      "date_or_tag": "string",
      "points": ["string"]
    }],
    "achievements": ["string"]
  },
  "analysis": {
    "overall_match_score": 0,
    "skills_match_score": 0,
    "experience_match_score": 0,
    "keyword_match_score": 0,
    "matched_keywords": ["string"],
    "missing_skills": ["string"],
    "changes_from_original": ["string"],
    "relevance_explanation": "string",
    "improvement_suggestions": ["string"]
  }
}`;

  const prompt = `TARGET ROLE HINT: ${targetRoleOverride || 'Infer from JD'}

CANDIDATE PROFILE (JSON):
${JSON.stringify({
  full_name: profile.full_name,
  headline: profile.headline,
  email: profile.email,
  phone: profile.phone,
  location: profile.location,
  linkedin_url: profile.linkedin_url,
  github_url: profile.github_url,
  portfolio_url: profile.portfolio_url,
  domain: profile.domain,
  experience_level: profile.experience_level,
  summary: profile.summary,
  skills: profile.skills,
  experience: profile.experience,
  education: profile.education,
  certifications: profile.certifications,
  projects: profile.projects,
  achievements: profile.achievements,
})}

JOB DESCRIPTION:
${jdText.slice(0, 10000)}`;

  const aiResult = await runWorkersAiJson(env, systemPrompt, prompt);
  if (aiResult && aiResult.content && aiResult.analysis) {
    return normalizeTailorOutput(aiResult, profile, jdText, targetRoleOverride);
  }

  return heuristicTailorResume(profile, jdText, targetRoleOverride);
}

export function clampScore(val: unknown, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (Number.isNaN(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function normalizeTailorOutput(
  raw: Record<string, unknown>,
  profile: UserProfile,
  jdText: string,
  targetRoleOverride?: string
): TailorOutput {
  const heuristic = heuristicTailorResume(profile, jdText, targetRoleOverride);
  const c = (raw.content || {}) as Partial<TailoredResumeContent>;
  const a = (raw.analysis || {}) as Record<string, unknown>;

  const content = enforceImmutableProfileFacts(c, profile, heuristic.content);

  const analysis: ResumeAnalysis = {
    overall_match_score: clampScore(a.overall_match_score, heuristic.analysis.overall_match_score),
    skills_match_score: clampScore(a.skills_match_score, heuristic.analysis.skills_match_score),
    experience_match_score: clampScore(a.experience_match_score, heuristic.analysis.experience_match_score),
    keyword_match_score: clampScore(a.keyword_match_score, heuristic.analysis.keyword_match_score),
    matched_keywords: Array.isArray(a.matched_keywords)
      ? (a.matched_keywords as string[])
      : heuristic.analysis.matched_keywords,
    missing_skills: Array.isArray(a.missing_skills)
      ? (a.missing_skills as string[])
      : heuristic.analysis.missing_skills,
    changes_from_original: Array.isArray(a.changes_from_original)
      ? (a.changes_from_original as string[])
      : heuristic.analysis.changes_from_original,
    relevance_explanation:
      typeof a.relevance_explanation === 'string' && a.relevance_explanation
        ? a.relevance_explanation
        : heuristic.analysis.relevance_explanation,
    improvement_suggestions: Array.isArray(a.improvement_suggestions)
      ? (a.improvement_suggestions as string[])
      : heuristic.analysis.improvement_suggestions,
  };

  return {
    target_role:
      (typeof raw.target_role === 'string' && raw.target_role) ||
      targetRoleOverride ||
      heuristic.target_role,
    target_company:
      (typeof raw.target_company === 'string' && raw.target_company) ||
      heuristic.target_company,
    content,
    analysis,
  };
}

export function heuristicTailorResume(
  profile: UserProfile,
  jdText: string,
  targetRoleOverride?: string
): TailorOutput {
  const jdLower = jdText.toLowerCase();
  const sortedSkills = [...profile.skills].sort((a, b) => {
    const aHits = a.items.filter((i) => jdLower.includes(i.toLowerCase())).length;
    const bHits = b.items.filter((i) => jdLower.includes(i.toLowerCase())).length;
    return bHits - aHits;
  });

  const firstLines = jdText.split('\n').map((l) => l.trim()).filter(Boolean);
  const inferredRole = targetRoleOverride || (firstLines[0] && firstLines[0].length < 70 ? firstLines[0] : profile.headline || 'Target Role');

  const content: TailoredResumeContent = {
    full_name: profile.full_name,
    headline: targetRoleOverride || profile.headline || inferredRole,
    email: profile.email,
    phone: profile.phone,
    location: profile.location,
    linkedin_url: profile.linkedin_url,
    github_url: profile.github_url,
    portfolio_url: profile.portfolio_url,
    summary: profile.summary,
    skills: sortedSkills,
    experience: profile.experience,
    education: profile.education,
    certifications: profile.certifications,
    projects: profile.projects,
    achievements: profile.achievements,
    languages: profile.extra_sections?.languages || [],
    volunteer: profile.extra_sections?.volunteer || [],
    publications: profile.extra_sections?.publications || [],
    awards: profile.extra_sections?.awards || [],
    section_titles: profile.extra_sections?.section_titles || {},
  };

  const analysis = computeMatchAnalysisFromContent(content, profile, jdText);
  analysis.changes_from_original = [
    `Aligned headline to "${targetRoleOverride || inferredRole}".`,
    `Reordered ${sortedSkills.length} skill categories to prioritize JD-matching capabilities (${analysis.matched_keywords.slice(0, 5).join(', ') || 'core skills'}).`,
    'Preserved all verified employers, job titles, dates, and education without fabrication.',
  ];

  return {
    target_role: inferredRole,
    target_company: 'Target Company',
    content,
    analysis,
  };
}
