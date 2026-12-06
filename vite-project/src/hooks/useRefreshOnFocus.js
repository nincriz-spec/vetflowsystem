import { useEffect } from 'react';

/** Run `fn` again whenever the person comes back to this tab or window. */
export default function useRefreshOnFocus(fn) {
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === 'visible') fn(); };
    window.addEventListener('focus', onShow);
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('vetflow:counts', fn);
    return () => {
      window.removeEventListener('focus', onShow);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('vetflow:counts', fn);
    };
  }, [fn]);
}
