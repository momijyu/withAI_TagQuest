type Stop = () => void;
type SessionStop = () => Promise<void>;
export const savedSessionLock = 'tagquest.play-save.v1.session';

/** 保存を読む前に排他権を取り、画面を閉じるまで保持する。 */
export function startSavedSession(start: (saving: boolean) => Stop, current: () => boolean,
  locks: Pick<LockManager, 'request'> | undefined): Promise<SessionStop> {
  if (!locks) return Promise.resolve().then(() => {
    const stop = current() ? start(false) : () => {};
    let stopped = false;
    return async () => { if (!stopped) { stopped = true; stop(); } };
  });
  return new Promise<SessionStop>((resolve, reject) => {
    let stopped = false;
    let stop: Stop | undefined, release: (() => void) | undefined;
    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      try { stop?.(); } finally { release?.(); }
    };
    let requested: Promise<unknown> | undefined;
    const dispose: SessionStop = async () => {
      try { cleanup(); } finally {
        // requestが完了すると実際のロックも解放済みになる。
        await requested;
      }
    };
    const fail = (error: unknown) => {
      try { cleanup(); } catch (cleanupError) { reject(cleanupError); return; }
      reject(error);
    };
    try {
      requested = locks.request(savedSessionLock, { mode: 'exclusive', ifAvailable: true }, async lock => {
        if (!current()) { resolve(dispose); return; }
        if (!lock) throw new Error('別の画面で冒険が開かれています。そちらを閉じて、この画面を再読み込みしてください。');
        const finished = new Promise<void>(done => { release = done; });
        stop = start(true);
        resolve(dispose);
        // コールバックが終わると排他権が解放される。
        await finished;
      });
      void requested.catch(fail);
    } catch (error) { fail(error); }
  });
}
