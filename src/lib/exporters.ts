import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { TailoredResumeContent, TemplateId, TemplateMetadata } from '../types';
import { getTemplateMeta } from './templates';

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r || 0, g || 0, b || 0];
}

function sanitizePdfText(text: string): string {
  return text
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\u2022\n]/g, ' ');
}

function wrapText(text: string, maxChars: number): string[] {
  const words = sanitizePdfText(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function getSectionLabel(content: TailoredResumeContent, key: string, fallback: string): string {
  return content.section_titles?.[key]?.trim() || fallback;
}

/**
 * Generates a template-aware, multi-page PDF that mirrors the resume preview.
 */
export async function exportResumeToPdf(
  content: TailoredResumeContent,
  templateId: TemplateId,
  customMeta?: TemplateMetadata
): Promise<Uint8Array> {
  const meta = customMeta || getTemplateMeta(templateId);
  const layout = meta.layout || (
    templateId === 'two_column' ? 'sidebar'
      : templateId === 'corporate' || templateId === 'academic' ? 'centered'
        : templateId === 'creative' || templateId === 'executive_slate' ? 'banner'
          : 'single'
  );
  const density = meta.density || (
    templateId === 'technical' || templateId === 'startup_bold' ? 'compact'
      : templateId === 'minimalist' || templateId === 'executive_slate' || templateId === 'academic' ? 'spacious'
        : 'balanced'
  );

  const [ar, ag, ab] = hexToRgbTuple(meta.accentColor);
  const accent = rgb(ar, ag, ab);
  const dark = rgb(0.07, 0.11, 0.16);
  const muted = rgb(0.29, 0.33, 0.39);
  const pale = rgb(0.42, 0.45, 0.50);
  const rule = rgb(0.78, 0.80, 0.84);
  const soft = rgb(0.96, 0.97, 0.98);

  const pdfDoc = await PDFDocument.create();
  const fontDescription = `${meta.fontFamily} ${templateId}`.toLowerCase();
  const isSerif = templateId === 'corporate' || templateId === 'academic' ||
    templateId === 'executive_slate' || fontDescription.includes('serif') || fontDescription.includes('times') || fontDescription.includes('georgia');
  const fontRegular = await pdfDoc.embedFont(isSerif ? StandardFonts.TimesRoman : StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(isSerif ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = density === 'compact' ? 36 : density === 'spacious' ? 48 : 42;
  const contentWidth = pageWidth - margin * 2;
  const bodySize = density === 'compact' ? 9 : density === 'spacious' ? 10.5 : 9.8;
  const sectionGap = density === 'compact' ? 9 : density === 'spacious' ? 16 : 12;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);

  const addPage = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    return pageHeight - margin;
  };

  const measuredWrap = (text: string, font: typeof fontRegular, size: number, width: number): string[] => {
    const clean = sanitizePdfText(text).replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const words = clean.split(' ');
    const lines: string[] = [];
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= width) {
        line = candidate;
      } else {
        if (line) lines.push(line);
        if (font.widthOfTextAtSize(word, size) <= width) {
          line = word;
        } else {
          let fragment = '';
          for (const char of word) {
            const next = fragment + char;
            if (font.widthOfTextAtSize(next, size) <= width) fragment = next;
            else {
              if (fragment) lines.push(fragment);
              fragment = char;
            }
          }
          line = fragment;
        }
      }
    }
    if (line) lines.push(line);
    return lines;
  };

  type YCursor = { value: number };

  const ensure = (cursor: YCursor, needed: number) => {
    if (cursor.value - needed < margin) cursor.value = addPage();
  };

  const drawWrapped = (
    cursor: YCursor,
    text: string,
    x: number,
    width: number,
    size = bodySize,
    font = fontRegular,
    color = dark,
    indent = 0,
    lineGap = 2.8
  ) => {
    const lines = measuredWrap(text, font, size, width - indent);
    for (const line of lines) {
      ensure(cursor, size + lineGap);
      page.drawText(line, { x: x + indent, y: cursor.value, size, font, color });
      cursor.value -= size + lineGap;
    }
  };

  const sectionTitle = (key: string, fallback: string) =>
    getSectionLabel(content, key, fallback).toUpperCase();

  const drawSectionHeading = (cursor: YCursor, title: string, x: number, width: number) => {
    ensure(cursor, 24);
    cursor.value -= density === 'compact' ? 3 : 5;
    page.drawText(sanitizePdfText(title), {
      x,
      y: cursor.value,
      size: 9.5,
      font: fontBold,
      color: accent,
    });
    cursor.value -= 5;
    page.drawLine({ start: { x, y: cursor.value }, end: { x: x + width, y: cursor.value }, thickness: 0.55, color: rule });
    cursor.value -= 9;
  };

  const drawBulletList = (cursor: YCursor, items: string[] | undefined, x: number, width: number, size = bodySize) => {
    for (const item of (items || [])) {
      ensure(cursor, size + 5);
      page.drawEllipse({ x: x + 3, y: cursor.value + 3.2, xScale: 1.35, yScale: 1.35, color: accent });
      drawWrapped(cursor, item, x + 10, width - 10, size, fontRegular, dark, 0, 2.4);
      cursor.value -= 1;
    }
  };

  const isCentered = layout === 'centered';
  const isBanner = layout === 'banner';
  const isSidebar = layout === 'sidebar';

  // Header
  let headerY = pageHeight - margin;
  if (isBanner) {
    page.drawRectangle({ x: margin - 8, y: headerY - 58, width: contentWidth + 16, height: 68, color: soft });
    page.drawRectangle({ x: margin - 8, y: headerY - 58, width: 4, height: 68, color: accent });
  }

  const name = sanitizePdfText(content.full_name || 'Candidate');
  const nameSize = templateId === 'technical' ? 21 : density === 'spacious' ? 20 : 22;
  const nameWidth = fontBold.widthOfTextAtSize(name, nameSize);
  const nameX = isCentered ? margin + (contentWidth - nameWidth) / 2 : margin;
  page.drawText(name, { x: nameX, y: headerY - 3, size: nameSize, font: fontBold, color: accent });
  headerY -= nameSize + 7;

  if (content.headline) {
    const headline = sanitizePdfText(content.headline);
    const headlineWidth = fontBold.widthOfTextAtSize(headline, 11.5);
    const headlineX = isCentered ? margin + (contentWidth - headlineWidth) / 2 : margin;
    page.drawText(headline, { x: headlineX, y: headerY, size: 11.5, font: fontBold, color: muted });
    headerY -= 16;
  }

  const contactItems = [content.email, content.phone, content.location, content.linkedin_url, content.github_url, content.portfolio_url].filter(Boolean) as string[];
  if (contactItems.length) {
    const contact = sanitizePdfText(contactItems.join('  •  '));
    const contactSize = 8.5;
    if (isCentered) {
      const lines = measuredWrap(contact, fontRegular, contactSize, contentWidth);
      for (const line of lines) {
        page.drawText(line, { x: margin + (contentWidth - fontRegular.widthOfTextAtSize(line, contactSize)) / 2, y: headerY, size: contactSize, font: fontRegular, color: muted });
        headerY -= contactSize + 2;
      }
    } else {
      const lines = measuredWrap(contact, fontRegular, contactSize, contentWidth);
      for (const line of lines) {
        page.drawText(line, { x: margin, y: headerY, size: contactSize, font: fontRegular, color: muted });
        headerY -= contactSize + 2;
      }
    }
  }

  // Header divider based on template preview
  headerY -= 8;
  page.drawLine({
    start: { x: margin, y: headerY },
    end: { x: margin + contentWidth, y: headerY },
    thickness: 0.55,
    color: rule,
  });
  headerY -= 10;

  const leftX = margin;
  const sidebarWidth = 176;
  const mainX = margin + sidebarWidth + 18;
  const mainWidth = contentWidth - sidebarWidth - 18;

  const summary = (cursor: YCursor, x: number, width: number) => {
    if (!content.summary) return;
    drawSectionHeading(cursor, sectionTitle('summary', 'Professional Summary'), x, width);
    drawWrapped(cursor, content.summary, x, width, bodySize, fontRegular, dark, 0, 2.8);
    cursor.value -= sectionGap;
  };
  const skills = (cursor: YCursor, x: number, width: number) => {
    if (!content.skills?.length) return;
    drawSectionHeading(cursor, sectionTitle('skills', 'Core Skills'), x, width);
    for (const group of content.skills) {
      drawWrapped(cursor, `${group.category}:`, x, width, bodySize, fontBold, dark, 0, 2.2);
      drawWrapped(cursor, group.items.join(', '), x, width, bodySize - (isSidebar ? 0.3 : 0), fontRegular, muted, isSidebar ? 0 : 0, 2.4);
    }
    cursor.value -= sectionGap;
  };
  const experience = (cursor: YCursor, x: number, width: number) => {
    if (!content.experience?.length) return;
    drawSectionHeading(cursor, sectionTitle('experience', 'Professional Experience'), x, width);
    for (const exp of content.experience) {
      ensure(cursor, 26);
      const roleWidth = fontBold.widthOfTextAtSize(sanitizePdfText(exp.role), bodySize + 0.8);
      page.drawText(sanitizePdfText(exp.role), { x, y: cursor.value, size: bodySize + 0.8, font: fontBold, color: dark });
      const dates = sanitizePdfText(`${exp.start_date} - ${exp.end_date}`);
      const dateWidth = fontRegular.widthOfTextAtSize(dates, 8.5);
      page.drawText(dates, { x: x + width - dateWidth, y: cursor.value, size: 8.5, font: fontRegular, color: pale });
      cursor.value -= bodySize + 4;

      const company = sanitizePdfText(`${exp.company}${exp.location ? `, ${exp.location}` : ''}`);
      drawWrapped(cursor, company, x, width, bodySize - 0.2, fontRegular, muted, 0, 2.5);
      drawBulletList(cursor, exp.highlights, x, width);
      cursor.value -= 5;
    }
    cursor.value -= sectionGap;
  };
  const projects = (cursor: YCursor, x: number, width: number) => {
    if (!content.projects?.length) return;
    drawSectionHeading(cursor, sectionTitle('projects', 'Key Projects'), x, width);
    for (const proj of content.projects) {
      ensure(cursor, 22);
      const title = sanitizePdfText(`${proj.title}${proj.tags?.length ? ` | ${proj.tags.join(', ')}` : ''}`);
      drawWrapped(cursor, title, x, width, bodySize, fontBold, dark, 0, 2.4);
      drawBulletList(cursor, proj.points, x, width);
      cursor.value -= 4;
    }
    cursor.value -= sectionGap;
  };
  const education = (cursor: YCursor, x: number, width: number) => {
    if (!content.education?.length) return;
    drawSectionHeading(cursor, sectionTitle('education', 'Education'), x, width);
    for (const ed of content.education) {
      const line = `${ed.degree} - ${ed.institution}${ed.location ? `, ${ed.location}` : ''} (${ed.start_date} - ${ed.end_date})`;
      drawWrapped(cursor, line, x, width, bodySize - (isSidebar ? 0.2 : 0), fontRegular, dark, 0, 2.5);
      if (ed.details) drawWrapped(cursor, ed.details, x, width, bodySize - 1, fontRegular, muted, 0, 2.4);
      cursor.value -= 3;
    }
    cursor.value -= sectionGap;
  };
  const certifications = (cursor: YCursor, x: number, width: number) => {
    if (!content.certifications?.length) return;
    drawSectionHeading(cursor, sectionTitle('certifications', 'Certifications'), x, width);
    const items = content.certifications.map((c) => `${c.name}${c.issuer ? ` - ${c.issuer}` : ''}${c.date ? ` (${c.date})` : ''}`);
    drawBulletList(cursor, items, x, width);
    cursor.value -= sectionGap;
  };
  const achievements = (cursor: YCursor, x: number, width: number) => {
    if (!content.achievements?.length) return;
    drawSectionHeading(cursor, sectionTitle('achievements', 'Achievements'), x, width);
    drawBulletList(cursor, content.achievements, x, width);
    cursor.value -= sectionGap;
  };
  const publications = (cursor: YCursor, x: number, width: number) => {
    if (!content.publications?.length) return;
    drawSectionHeading(cursor, sectionTitle('publications', 'Publications & Patents'), x, width);
    const items = content.publications.map((p) => `${p.title}${p.venue ? ` - ${p.venue}` : ''}${p.date ? ` (${p.date})` : ''}`);
    drawBulletList(cursor, items, x, width);
    cursor.value -= sectionGap;
  };
  const volunteer = (cursor: YCursor, x: number, width: number) => {
    if (!content.volunteer?.length) return;
    drawSectionHeading(cursor, sectionTitle('volunteer', 'Volunteer & Leadership'), x, width);
    for (const v of content.volunteer) {
      drawWrapped(cursor, `${v.role} - ${v.organization} (${v.start_date} - ${v.end_date})`, x, width, bodySize, fontBold, dark, 0, 2.4);
      drawBulletList(cursor, v.highlights, x, width);
    }
    cursor.value -= sectionGap;
  };
  const awards = (cursor: YCursor, x: number, width: number) => {
    if (!content.awards?.length) return;
    drawSectionHeading(cursor, sectionTitle('awards', 'Honors & Awards'), x, width);
    const items = content.awards.map((a) => `${a.title}${a.issuer ? ` - ${a.issuer}` : ''}${a.date ? ` (${a.date})` : ''}`);
    drawBulletList(cursor, items, x, width);
    cursor.value -= sectionGap;
  };
  const languages = (cursor: YCursor, x: number, width: number) => {
    if (!content.languages?.length) return;
    drawSectionHeading(cursor, sectionTitle('languages', 'Languages'), x, width);
    drawWrapped(cursor, content.languages.map((l) => `${l.language}${l.proficiency ? ` (${l.proficiency})` : ''}`).join(' | '), x, width, bodySize, fontRegular, dark, 0, 2.5);
    cursor.value -= sectionGap;
  };

  if (isSidebar) {
    const sideCursor: YCursor = { value: headerY };
    const mainCursor: YCursor = { value: headerY };
    skills(sideCursor, leftX, sidebarWidth);
    education(sideCursor, leftX, sidebarWidth);
    certifications(sideCursor, leftX, sidebarWidth);
    languages(sideCursor, leftX, sidebarWidth);

    summary(mainCursor, mainX, mainWidth);
    experience(mainCursor, mainX, mainWidth);
    projects(mainCursor, mainX, mainWidth);
    volunteer(mainCursor, mainX, mainWidth);
    publications(mainCursor, mainX, mainWidth);
    achievements(mainCursor, mainX, mainWidth);
    awards(mainCursor, mainX, mainWidth);
  } else if (templateId === 'academic') {
    const cursor: YCursor = { value: headerY };
    summary(cursor, leftX, contentWidth);
    education(cursor, leftX, contentWidth);
    publications(cursor, leftX, contentWidth);
    experience(cursor, leftX, contentWidth);
    projects(cursor, leftX, contentWidth);
    skills(cursor, leftX, contentWidth);
    awards(cursor, leftX, contentWidth);
    certifications(cursor, leftX, contentWidth);
    achievements(cursor, leftX, contentWidth);
    languages(cursor, leftX, contentWidth);
    volunteer(cursor, leftX, contentWidth);
  } else {
    const cursor: YCursor = { value: headerY };
    summary(cursor, leftX, contentWidth);
    skills(cursor, leftX, contentWidth);
    experience(cursor, leftX, contentWidth);
    projects(cursor, leftX, contentWidth);
    education(cursor, leftX, contentWidth);
    certifications(cursor, leftX, contentWidth);
    achievements(cursor, leftX, contentWidth);
    publications(cursor, leftX, contentWidth);
    volunteer(cursor, leftX, contentWidth);
    awards(cursor, leftX, contentWidth);
    languages(cursor, leftX, contentWidth);
  }

  return pdfDoc.save();
}

/**
 * Generates a styled .docx Word document directly in Cloudflare Workers.
 */
export async function exportResumeToDocx(
  content: TailoredResumeContent,
  templateId: TemplateId,
  customMeta?: TemplateMetadata
): Promise<Uint8Array> {
  const meta = customMeta || getTemplateMeta(templateId);
  const accentHex = meta.accentColor.replace('#', '');
  const isCentered = meta.layout === 'centered' || templateId === 'corporate' || templateId === 'academic';

  const sectionTitle = (title: string) =>
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 180, after: 80 },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D1D5DB' },
      },
      children: [
        new TextRun({
          text: title.toUpperCase(),
          bold: true,
          size: 21,
          color: accentHex,
        }),
      ],
    });

  const children: Paragraph[] = [
    new Paragraph({
      alignment: isCentered ? AlignmentType.CENTER : AlignmentType.LEFT,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: content.full_name || 'Candidate',
          bold: true,
          size: 36,
          color: accentHex,
        }),
      ],
    }),
  ];

  if (content.headline) {
    children.push(
      new Paragraph({
        alignment: isCentered ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { after: 60 },
        children: [new TextRun({ text: content.headline, size: 22, color: '374151', bold: true })],
      })
    );
  }

  const contact = [
    content.email,
    content.phone,
    content.location,
    content.linkedin_url,
    content.github_url,
    content.portfolio_url,
  ]
    .filter(Boolean)
    .join('  •  ');
  if (contact) {
    children.push(
      new Paragraph({
        alignment: isCentered ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { after: 140 },
        children: [new TextRun({ text: contact, size: 18, color: '4B5563' })],
      })
    );
  }

  if (content.summary) {
    children.push(sectionTitle(getSectionLabel(content, 'summary', 'Professional Summary')));
    children.push(new Paragraph({ children: [new TextRun({ text: content.summary, size: 20 })] }));
  }

  if (content.skills?.length) {
    children.push(sectionTitle(getSectionLabel(content, 'skills', 'Core Skills')));
    for (const group of content.skills) {
      children.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [
            new TextRun({ text: `${group.category}: `, bold: true, size: 20 }),
            new TextRun({ text: group.items.join(', '), size: 20 }),
          ],
        })
      );
    }
  }

  if (content.experience?.length) {
    children.push(sectionTitle(getSectionLabel(content, 'experience', 'Professional Experience')));
    for (const exp of content.experience) {
      children.push(
        new Paragraph({
          spacing: { before: 100, after: 40 },
          children: [
            new TextRun({ text: exp.role, bold: true, size: 21 }),
            new TextRun({ text: ` — ${exp.company}${exp.location ? `, ${exp.location}` : ''}`, size: 20 }),
            new TextRun({ text: `   (${exp.start_date} – ${exp.end_date})`, size: 18, color: '6B7280' }),
          ],
        })
      );
      for (const h of exp.highlights || []) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            children: [new TextRun({ text: h, size: 20 })],
          })
        );
      }
    }
  }

  if (content.projects?.length) {
    children.push(sectionTitle(getSectionLabel(content, 'projects', 'Key Projects')));
    for (const proj of content.projects) {
      children.push(
        new Paragraph({
          spacing: { before: 80, after: 30 },
          children: [
            new TextRun({ text: proj.title, bold: true, size: 20 }),
            ...(proj.tags?.length ? [new TextRun({ text: ` | ${proj.tags.join(', ')}`, size: 18, color: '6B7280' })] : []),
          ],
        })
      );
      for (const pt of proj.points || []) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            children: [new TextRun({ text: pt, size: 20 })],
          })
        );
      }
    }
  }

  if (content.education?.length) {
    children.push(sectionTitle(getSectionLabel(content, 'education', 'Education')));
    for (const ed of content.education) {
      children.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [
            new TextRun({ text: ed.degree, bold: true, size: 20 }),
            new TextRun({
              text: ` — ${ed.institution}${ed.location ? `, ${ed.location}` : ''} (${ed.start_date} – ${ed.end_date})`,
              size: 20,
            }),
          ],
        })
      );
    }
  }

  if (content.certifications?.length) {
    children.push(sectionTitle(getSectionLabel(content, 'certifications', 'Certifications')));
    for (const c of content.certifications) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          children: [
            new TextRun({ text: c.name, bold: true, size: 20 }),
            new TextRun({ text: `${c.issuer ? ` — ${c.issuer}` : ''}${c.date ? ` (${c.date})` : ''}`, size: 20 }),
          ],
        })
      );
    }
  }

  if (content.achievements?.length) {
    children.push(sectionTitle(getSectionLabel(content, 'achievements', 'Achievements')));
    for (const a of content.achievements) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          children: [new TextRun({ text: a, size: 20 })],
        })
      );
    }
  }

  if (content.publications?.length) {
    children.push(sectionTitle(getSectionLabel(content, 'publications', 'Publications & Patents')));
    for (const pub of content.publications) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          children: [
            new TextRun({ text: pub.title, bold: true, size: 20 }),
            new TextRun({ text: `${pub.venue ? ` — ${pub.venue}` : ''}${pub.date ? ` (${pub.date})` : ''}`, size: 20 }),
          ],
        })
      );
    }
  }

  if (content.volunteer?.length) {
    children.push(sectionTitle(getSectionLabel(content, 'volunteer', 'Volunteer & Leadership')));
    for (const v of content.volunteer) {
      children.push(
        new Paragraph({
          spacing: { before: 80, after: 30 },
          children: [
            new TextRun({ text: v.role, bold: true, size: 20 }),
            new TextRun({ text: ` — ${v.organization} (${v.start_date} – ${v.end_date})`, size: 20 }),
          ],
        })
      );
      for (const h of v.highlights || []) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            children: [new TextRun({ text: h, size: 20 })],
          })
        );
      }
    }
  }

  if (content.awards?.length) {
    children.push(sectionTitle(getSectionLabel(content, 'awards', 'Honors & Awards')));
    for (const aw of content.awards) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          children: [
            new TextRun({ text: aw.title, bold: true, size: 20 }),
            new TextRun({ text: `${aw.issuer ? ` — ${aw.issuer}` : ''}${aw.date ? ` (${aw.date})` : ''}`, size: 20 }),
          ],
        })
      );
    }
  }

  if (content.languages?.length) {
    children.push(sectionTitle(getSectionLabel(content, 'languages', 'Languages')));
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: content.languages.map((l) => `${l.language}${l.proficiency ? ` (${l.proficiency})` : ''}`).join('  •  '),
            size: 20,
          }),
        ],
      })
    );
  }

  const doc = new Document({
    sections: [{ properties: {}, children }],
  });

  const blob = await Packer.toBlob(doc);
  return new Uint8Array(await blob.arrayBuffer());
}
