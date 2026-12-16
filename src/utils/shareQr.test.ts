import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShareQrSvgData } from './shareQr';

test('buildShareQrSvgData produces valid scannable QR SVG dimensions and path', () => {
  const qr = buildShareQrSvgData('https://stardusty.net/?watch=872585');
  assert.ok(qr.moduleCount >= 21);
  assert.equal(qr.size, qr.moduleCount + 4);
  assert.ok(qr.pathD.startsWith('M2,2h1v1h-1z'));
  assert.ok(qr.pathD.length > 100);
});

test('buildShareQrSvgData handles empty input safely with default origin', () => {
  const qr = buildShareQrSvgData('   ');
  assert.ok(qr.moduleCount >= 21);
  assert.ok(qr.pathD.length > 50);
});
