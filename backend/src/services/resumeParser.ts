import { badRequest } from '../lib/errors.js';
import { cleanText } from '../lib/sanitize.js';

export const ALLOWED_MIME: Record<string, 'pdf' | 'docx'> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

/** Verify magic bytes — never trust the client-declared mimetype alone. */
export function detectKind(buf: Buffer): 'pdf' | 'docx' | null {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf[0] === 0x50 && buf[1] === 0x4b) return 'docx'; // zip container; mammoth validates the rest
  return null;
}

export async function extractResumeText(buf: Buffer, declaredMime: string): Promise<{ kind: 'pdf' | 'docx'; text: string }> {
  const kind = detectKind(buf);
  if (!kind || ALLOWED_MIME[declaredMime] !== kind) throw badRequest('Only valid PDF or DOCX files are accepted.');
  try {
    if (kind === 'pdf') {
      // Import the inner module: pdf-parse's index.js runs a debug routine on import.
      const pdf = (await import('pdf-parse/lib/pdf-parse.js')).default as (b: Buffer) => Promise<{ text: string }>;
      return { kind, text: cleanText((await pdf(buf)).text) };
    }
    const mammoth = await import('mammoth');
    return { kind, text: cleanText((await mammoth.extractRawText({ buffer: buf })).value) };
  } catch {
    throw badRequest('Could not read the file. If it is a scanned PDF, paste the text manually instead.');
  }
}
