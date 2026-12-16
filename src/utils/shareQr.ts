import QRCode from 'qrcode';

export interface ShareQrSvgData {
  moduleCount: number;
  size: number;
  pathD: string;
}

export function buildShareQrSvgData(url: string): ShareQrSvgData {
  const cleanUrl = (url || '').trim() || 'https://stardusty.net/';
  const qr = QRCode.create(cleanUrl, { errorCorrectionLevel: 'M' });
  const modules = qr.modules;
  const count = modules.size;
  const quietZone = 2;
  const size = count + quietZone * 2;
  const parts: string[] = [];

  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (modules.get(row, col)) {
        const x = col + quietZone;
        const y = row + quietZone;
        parts.push(`M${x},${y}h1v1h-1z`);
      }
    }
  }

  return {
    moduleCount: count,
    size,
    pathD: parts.join('')
  };
}
