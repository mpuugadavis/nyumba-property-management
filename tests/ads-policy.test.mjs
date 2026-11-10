import test from 'node:test';
import assert from 'node:assert/strict';
import { canShowAdSense } from '../src/ads-policy.ts';
test('AdSense requires an online Free landlord and excludes existing Android WebViews', () => {
  const free = { name: 'Nyumba Free', ad_free: false, ads_eligible: true };
  assert.equal(canShowAdSense(free, 'Chrome Android', true), true);
  for (const name of ['Nyumba Plus', 'Nyumba Pro', 'Nyumba Lifetime', 'Unknown'])
    assert.equal(canShowAdSense({ ...free, name }, 'Chrome', true), false);
  for (const account of [null, {}, { ...free, ad_free: true }, { ...free, ads_eligible: false }])
    assert.equal(canShowAdSense(account, 'Chrome', true), false);
  assert.equal(canShowAdSense(free, 'Chrome NyumbaAndroid/1 SharedWebsite/0.8', true), false);
  assert.equal(canShowAdSense(free, 'Chrome', false), false);
});
