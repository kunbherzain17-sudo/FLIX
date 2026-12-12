import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VIDQUEEN_CORE_SERVERS,
  VIDQUEEN_PRIMARY_SERVERS,
  LEGACY_BACKUP_SERVERS,
  STREAMING_SERVERS,
  SERVER_LABELS
} from '../components/VideoPlayerModal';

describe('Server configuration matches commit 4415352', () => {
  it('has all 7 VidQueen core servers from 4415352', () => {
    const ids = VIDQUEEN_CORE_SERVERS.map((s) => s.id);
    assert.deepEqual(ids, [
      'vidqueen_auto',
      'vidqueen_bloodstone',
      'vidqueen_blackhole',
      'vidqueen_obsidian',
      'vidqueen_garnet',
      'vidqueen_ruby',
      'vidqueen_jet'
    ]);
  });

  it('has all 10 primary streaming providers from 4415352', () => {
    const ids = VIDQUEEN_PRIMARY_SERVERS.map((s) => s.id);
    assert.deepEqual(ids, [
      'vidgold',
      'vidrift',
      'cinezo',
      'vidcine',
      'vidmario',
      'vidbolt',
      'vidora',
      'vidlink_pro',
      'vidup',
      'vsembed'
    ]);
  });

  it('has all 20 legacy & direct HLS backup servers from 4415352', () => {
    const ids = LEGACY_BACKUP_SERVERS.map((s) => s.id);
    assert.equal(ids.length, 20);
    assert.ok(ids.includes('nitro'));
    assert.ok(ids.includes('mahalala'));
    assert.ok(ids.includes('multibill'));
    assert.ok(ids.includes('awsply'));
    assert.ok(ids.includes('castvid'));
    assert.ok(ids.includes('stremfx'));
    assert.ok(ids.includes('purewave'));
    assert.ok(ids.includes('citadel'));
    assert.ok(ids.includes('vixo'));
    assert.ok(ids.includes('prvibd'));
    assert.ok(ids.includes('ophm'));
    assert.ok(ids.includes('vidstpm'));
    assert.ok(ids.includes('shownitro'));
    assert.ok(ids.includes('vidhindi'));
    assert.ok(ids.includes('videmd'));
    assert.ok(ids.includes('videmt'));
    assert.ok(ids.includes('vidfk'));
    assert.ok(ids.includes('vidmv'));
    assert.ok(ids.includes('vidpro'));
    assert.ok(ids.includes('vidbo'));
  });

  it('assembles STREAMING_SERVERS with all 37 server entries', () => {
    assert.equal(STREAMING_SERVERS.length, 37);
  });

  it('correctly maps SERVER_LABELS without generic placeholders', () => {
    assert.equal(SERVER_LABELS.vidqueen_auto, 'Auto');
    assert.equal(SERVER_LABELS.vidqueen_bloodstone, 'Bloodstone');
    assert.equal(SERVER_LABELS.vidqueen_blackhole, 'Blackhole');
    assert.equal(SERVER_LABELS.vidgold, 'VidGold');
    assert.equal(SERVER_LABELS.vidrift, 'VidRift');
    assert.equal(SERVER_LABELS.cinezo, 'Cinezo');
    assert.equal(SERVER_LABELS.vidmario, 'VidMario');
    assert.equal(SERVER_LABELS.vidbolt, 'VidBolt');
    assert.equal(SERVER_LABELS.nitro, 'Nitro');
    assert.equal(SERVER_LABELS.vidhindi, 'VidHindi');
  });
});
