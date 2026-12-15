// Reads the server can answer only from GitHub. While GitHub is slow, each one
// holds one of the browser's six connections to the server, and once they hold all
// six, a click on a link waits for one of them to come back. So a tab runs only a
// few at once and queues the rest, leaving connections for navigation, the inbox
// and saving decisions. Each PR's details are read once and shared by everything
// that shows them, such as its state icon and its line counts.

// Runs at most `limit` tasks at once, the rest in the order they were asked for.
export function createLimiter(limit: number) {
  let running = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    running--;
    queue.shift()?.();
  };
  return function run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        running++;
        Promise.resolve().then(task).then(resolve, reject).finally(next);
      };
      if (running < limit) start();
      else queue.push(start);
    });
  };
}

// One read per key, shared by every caller while it runs and for maxAgeMs after it
// answers. A failed read is forgotten, so the next caller asks again.
export function createSharedReads<T>(
  read: (key: string) => Promise<T>,
  { maxAgeMs, now = Date.now }: { maxAgeMs: number; now?: () => number },
) {
  const cache = new Map<string, { answeredAt: number | null; value: Promise<T> }>();
  return function get(key: string): Promise<T> {
    const hit = cache.get(key);
    if (hit && (hit.answeredAt === null || now() - hit.answeredAt < maxAgeMs)) return hit.value;
    const value = read(key);
    const entry: { answeredAt: number | null; value: Promise<T> } = { answeredAt: null, value };
    cache.set(key, entry);
    value.then(
      () => {
        entry.answeredAt = now();
      },
      () => {
        if (cache.get(key) === entry) cache.delete(key);
      },
    );
    return value;
  };
}
