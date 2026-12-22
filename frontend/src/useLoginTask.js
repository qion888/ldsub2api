import {useCallback, useEffect, useRef, useState} from 'react';
import {observeLoginTask} from './loginTaskObserver.js';

// Identity includes request and mode: late snapshots never cross workspaces.
export function useLoginTask(request, mode) {
  const [snapshot, setSnapshot] = useState(null);
  const observer = useRef(null);
  const available = typeof request === 'function';
  useEffect(() => {
    if (!available) return;
    const poller = observeLoginTask(request, mode, {
      onStatus: status => setSnapshot({request, mode, status, error: ''}),
      onError: () => setSnapshot(previous => ({request, mode, error: '任务状态读取失败',
        status: previous?.request === request && previous?.mode === mode ? previous.status : null})),
    });
    observer.current = poller;
    return () => {
      poller.stop();
      if (observer.current === poller) observer.current = null;
    };
  }, [request, mode, available]);
  const reload = useCallback(() => observer.current?.refresh(), []);
  const current = snapshot?.request === request && snapshot?.mode === mode ? snapshot : null;
  return {status: current?.status ?? null, error: current?.error ?? '', reload, available};
}
