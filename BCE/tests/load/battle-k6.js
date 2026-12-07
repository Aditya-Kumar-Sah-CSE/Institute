/**
 * Grafana k6 Load Test for Coding Battle Endpoints (50 - 100 Concurrent Users)
 *
 * Usage:
 *   k6 run tests/load/battle-k6.js \
 *     -e BASE_URL=http://localhost:3000 \
 *     -e BATTLE_IDS=battle-id-1,battle-id-2 \
 *     -e AUTH_COOKIE="sb-access-token=..." \
 *     -e TARGET_VUS=100
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const TARGET_VUS = Number(__ENV.TARGET_VUS || 100);
const HALF_VUS = Math.max(10, Math.floor(TARGET_VUS / 2));
const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const BATTLE_IDS = (__ENV.BATTLE_IDS || 'sample-battle-1,sample-battle-2')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const AUTH_COOKIE = __ENV.AUTH_COOKIE || '';
const PROBLEM_ID = __ENV.PROBLEM_ID || '';

const serverErrorRate = new Rate('server_5xx_errors');
const routeDuration = new Trend('battle_route_duration_ms');

export const options = {
  scenarios: {
    concurrent_50_to_100_users: {
      executor: 'ramping-vus',
      startVUs: 10,
      stages: [
        { duration: '5s', target: HALF_VUS },
        { duration: '10s', target: TARGET_VUS },
        { duration: '5s', target: 0 },
      ],
      gracefulRampDown: '3s',
    },
  },
  thresholds: {
    server_5xx_errors: ['rate<0.01'],
    http_req_duration: ['p(95)<2000'],
  },
};

export default function () {
  const battleId = BATTLE_IDS[__VU % BATTLE_IDS.length];
  const params = AUTH_COOKIE
    ? { headers: { Cookie: AUTH_COOKIE, 'Content-Type': 'application/json' } }
    : { headers: { 'Content-Type': 'application/json' } };

  // 1. Health & availability probe
  const healthRes = http.get(`${BASE_URL}/api/health`);
  serverErrorRate.add(healthRes.status >= 500);
  routeDuration.add(healthRes.timings.duration);
  check(healthRes, {
    'health 2xx/3xx': (r) => r.status >= 200 && r.status < 400,
  });

  // 2. Lightweight battle timer & status heartbeat (?light=1)
  const lightRes = http.get(`${BASE_URL}/api/coding/battles/${battleId}?light=1`, params);
  serverErrorRate.add(lightRes.status >= 500);
  routeDuration.add(lightRes.timings.duration);
  check(lightRes, {
    'battle light poll no 5xx': (r) => r.status < 500,
  });

  // 3. Leaderboard paginated read (20/page) — verifies clean 403/200 without 5xx under load
  const page = ((__ITER + __VU) % 5) + 1;
  const lbRes = http.get(
    `${BASE_URL}/api/coding/battles/${battleId}/leaderboard?page=${page}&pageSize=20`,
    params
  );
  serverErrorRate.add(lbRes.status >= 500);
  routeDuration.add(lbRes.timings.duration);
  check(lbRes, {
    'leaderboard no 5xx': (r) => r.status < 500,
  });

  // 3b. Certificate & Host Dashboard authorization gates must reject unauthorized callers without 5xx
  const hostRes = http.get(`${BASE_URL}/api/coding/battles/${battleId}/host-dashboard?page=${page}&pageSize=20`, params);
  serverErrorRate.add(hostRes.status >= 500);
  routeDuration.add(hostRes.timings.duration);
  check(hostRes, {
    'host dashboard guarded no 5xx': (r) => r.status === 401 || r.status === 403 || r.status === 200,
  });

  const certRes = http.get(`${BASE_URL}/api/coding/battles/${battleId}/certificate`, params);
  serverErrorRate.add(certRes.status >= 500);
  routeDuration.add(certRes.timings.duration);
  check(certRes, {
    'certificate gated no 5xx': (r) => r.status === 401 || r.status === 403 || r.status === 200 || r.status === 404,
  });

  // 4. Battle Arena SSR fetch
  const pageRes = http.get(`${BASE_URL}/code-arena/battles/${battleId}`, params);
  serverErrorRate.add(pageRes.status >= 500);
  routeDuration.add(pageRes.timings.duration);
  check(pageRes, {
    'battle room no 5xx': (r) => r.status < 500,
  });

  // 5. Optional authenticated MCQ submission load check
  if (AUTH_COOKIE && PROBLEM_ID) {
    const subRes = http.post(
      `${BASE_URL}/api/coding/submissions`,
      JSON.stringify({
        problemId: PROBLEM_ID,
        battleId,
        language: 'mcq_single',
        sourceCode: JSON.stringify([__VU % 4]),
      }),
      params
    );
    serverErrorRate.add(subRes.status >= 500);
    routeDuration.add(subRes.timings.duration);
  }

  sleep(0.2);
}

