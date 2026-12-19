import 'server-only';
import roadmapExternalLinksJson from '@/features/code-arena/data/dsa-roadmap/external_links.json';
import {
  pickPrimaryExternalUrl,
  type ExternalPlatformLink,
} from './externalLinks';

const ROADMAP_EXTERNAL_LINKS = roadmapExternalLinksJson as Record<
  string,
  ExternalPlatformLink[]
>;

export function getRoadmapExternalLinksByCode(
  code?: string | null
): ExternalPlatformLink[] {
  if (!code || typeof code !== 'string') return [];
  const trimmed = code.trim().toUpperCase();
  const list = ROADMAP_EXTERNAL_LINKS[trimmed];
  return Array.isArray(list) ? list : [];
}

export function enrichProblemWithExternalLinks<
  T extends Record<string, any> | null | undefined,
>(problem: T): T {
  if (!problem) return problem;

  const existingMeta =
    problem.metadata && typeof problem.metadata === 'object'
      ? problem.metadata
      : {};

  if (
    Array.isArray(existingMeta.external_links) &&
    existingMeta.external_links.length > 0
  ) {
    return problem;
  }

  const code =
    problem.external_problem_id ||
    existingMeta.problem_code ||
    problem.problem_code ||
    null;

  const links = getRoadmapExternalLinksByCode(code);
  if (links.length === 0) return problem;

  const primaryUrl = problem.external_url || pickPrimaryExternalUrl(links);
  return {
    ...problem,
    external_url: primaryUrl || problem.external_url || null,
    metadata: {
      ...existingMeta,
      external_links: links,
    },
  };
}

