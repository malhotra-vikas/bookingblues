import { KeyedLock } from './keyed-lock';

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('KeyedLock', () => {
  it('runs same-key tasks one after the other, even after a failure', async () => {
    const lock = new KeyedLock();
    const log: string[] = [];
    const task = (name: string, fail = false) => async () => {
      log.push(`${name} in`);
      await tick();
      log.push(`${name} out`);
      if (fail) throw new Error(name);
    };
    const results = await Promise.allSettled([lock.run('k', task('a', true)), lock.run('k', task('b'))]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled']);
    expect(log).toEqual(['a in', 'a out', 'b in', 'b out']);
  });

  it('does not make different keys wait for each other', async () => {
    const lock = new KeyedLock();
    const never = new Promise<void>(() => undefined);
    void lock.run('slow', () => never);
    await expect(lock.run('other', () => Promise.resolve('done'))).resolves.toBe('done');
  });
});
