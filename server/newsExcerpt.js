import { parse } from 'parse5';

const cache = new Map();

export function parseNewsExcerpt(html) {
  const paragraphs = [];
  function text(node) {
    if (['script', 'style', 'noscript'].includes(node.tagName)) return '';
    return node.value ?? (node.childNodes || []).map(text).join('');
  }
  function visit(node, inside = false) {
    const body =
      inside ||
      node.attrs?.some(
        ({ name, value }) =>
          (name === 'id' && value === 'ContentBody') ||
          (name === 'class' && value.split(/\s+/).includes('article-content'))
      );
    if (body && node.tagName === 'p') {
      const line = text(node).replace(/\s+/g, ' ').trim();
      if (line && !line.startsWith('文章来源')) paragraphs.push(line);
    } else node.childNodes?.forEach((child) => visit(child, body));
  }
  visit(parse(html));
  const excerpt = paragraphs.join(' ');
  if (excerpt.length <= 220) return excerpt;
  const prefix = excerpt.slice(0, 220);
  const end = prefix.lastIndexOf('。');
  return end >= 155 ? prefix.slice(0, end + 1) : `${prefix}…`;
}

export async function fetchNewsExcerpt(id) {
  let url;
  if (/^\d{18}$/.test(id)) url = `https://finance.eastmoney.com/a/${id}.html`;
  else if (/^\d{8}\/c\d{8,12}$/.test(id)) url = `https://news.10jqka.com.cn/${id}.shtml`;
  else return '';
  const cached = cache.get(url);
  if (cached && cached.until > Date.now()) return cached.text;
  const response = await fetch(url, { signal: AbortSignal.timeout(3500), redirect: 'error' });
  if (!response.ok) return '';
  const html = await response.text();
  const text = parseNewsExcerpt(html);
  if (cache.size >= 100) cache.delete(cache.keys().next().value);
  cache.set(url, { text, until: Date.now() + 300000 });
  return text;
}
