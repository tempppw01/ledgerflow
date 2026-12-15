import assert from 'node:assert/strict';
import test from 'node:test';
import { fundSuggestions, sinaIndustries } from './marketSuggestions.js';

test('fund search preserves the query and only suggests six-digit funds', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url.searchParams.get('key'), '易方达');
    return Response.json({
      ErrCode: 0,
      Datas: [
        { CATEGORY: '700', CODE: '000789', NAME: '易方达龙宝货币A' },
        { CATEGORY: 700, CODE: '12', NAME: 'Invalid' },
        { CATEGORY: 1, CODE: '600519', NAME: 'Stock' }
      ]
    });
  });
  assert.deepEqual(await fundSuggestions('易方达'), [{ code: '000789', name: '易方达龙宝货币A' }]);
});

test('Sina fallback ranks valid industry changes without treating average prices as indices', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        'var industries = {"a":"a,Banks,12,23,1,-2.1","b":"b,Tech,13,20,2,3.5","c":"c,Other,0,0,0,--"};'
      )
  );
  const { data } = await sinaIndustries(8);
  assert.deepEqual(data.diff, [
    { f12: 'sina:b', f14: 'Tech', f3: 3.5 },
    { f12: 'sina:a', f14: 'Banks', f3: -2.1 }
  ]);
});
