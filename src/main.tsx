import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { loadRemoteConfig } from './ha/remoteConfigManager';
import { installGlobalFetchFailover, restoreSessionHandoffIfPresent } from './ha/failoverNetwork';
import { startHealthMonitor } from './ha/healthMonitor';
import { initHyperSmoothEngine } from './utils/hyperSmooth';

restoreSessionHandoffIfPresent();
installGlobalFetchFailover();
void loadRemoteConfig();
startHealthMonitor();
initHyperSmoothEngine();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!refreshing) {
      refreshing = true;
      window.location.reload();
    }
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {});
      })
      .catch(() => {
        // ignore registration error in restricted preview frames
      });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
