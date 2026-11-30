import { z } from 'zod';
import { cleanText, plainLine } from '../lib/sanitize.js';

/** Single-line plain text (HTML stripped, control chars removed). */
export const line = (max = 200) =>
  z.string().max(max * 4).transform(plainLine).pipe(z.string().max(max));

/** Multi-line text; control characters removed. */
export const text = (max = 20_000) => z.string().max(max * 2).transform(cleanText).pipe(z.string().max(max));

/** Array of de-duplicated, trimmed single-line strings. */
export const tagList = (maxItems = 50, maxLen = 80) =>
  z
    .array(line(maxLen))
    .max(maxItems)
    .transform((a) => [...new Set(a.filter(Boolean))]);

export const optInt = (min: number, max: number) => z.number().int().min(min).max(max).nullable().optional();

export const workModes = z.array(z.enum(['REMOTE', 'HYBRID', 'ONSITE']));
export const employmentTypes = z.array(z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP', 'FREELANCE']));
export const jobStatus = z.enum(['DISCOVERED', 'SHORTLISTED', 'APPLIED', 'INTERVIEW', 'OFFER', 'REJECTED']);

export const email = z.string().email().max(200).or(z.literal(''));
