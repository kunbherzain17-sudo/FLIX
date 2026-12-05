import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2.5 rounded-full border border-[#801d37]/60 bg-[#16060b]/95 px-4 py-2 text-xs font-semibold text-[#f8f4f5] shadow-[0_12px_36px_rgba(0,0,0,0.85)] backdrop-blur-xl animate-fade-in"
    >
      <WifiOff className="h-4 w-4 text-[#d78a9e] animate-pulse" />
      <span>Offline Mode — using cached library</span>
    </div>
  );
};
