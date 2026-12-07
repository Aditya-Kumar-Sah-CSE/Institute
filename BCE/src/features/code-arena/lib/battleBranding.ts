const BRANDING_TAG_REGEX = /\s*<!--BCE_BRANDING:([\s\S]*?)-->\s*/g;
const CONFIG_TAG_REGEX = /\s*<!--BCE_BATTLE_CONFIG:([\s\S]*?)-->\s*/g;

export interface BattleBrandingMetadata {
  organizer_name?: string | null;
  organizer_logo?: string | null;
  instructor_name?: string | null;
  instructor_designation?: string | null;
  instructor_signature?: string | null;
}

const BRANDING_META_KEYS: (keyof BattleBrandingMetadata)[] = [
  'organizer_name',
  'organizer_logo',
  'instructor_name',
  'instructor_designation',
  'instructor_signature',
];

export function stripBattleBrandingFromDescription(description?: string | null): string {
  if (!description || typeof description !== 'string') return '';
  return description
    .replace(BRANDING_TAG_REGEX, '')
    .replace(CONFIG_TAG_REGEX, '')
    .trim();
}

export function extractBattleBrandingMetadata(description?: string | null): BattleBrandingMetadata {
  if (!description || typeof description !== 'string') return {};
  const matches = Array.from(description.matchAll(BRANDING_TAG_REGEX));
  const last = matches[matches.length - 1];
  if (!last?.[1]) return {};
  try {
    const parsed = JSON.parse(last[1]);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function encodeBattleBrandingDescription(
  description: string | null | undefined,
  sourcePayload: Record<string, any>,
  extraKeysToPersist?: string[]
): string | null {
  const cleanVisible = typeof description === 'string' ? description.replace(BRANDING_TAG_REGEX, '').trim() : '';
  const keys =
    extraKeysToPersist && extraKeysToPersist.length > 0
      ? (extraKeysToPersist.filter((k) =>
          (BRANDING_META_KEYS as string[]).includes(k)
        ) as (keyof BattleBrandingMetadata)[])
      : BRANDING_META_KEYS;

  const meta: BattleBrandingMetadata = {};
  for (const key of keys) {
    const val = sourcePayload[key];
    if (typeof val === 'string' && val.trim()) {
      meta[key] = val.trim();
    }
  }

  if (Object.keys(meta).length === 0) {
    return cleanVisible || null;
  }

  const tag = `<!--BCE_BRANDING:${JSON.stringify(meta)}-->`;
  return cleanVisible ? `${cleanVisible}\n\n${tag}` : tag;
}

export function hydrateBattleBranding<T extends Record<string, any>>(battle: T): T {
  if (!battle || typeof battle !== 'object') return battle;
  const meta = extractBattleBrandingMetadata(battle.description);
  const cleanDescription = stripBattleBrandingFromDescription(battle.description);

  const hydrated: Record<string, any> = {
    ...battle,
    description: cleanDescription || null,
  };

  for (const key of BRANDING_META_KEYS) {
    if ((hydrated[key] === undefined || hydrated[key] === null || hydrated[key] === '') && meta[key]) {
      hydrated[key] = meta[key];
    }
  }

  return hydrated as T;
}

export function formatRoleLabel(role?: string | null): string {
  const normalized = String(role || '').trim().toLowerCase();
  if (normalized === 'super_admin' || normalized === 'superadmin') return 'Platform Administrator';
  if (normalized === 'admin') return 'Institute Administrator';
  if (normalized === 'developer') return 'Lead Platform Developer';
  if (normalized === 'instructor' || normalized === 'faculty') return 'Faculty Coordinator';
  return 'Battle Organizer';
}

export function resolveBattleSignatoryDefaults(
  rawBattle: any,
  creatorProfile?: { name?: string | null; full_name?: string | null; role?: string | null } | null
) {
  const battle = hydrateBattleBranding(rawBattle || {});
  const creatorName = creatorProfile?.full_name || creatorProfile?.name || battle?.profiles?.full_name || battle?.profiles?.name || null;

  const organizerName = battle?.organizer_name || creatorName || 'Debuggerzz Code Arena';
  const organizerLogo = battle?.organizer_logo || null;
  const instructorName = battle?.instructor_name || creatorName || 'Aditya Kumar Sah';

  let instructorDesignation = battle?.instructor_designation || null;
  if (!instructorDesignation) {
    instructorDesignation =
      instructorName === 'Aditya Kumar Sah'
        ? 'The Developer & The Coder'
        : formatRoleLabel(creatorProfile?.role);
  }

  const instructorSignature = battle?.instructor_signature || null;

  return {
    organizerName,
    organizerLogo,
    instructorName,
    instructorDesignation,
    instructorSignature,
  };
}

export function normalizeCertificateImageHref(rawSrc?: string | null): string | null {
  if (!rawSrc || typeof rawSrc !== 'string') return null;
  const trimmed = rawSrc.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('<svg')) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

