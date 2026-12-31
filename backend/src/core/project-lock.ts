const tails = new WeakMap<object, Promise<unknown>>();

/**
 * Runs read-modify-write work on one project store in arrival order.
 * Not reentrant: an action must not take the lock for the same store again.
 */
export function withProjectLock<T>(store: object, action: () => Promise<T>): Promise<T> {
  const result = (tails.get(store) ?? Promise.resolve()).then(action);
  tails.set(store, result.catch(() => undefined));
  return result;
}
