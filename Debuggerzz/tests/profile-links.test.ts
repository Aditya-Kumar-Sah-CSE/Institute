import test from 'node:test';
import assert from 'node:assert/strict';
import type * as ProfileLinksMod from '../src/features/code-arena/lib/profileLinks';

const { buildProfileLinks, safeExternalUrl } = (await import(
  new URL('../src/features/code-arena/lib/profileLinks.ts', import.meta.url).href
)) as typeof ProfileLinksMod;

test('safeExternalUrl accepts https/http and bare domains while rejecting unsafe or credentialed URLs', () => {
  assert.equal(safeExternalUrl('https://codolio.com/profile/adi'), 'https://codolio.com/profile/adi');
  assert.equal(safeExternalUrl('github.com/aditya'), 'https://github.com/aditya');
  assert.equal(safeExternalUrl('http://example.com/path'), 'http://example.com/path');

  assert.equal(safeExternalUrl('javascript:alert(1)'), null);
  assert.equal(safeExternalUrl('data:text/html,hi'), null);
  assert.equal(safeExternalUrl('https://user:pass@example.com'), null);
  assert.equal(safeExternalUrl('   '), null);
  assert.equal(safeExternalUrl(null), null);
});

test('buildProfileLinks resolves LinkedIn, social links, custom links, and external account fallbacks in order', () => {
  const links = buildProfileLinks({
    linkedin_url: 'https://www.linkedin.com/in/aditya-sah/',
    social_links: {
      codolio: 'codolio.com/profile/aditya',
      github: 'https://github.com/aditya',
      portfolio: 'https://aditya.dev',
      naukri: 'https://www.naukri.com/mnjuser/profile',
      custom_medium: 'https://medium.com/@aditya',
      invalid_js: 'javascript:alert(1)',
    },
    externalAccounts: [
      { platform: 'CODEFORCES', handle: 'AdityaKumarSah' },
      { platform: 'LEETCODE', handle: 'Aditya_Kumar_Sah-28' },
      { platform: 'CODECHEF', handle: 'killer_adi_28' },
      { platform: 'GFG', handle: 'adityakumazyow' },
    ],
  });

  assert.deepEqual(
    links.map((item) => item.tone),
    ['linkedin', 'github', 'codolio', 'portfolio', 'leetcode', 'codeforces', 'codechef', 'gfg', 'naukri', 'custom']
  );

  const codolio = links.find((item) => item.tone === 'codolio');
  assert.equal(codolio?.href, 'https://codolio.com/profile/aditya');

  const cf = links.find((item) => item.tone === 'codeforces');
  assert.equal(cf?.href, 'https://codeforces.com/profile/AdityaKumarSah');

  const custom = links.find((item) => item.tone === 'custom');
  assert.equal(custom?.name, 'Medium');
  assert.equal(custom?.href, 'https://medium.com/@aditya');
});

test('buildProfileLinks prefers explicit social_links URLs over external account handle fallbacks', () => {
  const links = buildProfileLinks({
    social_links: {
      leetcode: 'https://leetcode.com/u/custom-slug/',
    },
    externalAccounts: [{ platform: 'LEETCODE', handle: 'ignored_handle' }],
  });

  assert.equal(links.length, 1);
  assert.equal(links[0].href, 'https://leetcode.com/u/custom-slug/');
});

