/**
 * Release availability for features outside the basic learning platform.
 * Keep the source of truth in code; no remote flag service is required.
 */
export type FeatureStatus = 'ACTIVE' | 'COMING_SOON' | 'DISABLED';

export const PRODUCTION_FEATURE_STATUS = {
  core_learning: 'ACTIVE',
  ai_agent: 'ACTIVE',
  voice_ai: 'COMING_SOON',
  ai_document_processing: 'DISABLED',
  code_execution: 'ACTIVE',
  multiplayer_games: 'ACTIVE',
  competitive_battles: 'ACTIVE',
  advanced_analytics: 'ACTIVE',
  certificate_generation: 'ACTIVE',
  video_processing: 'DISABLED',
  google_drive_integration: 'ACTIVE',
  external_coding_integrations: 'ACTIVE',
} as const satisfies Record<string, FeatureStatus>;

export type ProductionFeature = keyof typeof PRODUCTION_FEATURE_STATUS;

export function getProductionFeatureStatus(feature: ProductionFeature): FeatureStatus {
  return PRODUCTION_FEATURE_STATUS[feature];
}

export function isProductionFeatureAvailable(feature: ProductionFeature): boolean {
  return getProductionFeatureStatus(feature) === 'ACTIVE';
}
