/** Share in-flight synthesis only. Failures are never cached. */
export function singleFlight<T>() {
  const pending = new Map<string, Promise<T>>();
  return (key: string, run: () => Promise<T>) => {
    const active = pending.get(key);
    if (active) return active;
    const result = Promise.resolve().then(run).finally(() => pending.delete(key));
    pending.set(key, result);
    return result;
  };
}
