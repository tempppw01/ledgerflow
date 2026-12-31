/**
 * 同一 key 的并发请求共享一个 Promise,结束后自动清理。
 *
 * 只合并**正在途**的请求,不做结果缓存:调用方拿到的是同一次网络请求的结果,
 * 请求一旦结束,下一次调用仍会重新打上游,避免真实刷新被旧数据挡住。
 */
export function dedupeInFlight<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  loader: () => Promise<T>
): Promise<T> {
  const existing = cache.get(key);
  if (existing) return existing;
  const request = loader().finally(() => {
    if (cache.get(key) === request) {
      cache.delete(key);
    }
  });
  cache.set(key, request);
  return request;
}
