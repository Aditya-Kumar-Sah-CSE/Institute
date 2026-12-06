import { NextResponse } from 'next/server';
import {
  getProductionFeatureStatus,
  type ProductionFeature,
} from '@/lib/production-feature-status';

export function unavailableFeatureResponse(feature: ProductionFeature) {
  const state = getProductionFeatureStatus(feature);
  if (state === 'ACTIVE') return null;
  return NextResponse.json(
    {
      success: false,
      errorCode: state === 'COMING_SOON' ? 'FEATURE_COMING_SOON' : 'FEATURE_UNAVAILABLE',
      message: state === 'COMING_SOON' ? 'This feature is coming soon.' : 'This feature is currently unavailable.',
    },
    { status: state === 'COMING_SOON' ? 503 : 404 },
  );
}
