import React, { useState, useEffect } from 'react';
import { Clock } from 'lucide-react';
import { calculateCountdown, CountdownTimeLeft } from '../utils/countdown';

interface CountdownBadgeProps {
  targetDateString?: string;
  className?: string;
  showIcon?: boolean;
}

export const CountdownBadge: React.FC<CountdownBadgeProps> = ({
  targetDateString,
  className = '',
  showIcon = true
}) => {
  const [timeLeft, setTimeLeft] = useState<CountdownTimeLeft>(() =>
    calculateCountdown(targetDateString)
  );

  useEffect(() => {
    if (!targetDateString) return;
    const update = () => {
      setTimeLeft(calculateCountdown(targetDateString));
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [targetDateString]);

  if (timeLeft.isExpired) {
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400 ${className}`}>
        {showIcon && <Clock className="h-3 w-3" aria-hidden="true" />}
        <span>Airing Now</span>
      </span>
    );
  }

  return (
    <span
      data-testid="countdown-badge"
      className={`inline-flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300 tabular-nums ${className}`}
    >
      {showIcon && <Clock className="h-3 w-3 animate-pulse text-amber-400" aria-hidden="true" />}
      <span>{timeLeft.formattedText}</span>
    </span>
  );
};
