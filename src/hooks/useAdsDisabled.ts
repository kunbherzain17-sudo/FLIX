import { useEffect, useState } from 'react';
import { loadStardustySettings, StardustySettings } from '../utils/stardustySettings';

export function useAdsDisabled(): boolean {
  const [adsDisabled, setAdsDisabled] = useState<boolean>(
    () => loadStardustySettings().disableAds
  );

  useEffect(() => {
    const sync = (next?: StardustySettings) => {
      const value = next ? Boolean(next.disableAds) : loadStardustySettings().disableAds;
      setAdsDisabled(value);
    };

    const handleSettingsChanged = (event: Event) => {
      sync((event as CustomEvent<StardustySettings>).detail);
    };
    const handleStorage = () => {
      sync();
    };

    sync();
    window.addEventListener('stardusty:settings-changed', handleSettingsChanged);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('stardusty:settings-changed', handleSettingsChanged);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  return adsDisabled;
}
