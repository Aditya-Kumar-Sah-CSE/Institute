import React from 'react';

export default function DashboardLoading() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg, 24px)' }} aria-busy="true">
      <div className="dashboard-skeleton-block" style={{ height: '46px', width: '100%', borderRadius: '12px' }} />
      <div className="dashboard-skeleton-block" style={{ height: '280px', width: '100%', borderRadius: '22px' }} />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' }}>
        <div className="dashboard-skeleton-block" style={{ height: '260px', borderRadius: '16px' }} />
        <div className="dashboard-skeleton-block" style={{ height: '260px', borderRadius: '16px' }} />
      </div>
    </div>
  );
}
