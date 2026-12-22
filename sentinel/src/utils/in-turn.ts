// Runs a job over a list a few at a time, so a scan is quick without flooding the RPC provider.
export async function inTurn<T>(list: Iterable<T>, run: (item: T) => Promise<void>, atOnce = 3): Promise<void> {
  const queue = [...list];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (queue.length) await run(queue.shift()!);
  }));
}
