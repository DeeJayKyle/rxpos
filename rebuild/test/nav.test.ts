// Who sees which page (matrix E4): the rebuild's menu against the live app's own NAV, parsed from src/App.jsx.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allNavItems, visibleNav } from '../src/ui/nav.ts';
import { BUILT_IN_ROLES } from '../src/domain/permissions.ts';

const role = (id: string) => BUILT_IN_ROLES.find((r) => r.id === id)!;
const paths = (g: ReturnType<typeof visibleNav>) => g.flatMap((x) => x.items.map((i) => i.path));

/** The live NAV rows: [path, label, icon, key, badge, <Page/>, perm?, feature?] */
function liveNav() {
  const src = readFileSync(new URL('../../src/App.jsx', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('const NAV = ['), src.indexOf('\n];', src.indexOf('const NAV = [')));
  const rows: { path: string; label: string; key: string | null; perm: string[] | null; feature: string | null }[] = [];
  for (const m of block.matchAll(/\['(\/[^']*)', '([^']+)', \w+, (null|'F\d+'), [^,]+, <[^>]+\/>(?:, (null|'[^']+'|\[[^\]]+\]))?(?:, '([^']+)')?\]/g)) {
    const perm = m[4] && m[4] !== 'null' ? [...m[4].matchAll(/'([^']+)'/g)].map((x) => x[1] ?? '') : null;
    rows.push({ path: m[1] ?? '', label: m[2] ?? '', key: m[3] === 'null' ? null : (m[3] ?? '').replace(/'/g, ''), perm, feature: m[5] ?? null });
  }
  return rows;
}

test('every page of the live menu is in the rebuild with the same name, key, permissions and feature', () => {
  const live = liveNav();
  assert.ok(live.length >= 50, `parsed ${live.length} live pages`);
  const mine = allNavItems();
  assert.equal(mine.length, live.length);
  for (const l of live) {
    const m = mine.find((x) => x.path === l.path);
    assert.ok(m, `${l.path} missing`);
    assert.equal(m.label, l.label, l.path);
    assert.equal(m.key ?? null, l.key, l.path);
    assert.deepEqual(m.perm === undefined ? null : ([] as string[]).concat(m.perm), l.perm, l.path);
    assert.equal(m.feature ?? null, l.feature, l.path);
  }
});

test('a cashier sees selling, own receipts and the sales-lines report, not money, stock or settings', () => {
  const p = paths(visibleNav(role('cashier')));
  for (const x of ['/', '/pos', '/shifts', '/customers', '/chat', '/reports', '/sales', '/device', '/help']) assert.ok(p.includes(x), x);
  for (const x of ['/expenses', '/inventory', '/add-stock', '/settings', '/users', '/audit', '/pos/wholesale', '/payroll']) assert.ok(!p.includes(x), x);
});

test('the administrator sees every page; a switched-off feature hides its pages for everyone', () => {
  assert.equal(paths(visibleNav(role('admin'))).length, allNavItems().length);
  const p = paths(visibleNav(role('admin'), { finance: false, branches: false }));
  for (const x of ['/expenses', '/payroll', '/branches', '/transfers']) assert.ok(!p.includes(x), x);
  assert.ok(p.includes('/pos'));
});

test('nobody signed in sees only the pages open to everyone', () => {
  assert.deepEqual(paths(visibleNav(undefined)), ['/', '/drug-info', '/quiz', '/notes', '/calendar', '/device', '/help']);
});
