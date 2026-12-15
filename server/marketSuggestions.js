export async function fundSuggestions(query) {
  if (!query) return [];
  const url = new URL('https://fundsuggest.eastmoney.com/FundSearch/api/FundSearchAPI.ashx');
  url.searchParams.set('m', '1');
  url.searchParams.set('key', query);
  const response = await fetch(url, { signal: AbortSignal.timeout(4500) });
  if (!response.ok) throw new Error('Fund search unavailable');
  const { Datas, ErrCode } = await response.json();
  if (ErrCode || !Array.isArray(Datas)) throw new Error('Invalid fund suggestions');
  return Datas.filter(
    (item) =>
      Number(item.CATEGORY) === 700 && /^[0-9]{6}$/.test(item.CODE) && typeof item.NAME === 'string'
  )
    .slice(0, 8)
    .map((item) => ({ code: item.CODE, name: item.NAME }));
}

export async function sinaIndustries(pageSize) {
  const response = await fetch('https://vip.stock.finance.sina.com.cn/q/view/newSinaHy.php', {
    signal: AbortSignal.timeout(3800)
  });
  if (!response.ok) throw new Error('Sina industries unavailable');
  const text = new TextDecoder('gbk').decode(await response.arrayBuffer());
  const rows = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  // Sina reports mean share price, not an Eastmoney industry index.
  const diff = Object.values(rows)
    .flatMap((row) => {
      const [code, name, , , , percent] = row.split(',');
      if (!code || !name || !percent?.trim() || !Number.isFinite(Number(percent))) return [];
      return [{ f12: 'sina:' + code, f14: name, f3: Number(percent) }];
    })
    .sort((a, b) => b.f3 - a.f3);
  if (!diff.length) throw new Error('Empty Sina industries');
  return {
    data: { diff: diff.slice(0, pageSize) },
    meta: { source: '新浪财经', updatedAt: new Date().toISOString(), freshness: 'live' }
  };
}
