import { TailoredResumeContent, TemplateId, TemplateMetadata } from '../types';

export const RESUME_TEMPLATES: TemplateMetadata[] = [
  {
    id: 'modern',
    name: 'Modern Executive',
    category: 'Modern',
    description: 'Clean indigo accent bar, structured skill pills, and crisp hierarchy.',
    accentColor: '#2563eb',
    fontFamily: 'Inter, system-ui, sans-serif',
    atsScore: '96%',
    bestFor: 'Product, Tech & SaaS Roles',
    layout: 'single',
    density: 'balanced',
  },
  {
    id: 'minimalist',
    name: 'Minimalist Swiss',
    category: 'Minimalist',
    description: 'Generous whitespace, hairline dividers, and refined monochrome typography.',
    accentColor: '#111827',
    fontFamily: 'Inter, Helvetica Neue, sans-serif',
    atsScore: '98%',
    bestFor: 'Design, Strategy & Consulting',
    layout: 'single',
    density: 'spacious',
  },
  {
    id: 'corporate',
    name: 'Corporate Classic',
    category: 'Corporate',
    description: 'Authoritative navy centered header and traditional executive framing.',
    accentColor: '#1e3a5f',
    fontFamily: 'Georgia, Cambria, serif',
    atsScore: '97%',
    bestFor: 'Management, Finance & Enterprise',
    layout: 'centered',
    density: 'balanced',
  },
  {
    id: 'technical',
    name: 'Technical (Jake Style)',
    category: 'Technical',
    description: 'High-density single-column engineering layout with grouped tech stacks.',
    accentColor: '#0f172a',
    fontFamily: 'Inter, Consolas, sans-serif',
    atsScore: '99%',
    bestFor: 'Software, AI/ML & DevOps Engineers',
    layout: 'single',
    density: 'compact',
  },
  {
    id: 'creative',
    name: 'Creative Studio',
    category: 'Creative',
    description: 'Warm teal-emerald accent banner with modern editorial spacing.',
    accentColor: '#0d9488',
    fontFamily: 'Plus Jakarta Sans, Inter, sans-serif',
    atsScore: '93%',
    bestFor: 'Marketing, Growth & Creative Leads',
    layout: 'banner',
    density: 'balanced',
  },
  {
    id: 'ats',
    name: 'ATS Strict Pure',
    category: 'ATS-Friendly',
    description: 'Zero-decoration, parser-first layout engineered for 100% ATS readability.',
    accentColor: '#000000',
    fontFamily: 'Arial, Helvetica, sans-serif',
    atsScore: '100%',
    bestFor: 'Workday, Greenhouse, Lever & Large Corps',
    layout: 'single',
    density: 'balanced',
  },
  {
    id: 'executive_slate',
    name: 'Executive Slate',
    category: 'Executive',
    description: 'Distinguished slate-gold banner crafted for Director, VP & C-suite roles.',
    accentColor: '#b45309',
    fontFamily: 'Georgia, Inter, serif',
    atsScore: '96%',
    bestFor: 'Leadership, Director & VP Applications',
    layout: 'banner',
    density: 'spacious',
  },
  {
    id: 'two_column',
    name: 'Two-Column Pro',
    category: 'Modern',
    description: 'Clean 2-column layout pairing sidebar skills & credentials with experience.',
    accentColor: '#4f46e5',
    fontFamily: 'Inter, system-ui, sans-serif',
    atsScore: '94%',
    bestFor: 'Full-Stack, Product Design & Solutions Architects',
    layout: 'sidebar',
    density: 'balanced',
  },
  {
    id: 'startup_bold',
    name: 'Startup Impact',
    category: 'Creative',
    description: 'High-contrast violet accent designed to spotlight velocity and metrics.',
    accentColor: '#7c3aed',
    fontFamily: 'Inter, system-ui, sans-serif',
    atsScore: '95%',
    bestFor: 'Founding Engineers, Growth & AI Startups',
    layout: 'single',
    density: 'compact',
  },
  {
    id: 'academic',
    name: 'Academic & Research',
    category: 'Corporate',
    description: 'Structured scholarly CV layout prioritizing publications, research & education.',
    accentColor: '#0f766e',
    fontFamily: 'Georgia, Times New Roman, serif',
    atsScore: '98%',
    bestFor: 'Research Scientists, PhD & ML Research Roles',
    layout: 'centered',
    density: 'spacious',
  },
];

export function isValidBuiltInTemplateId(id: string): boolean {
  return RESUME_TEMPLATES.some((t) => t.id === id);
}

export function isValidTemplateId(id: string, customTemplates: TemplateMetadata[] = []): boolean {
  return isValidBuiltInTemplateId(id) || customTemplates.some((t) => t.id === id);
}

export function getTemplateMeta(id: TemplateId, customTemplates: TemplateMetadata[] = []): TemplateMetadata {
  return (
    customTemplates.find((t) => t.id === id) ||
    RESUME_TEMPLATES.find((t) => t.id === id) ||
    RESUME_TEMPLATES[0]
  );
}

function esc(str: string | undefined): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sectionTitle(content: TailoredResumeContent, key: string, fallback: string): string {
  const custom = content.section_titles?.[key]?.trim();
  return esc(custom || fallback);
}

export function renderResumeHtml(
  content: TailoredResumeContent,
  templateId: TemplateId,
  customMeta?: TemplateMetadata
): string {
  const meta = customMeta || getTemplateMeta(templateId);
  const layout = meta.layout || (templateId === 'two_column' ? 'sidebar' : templateId === 'corporate' || templateId === 'academic' ? 'centered' : templateId === 'creative' || templateId === 'executive_slate' ? 'banner' : 'single');
  const density = meta.density || (templateId === 'technical' || templateId === 'startup_bold' ? 'compact' : templateId === 'minimalist' || templateId === 'executive_slate' ? 'spacious' : 'balanced');

  const sectionGap = density === 'compact' ? '10px' : density === 'spacious' ? '18px' : '14px';
  const baseFontSize = density === 'compact' ? '12.5px' : density === 'spacious' ? '13.5px' : '13px';
  const useSkillPills = templateId === 'modern' || templateId === 'creative' || templateId === 'startup_bold' || Boolean(meta.isCustom);

  const contactItems = [
    content.email ? esc(content.email) : '',
    content.phone ? esc(content.phone) : '',
    content.location ? esc(content.location) : '',
    content.linkedin_url ? `<a href="${esc(content.linkedin_url)}" target="_blank" rel="noopener">LinkedIn</a>` : '',
    content.github_url ? `<a href="${esc(content.github_url)}" target="_blank" rel="noopener">GitHub</a>` : '',
    content.portfolio_url ? `<a href="${esc(content.portfolio_url)}" target="_blank" rel="noopener">Portfolio</a>` : '',
  ].filter(Boolean);

  const isBanner = layout === 'banner';
  const isCentered = layout === 'centered';
  const isSidebar = layout === 'sidebar';
  const isModern = templateId === 'modern' || templateId === 'startup_bold';
  const isTechnical = templateId === 'technical';

  const headerStyle = isBanner
    ? `background: linear-gradient(135deg, ${meta.accentColor}14, ${meta.accentColor}06); border-left: 4px solid ${meta.accentColor}; padding: 16px 20px; border-radius: 6px;`
    : isCentered
      ? `border-bottom: 2px solid ${meta.accentColor}; padding-bottom: 12px; text-align: center;`
      : isModern
        ? `border-top: 4px solid ${meta.accentColor}; padding-top: 14px;`
        : `border-bottom: 1.5px solid #1f2937; padding-bottom: 10px;`;

  const headingCss = `font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: ${meta.accentColor}; border-bottom: 1px solid #e5e7eb; padding-bottom: 3px; margin: 0 0 8px 0;`;

  const summaryHtml = content.summary
    ? `<section style="margin-bottom: ${sectionGap};">
        <h2 style="${headingCss}">${sectionTitle(content, 'summary', 'Professional Summary')}</h2>
        <p style="margin: 0; color: #1f2937;">${esc(content.summary)}</p>
      </section>`
    : '';

  const skillsHtml = content.skills?.length
    ? `<section style="margin-bottom: ${sectionGap};">
        <h2 style="${headingCss}">${sectionTitle(content, 'skills', 'Core Skills')}</h2>
        <div style="display: flex; flex-direction: column; gap: 5px;">
          ${content.skills
            .map(
              (g) => `
            <div>
              <strong style="color: #111827;">${esc(g.category)}:</strong>
              ${
                useSkillPills
                  ? g.items
                      .map(
                        (item) =>
                          `<span style="display:inline-block; background:#f3f4f6; border:1px solid #e5e7eb; border-radius:4px; padding:1px 6px; margin:1px 3px 1px 0; font-size:11.5px;">${esc(item)}</span>`
                      )
                      .join('')
                  : `<span style="color:#374151;">${g.items.map(esc).join(', ')}</span>`
              }
            </div>`
            )
            .join('')}
        </div>
      </section>`
    : '';

  const experienceHtml = content.experience?.length
    ? `<section style="margin-bottom: ${sectionGap};">
        <h2 style="${headingCss}">${sectionTitle(content, 'experience', 'Professional Experience')}</h2>
        ${content.experience
          .map(
            (exp) => `
          <div style="margin-bottom: 10px;">
            <div style="display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 4px;">
              <div>
                <strong style="font-size: 13.5px; color: #111827;">${esc(exp.role)}</strong>
                <span style="color: #4b5563;"> — ${esc(exp.company)}${exp.location ? `, ${esc(exp.location)}` : ''}</span>
              </div>
              <span style="font-size: 11.5px; color: #6b7280; font-weight: 500;">${esc(exp.start_date)} – ${esc(exp.end_date)}</span>
            </div>
            ${
              exp.highlights?.length
                ? `<ul style="margin: 4px 0 0 18px; padding: 0; color: #1f2937;">
                    ${exp.highlights.map((h) => `<li style="margin-bottom: 2px;">${esc(h)}</li>`).join('')}
                  </ul>`
                : ''
            }
          </div>`
          )
          .join('')}
      </section>`
    : '';

  const projectsHtml = content.projects?.length
    ? `<section style="margin-bottom: ${sectionGap};">
        <h2 style="${headingCss}">${sectionTitle(content, 'projects', 'Key Projects')}</h2>
        ${content.projects
          .map(
            (proj) => `
          <div style="margin-bottom: 8px;">
            <div style="display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 4px;">
              <div>
                <strong style="color: #111827;">${esc(proj.title)}</strong>
                ${proj.tags?.length ? `<span style="font-size: 11.5px; color: #6b7280;"> | ${proj.tags.map(esc).join(', ')}</span>` : ''}
              </div>
              ${proj.date_or_tag ? `<span style="font-size: 11.5px; color: #6b7280;">${esc(proj.date_or_tag)}</span>` : ''}
            </div>
            ${
              proj.points?.length
                ? `<ul style="margin: 3px 0 0 18px; padding: 0;">
                    ${proj.points.map((pt) => `<li style="margin-bottom: 2px;">${esc(pt)}</li>`).join('')}
                  </ul>`
                : ''
            }
          </div>`
          )
          .join('')}
      </section>`
    : '';

  const educationHtml = content.education?.length
    ? `<section style="margin-bottom: ${sectionGap};">
        <h2 style="${headingCss}">${sectionTitle(content, 'education', 'Education')}</h2>
        ${content.education
          .map(
            (ed) => `
          <div style="display: flex; justify-content: space-between; margin-bottom: 5px; flex-wrap: wrap; gap: 4px;">
            <div>
              <strong>${esc(ed.degree)}</strong> — ${esc(ed.institution)}${ed.location ? `, ${esc(ed.location)}` : ''}
              ${ed.details ? `<div style="font-size: 11.5px; color: #4b5563;">${esc(ed.details)}</div>` : ''}
            </div>
            <span style="font-size: 11.5px; color: #6b7280;">${esc(ed.start_date)} – ${esc(ed.end_date)}</span>
          </div>`
          )
          .join('')}
      </section>`
    : '';

  const certsHtml = content.certifications?.length
    ? `<section style="margin-bottom: ${sectionGap};">
        <h2 style="${headingCss}">${sectionTitle(content, 'certifications', 'Certifications')}</h2>
        <ul style="margin: 0 0 0 18px; padding: 0;">
          ${content.certifications
            .map(
              (c) =>
                `<li><strong>${esc(c.name)}</strong>${c.issuer ? ` — ${esc(c.issuer)}` : ''}${c.date ? ` (${esc(c.date)})` : ''}</li>`
            )
            .join('')}
        </ul>
      </section>`
    : '';

  const achievementsHtml = content.achievements?.length
    ? `<section style="margin-bottom: ${sectionGap};">
        <h2 style="${headingCss}">${sectionTitle(content, 'achievements', 'Achievements')}</h2>
        <ul style="margin: 0 0 0 18px; padding: 0;">
          ${content.achievements.map((a) => `<li>${esc(a)}</li>`).join('')}
        </ul>
      </section>`
    : '';

  const languagesHtml = content.languages?.length
    ? `<section style="margin-bottom: ${sectionGap};">
        <h2 style="${headingCss}">${sectionTitle(content, 'languages', 'Languages')}</h2>
        <div style="display: flex; flex-wrap: wrap; gap: 10px;">
          ${content.languages.map((l) => `<span><strong>${esc(l.language)}</strong>${l.proficiency ? ` (${esc(l.proficiency)})` : ''}</span>`).join('')}
        </div>
      </section>`
    : '';

  const publicationsHtml = content.publications?.length
    ? `<section style="margin-bottom: ${sectionGap};">
        <h2 style="${headingCss}">${sectionTitle(content, 'publications', 'Publications & Patents')}</h2>
        <ul style="margin: 0 0 0 18px; padding: 0;">
          ${content.publications.map((p) => `<li><strong>${esc(p.title)}</strong>${p.venue ? ` — ${esc(p.venue)}` : ''}${p.date ? ` (${esc(p.date)})` : ''}</li>`).join('')}
        </ul>
      </section>`
    : '';

  const volunteerHtml = content.volunteer?.length
    ? `<section style="margin-bottom: ${sectionGap};">
        <h2 style="${headingCss}">${sectionTitle(content, 'volunteer', 'Volunteer & Leadership')}</h2>
        ${content.volunteer
          .map(
            (v) => `
          <div style="margin-bottom: 6px;">
            <div style="display:flex; justify-content:space-between; flex-wrap:wrap;">
              <div><strong>${esc(v.role)}</strong> — ${esc(v.organization)}</div>
              <span style="font-size:11.5px; color:#6b7280;">${esc(v.start_date)} – ${esc(v.end_date)}</span>
            </div>
            ${v.highlights?.length ? `<ul style="margin:2px 0 0 18px; padding:0;">${v.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
          </div>`
          )
          .join('')}
      </section>`
    : '';

  const awardsHtml = content.awards?.length
    ? `<section style="margin-bottom: ${sectionGap};">
        <h2 style="${headingCss}">${sectionTitle(content, 'awards', 'Honors & Awards')}</h2>
        <ul style="margin: 0 0 0 18px; padding: 0;">
          ${content.awards.map((aw) => `<li><strong>${esc(aw.title)}</strong>${aw.issuer ? ` — ${esc(aw.issuer)}` : ''}${aw.date ? ` (${esc(aw.date)})` : ''}</li>`).join('')}
        </ul>
      </section>`
    : '';

  const bodyContent = isSidebar
    ? `<div class="resume-two-col">
        <div class="resume-col-side">
          ${skillsHtml}
          ${educationHtml}
          ${certsHtml}
          ${languagesHtml}
        </div>
        <div class="resume-col-main">
          ${summaryHtml}
          ${experienceHtml}
          ${projectsHtml}
          ${volunteerHtml}
          ${publicationsHtml}
          ${achievementsHtml}
          ${awardsHtml}
        </div>
      </div>`
    : templateId === 'academic'
      ? `${summaryHtml}${educationHtml}${publicationsHtml}${experienceHtml}${projectsHtml}${skillsHtml}${awardsHtml}${certsHtml}${achievementsHtml}${languagesHtml}${volunteerHtml}`
      : `${summaryHtml}${skillsHtml}${experienceHtml}${projectsHtml}${educationHtml}${certsHtml}${achievementsHtml}${publicationsHtml}${volunteerHtml}${awardsHtml}${languagesHtml}`;

  return `
    <div class="resume-sheet template-${esc(templateId)}" style="font-family: ${meta.fontFamily}; color: #111827; line-height: 1.48; font-size: ${baseFontSize};">
      <header style="${headerStyle}; margin-bottom: 16px;">
        <h1 style="margin: 0; font-size: ${isTechnical ? '22px' : '24px'}; font-weight: 700; color: ${meta.accentColor}; letter-spacing: -0.02em;">
          ${esc(content.full_name || 'Candidate Name')}
        </h1>
        ${
          content.headline
            ? `<div style="font-size: 14px; font-weight: 500; color: #374151; margin-top: 3px;">${esc(content.headline)}</div>`
            : ''
        }
        <div style="font-size: 12px; color: #4b5563; margin-top: 6px; display: flex; flex-wrap: wrap; gap: 8px; ${isCentered ? 'justify-content: center;' : ''}">
          ${contactItems.join(' <span style="color:#9ca3af;">•</span> ')}
        </div>
      </header>
      ${bodyContent}
    </div>
  `;
}
