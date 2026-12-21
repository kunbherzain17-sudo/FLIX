export interface CountdownTimeLeft {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isExpired: boolean;
  formattedText: string;
}

export function calculateCountdown(targetDateString?: string, nowMs: number = Date.now()): CountdownTimeLeft {
  const emptyResult: CountdownTimeLeft = {
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    isExpired: true,
    formattedText: 'Airing Soon'
  };

  if (!targetDateString) return emptyResult;

  let targetMs = NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(targetDateString)) {
    targetMs = new Date(`${targetDateString}T00:00:00`).getTime();
  } else {
    targetMs = new Date(targetDateString).getTime();
  }

  if (!Number.isFinite(targetMs)) return emptyResult;

  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return {
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      isExpired: true,
      formattedText: 'Now Airing'
    };
  }

  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / (3600 * 24));
  const hours = Math.floor((totalSec % (3600 * 24)) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  let formattedText = '';
  if (days > 0) {
    formattedText = `${days}d ${hours}h`;
  } else if (hours > 0) {
    formattedText = `${hours}h ${minutes}m`;
  } else {
    formattedText = `${minutes}m ${seconds}s`;
  }

  return {
    days,
    hours,
    minutes,
    seconds,
    isExpired: false,
    formattedText
  };
}
