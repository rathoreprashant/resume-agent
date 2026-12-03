/**
 * Fetches and extracts clean Job Description text from a URL,
 * with graceful error handling for bot-protected sites.
 */
export async function fetchJobDescriptionFromUrl(url: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Invalid job URL provided.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http and https URLs are supported.');
  }

  const res = await fetch(parsed.toString(), {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    redirect: 'follow',
  });

  if (res.status === 401 || res.status === 403 || res.status === 429 || res.status === 999) {
    throw new Error(
      `BLOCKED_URL: Website blocked automated fetch (HTTP ${res.status}). Please copy and paste the job description text directly.`
    );
  }

  if (!res.ok) {
    throw new Error(`Failed to fetch job URL (HTTP ${res.status}).`);
  }

  const html = await res.text();
  if (!html || html.length < 300) {
    throw new Error(
      'BLOCKED_URL: Page returned minimal content (likely requires login or JS). Please paste the job description text directly.'
    );
  }

  const cleaned = stripHtmlToText(html);
  if (cleaned.length < 150) {
    throw new Error(
      'BLOCKED_URL: Could not extract readable job description from this page. Please paste the JD text directly.'
    );
  }

  return cleaned.slice(0, 15000);
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}
