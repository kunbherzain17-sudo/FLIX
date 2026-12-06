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

createRoot(document.getElementById('root')!).render(<App />);
