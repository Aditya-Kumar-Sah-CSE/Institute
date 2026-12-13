import React from 'react';
import {
  DashboardActivityHubSkeleton,
  DashboardCardSkeleton,
} from './components/DashboardAsyncCards';

export default function DashboardLoading() {
  return (
    <div className="dashboard-main-container" aria-busy="true" aria-label="Loading dashboard">
      <DashboardActivityHubSkeleton />
      <div className="dashboard-stats-grid dashboard-stats-grid--vertical">
        <DashboardCardSkeleton />
        <DashboardCardSkeleton />
        <DashboardCardSkeleton />
        <DashboardCardSkeleton />
      </div>
    </div>
  );
}
