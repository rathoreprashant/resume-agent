import { unzipSync } from 'fflate';
import { extractText, getDocumentProxy } from 'unpdf';

const decoder = new TextDecoder('utf-8');

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

/**
 * Extract readable text from a DOCX file (ZIP containing word/document.xml)
 * purely in memory without native binaries.
 */
export function extractTextFromDocx(buffer: ArrayBuffer): string {
  const files = unzipSync(new Uint8Array(buffer));
  const targetNames = ['word/document.xml', 'word/header1.xml', 'word/footer1.xml'];
  const chunks: string[] = [];

  for (const name of targetNames) {
    const fileBytes = files[name];
    if (!fileBytes) continue;
    const xml = decoder.decode(fileBytes);
    // Preserve paragraph & line breaks
    const withBreaks = xml
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:br[^>]*\/>/g, '\n')
      .replace(/<w:tab[^>]*\/>/g, '  ')
      .replace(/<[^>]+>/g, '');
    chunks.push(decodeXmlEntities(withBreaks));
  }

  return normalizeExtractedText(chunks.join('\n'));
}

/**
 * Extract readable text from a PDF file using unpdf (serverless-ready PDF.js).
 */
export async function extractTextFromPdf(buffer: ArrayBuffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: true });
  return normalizeExtractedText(text || '');
}

export function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n|\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

export async function extractCvText(fileName: string, mimeType: string, buffer: ArrayBuffer): Promise<string> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.docx') || mimeType.includes('wordprocessingml')) {
    return extractTextFromDocx(buffer);
  }
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') {
    return extractTextFromPdf(buffer);
  }
  if (lower.endsWith('.txt') || lower.endsWith('.md') || mimeType.startsWith('text/')) {
    return normalizeExtractedText(decoder.decode(new Uint8Array(buffer)));
  }
  throw new Error('Unsupported file format. Please upload a PDF, DOCX, or TXT file.');
}
