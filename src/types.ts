export type UserRole = 'admin' | 'member' | 'viewer';

export type BuiltInTemplateId =
  | 'modern'
  | 'minimalist'
  | 'corporate'
  | 'technical'
  | 'creative'
  | 'ats'
  | 'executive_slate'
  | 'two_column'
  | 'startup_bold'
  | 'academic';

export type TemplateId = BuiltInTemplateId | string;

export type TemplateLayout = 'single' | 'sidebar' | 'centered' | 'banner';
export type TemplateDensity = 'compact' | 'balanced' | 'spacious';

export type ExperienceLevel = 'entry' | 'mid' | 'senior' | 'lead' | 'executive';

export interface Env {
  DB: D1Database;
  CV_BUCKET: R2Bucket;
  AI: Ai;
  ASSETS: Fetcher;
  APP_NAME: string;
  AI_MODEL: string;
  AI_FALLBACK_MODEL: string;
  JWT_SECRET: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  is_active: number;
}

export interface SkillGroup {
  category: string;
  items: string[];
}

export interface ExperienceItem {
  role: string;
  company: string;
  location: string;
  start_date: string;
  end_date: string;
  highlights: string[];
}

export interface EducationItem {
  degree: string;
  institution: string;
  location: string;
  start_date: string;
  end_date: string;
  details?: string;
}

export interface CertificationItem {
  name: string;
  issuer: string;
  date: string;
  credential_id?: string;
}

export interface ProjectItem {
  title: string;
  tags: string[];
  date_or_tag: string;
  points: string[];
  url?: string;
}

export interface LanguageItem {
  language: string;
  proficiency: string;
}

export interface VolunteerItem {
  role: string;
  organization: string;
  start_date: string;
  end_date: string;
  highlights: string[];
}

export interface PublicationItem {
  title: string;
  venue: string;
  date: string;
  url?: string;
}

export interface AwardItem {
  title: string;
  issuer: string;
  date: string;
  description?: string;
}

export interface CareerPreferences {
  target_roles: string[];
  work_mode: 'remote' | 'hybrid' | 'onsite' | 'any';
  preferred_locations: string[];
  salary_expectation?: string;
  work_authorization?: string;
  notice_period?: string;
  years_of_experience?: string;
  pronouns?: string;
}

export interface ProfileExtraSections {
  languages: LanguageItem[];
  volunteer: VolunteerItem[];
  publications: PublicationItem[];
  awards: AwardItem[];
  interests: string[];
  section_titles?: Record<string, string>;
}

export interface UserProfile {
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
  experience_level: ExperienceLevel;
  career_preferences: CareerPreferences;
  summary: string;
  skills: SkillGroup[];
  experience: ExperienceItem[];
  education: EducationItem[];
  certifications: CertificationItem[];
  projects: ProjectItem[];
  achievements: string[];
  extra_sections: ProfileExtraSections;
  source_cv_r2_key: string | null;
  source_cv_filename: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface TailoredResumeContent {
  full_name: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  linkedin_url?: string;
  github_url?: string;
  portfolio_url?: string;
  summary: string;
  skills: SkillGroup[];
  experience: ExperienceItem[];
  education: EducationItem[];
  certifications: CertificationItem[];
  projects: ProjectItem[];
  achievements: string[];
  languages?: LanguageItem[];
  volunteer?: VolunteerItem[];
  publications?: PublicationItem[];
  awards?: AwardItem[];
  section_titles?: Record<string, string>;
}

export interface ResumeAnalysis {
  overall_match_score: number;
  skills_match_score: number;
  experience_match_score: number;
  keyword_match_score: number;
  matched_keywords: string[];
  missing_skills: string[];
  changes_from_original: string[];
  relevance_explanation: string;
  improvement_suggestions: string[];
}

export interface ResumeRecord {
  id: string;
  user_id: string;
  profile_id: string;
  title: string;
  target_role: string;
  target_company: string;
  job_url: string;
  jd_text: string;
  template_id: TemplateId;
  content: TailoredResumeContent;
  analysis: ResumeAnalysis;
  status: 'draft' | 'final';
  version: number;
  parent_resume_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface TemplateMetadata {
  id: TemplateId;
  name: string;
  category: string;
  description: string;
  accentColor: string;
  fontFamily: string;
  atsScore: string;
  bestFor: string;
  layout?: TemplateLayout;
  density?: TemplateDensity;
  isCustom?: boolean;
}

export interface AppVariables {
  user: AuthUser;
}
