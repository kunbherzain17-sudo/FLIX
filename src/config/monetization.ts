import { TELEGRAM_CHANNEL_URL, TELEGRAM_HANDLE } from './community';

export interface VastTagConfig {
  enabled: boolean;
  vastTagUrl: string;
  fallbackClipUrl: string;
  clickThroughUrl: string;
  sponsorName: string;
  sponsorHeadline: string;
  sponsorSubline: string;
  ctaLabel: string;
  durationSec: number;
  skipAfterSec: number;
  cooldownSec: number;
}

export interface NativeWidgetConfig {
  scriptUrl: string;
  containerId: string;
}

export interface OutstreamVideoConfig {
  vastTagUrl: string;
  fallbackClipUrl: string;
}

export interface PauseSponsorOffer {
  id: string;
  sponsorName: string;
  headline: string;
  description: string;
  ctaLabel: string;
  targetUrl: string;
  badgeText: string;
}

export interface NativeSponsorOffer {
  id: string;
  sponsorName: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  targetUrl: string;
  internalTab?: 'downloads' | '4k' | 'movies' | 'tv';
  visualKind: 'vpn' | 'app' | 'telegram' | 'uhd';
}

export interface RewardedAdConfig {
  enabled: boolean;
  vastTagUrl: string;
  fallbackClipUrl: string;
  durationSec: number;
  passDurationHours: number;
}

export interface DirectLinkCapConfig {
  enabled: boolean;
  url: string;
  cooldownHours: number;
}

export interface MonetizationConfig {
  vastPreRoll: VastTagConfig;
  vastMidRoll: VastTagConfig & { tvEpisodeCadence: number };
  pauseAd: {
    enabled: boolean;
    delayMs: number;
    refreshIntervalMs: number;
    outstream: OutstreamVideoConfig;
    widget: NativeWidgetConfig;
    offers: PauseSponsorOffer[];
  };
  nativeFeed: {
    enabled: boolean;
    injectEveryItems: number;
    outstream: OutstreamVideoConfig;
    widget: NativeWidgetConfig;
    offers: NativeSponsorOffer[];
  };
  rewardedPass: RewardedAdConfig;
  rewardedGallerySave: {
    enabled: boolean;
    vastTagUrl: string;
    fallbackClipUrl: string;
    durationSec: number;
  };
  directLinkCap: DirectLinkCapConfig;
}

const env =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env
    : ({} as Record<string, string | undefined>);

const smartlinkUrl =
  env.VITE_SMARTLINK_URL ||
  env.VITE_DIRECT_LINK_URL ||
  'https://uplcm.com/4/12513656';

const hilltopVastUrl =
  'https://faithfuloccasion.com/d.mnFTzqdXGsN/vbZ/GMUr/dekm/9tuJZqUflkkiP/TVc/3/NaDxM/5/MAj/kYtKNGzzco0/MpzcktzhM/wL';

const DEFAULT_FALLBACK_AD_MP4 = '/ads/sponsor-spot.mp4';

export const MONETIZATION_CONFIG: MonetizationConfig = {
  // 1. In-Player VAST Pre-Roll & Episode Mid-Roll (Pure Video CPM via HilltopAds VAST 3.0)
  vastPreRoll: {
    enabled: true,
    vastTagUrl: env.VITE_VAST_PREROLL_URL || hilltopVastUrl,
    fallbackClipUrl: env.VITE_SPONSOR_PREROLL_MP4 || DEFAULT_FALLBACK_AD_MP4,
    clickThroughUrl: env.VITE_SPONSOR_PREROLL_CLICK_URL || smartlinkUrl,
    sponsorName: 'Stardusty Priority',
    sponsorHeadline: 'Cinema Without Limits',
    sponsorSubline: `Join ${TELEGRAM_HANDLE} for instant 4K drops, mirror alerts & exclusive member codes`,
    ctaLabel: 'Open Offer',
    durationSec: 15,
    skipAfterSec: 10,
    cooldownSec: 0
  },
  vastMidRoll: {
    enabled: true,
    vastTagUrl: env.VITE_VAST_MIDROLL_URL || env.VITE_VAST_PREROLL_URL || hilltopVastUrl,
    fallbackClipUrl: env.VITE_SPONSOR_MIDROLL_MP4 || env.VITE_SPONSOR_PREROLL_MP4 || DEFAULT_FALLBACK_AD_MP4,
    clickThroughUrl: env.VITE_SPONSOR_MIDROLL_CLICK_URL || smartlinkUrl,
    sponsorName: 'Stardusty Partner',
    sponsorHeadline: 'Instant Mirror Routing & Unthrottled 4K',
    sponsorSubline: 'Seamless multi-server playback · Zero ISP buffering on every episode',
    ctaLabel: 'Learn More',
    durationSec: 15,
    skipAfterSec: 5,
    cooldownSec: 60,
    tvEpisodeCadence: 3
  },

  // 2. "Pause-Screen" Auto-Refreshing Outstream / Native Widget Card (triggers 2s after pause, refreshes every 28s)
  pauseAd: {
    enabled: true,
    delayMs: 2000,
    refreshIntervalMs: 28_000,
    outstream: {
      vastTagUrl: env.VITE_VAST_OUTSTREAM_PAUSE_URL || env.VITE_VAST_OUTSTREAM_FEED_URL || '',
      fallbackClipUrl: env.VITE_SPONSOR_PAUSE_MP4 || env.VITE_SPONSOR_FEED_MP4 || ''
    },
    widget: {
      scriptUrl:
        env.VITE_PAUSE_WIDGET_SCRIPT_URL ||
        env.VITE_NATIVE_BANNER_SCRIPT_URL ||
        'https://bancadeltempoidea.org/21/8d2700637e83c3b771645211fe23a8a8',
      containerId:
        env.VITE_PAUSE_WIDGET_CONTAINER_ID ||
        env.VITE_NATIVE_BANNER_CONTAINER_ID ||
        'container-8d2700637e83c3b771645211fe23a8a8'
    },
    offers: [
      {
        id: 'pause-outstream-partner',
        sponsorName: 'Sponsored',
        headline: 'Unlock Unthrottled 4K Speed',
        description: 'Fast global routing with zero ISP video throttling across every mirror.',
        ctaLabel: 'Learn More',
        targetUrl: smartlinkUrl,
        badgeText: 'Sponsored'
      },
      {
        id: 'telegram-vip-drops',
        sponsorName: 'Sponsored',
        headline: `Exclusive Drops on ${TELEGRAM_HANDLE}`,
        description: 'Get daily 4K releases, title requests & Stardusty Plus passes free on Telegram.',
        ctaLabel: 'Join Telegram',
        targetUrl: TELEGRAM_CHANNEL_URL,
        badgeText: 'Partner'
      },
      {
        id: 'pause-uhd-priority',
        sponsorName: 'Sponsored',
        headline: 'Cinema Offline & Priority Mirrors',
        description: 'Save full seasons in background & enjoy uninterrupted 4K binge sessions.',
        ctaLabel: 'Explore Offer',
        targetUrl: smartlinkUrl,
        badgeText: 'Featured'
      }
    ]
  },

  // 3. Native In-Feed Outstream Video + Native Banner Widget (1 slot per ~10 catalog items)
  nativeFeed: {
    enabled: true,
    injectEveryItems: 10,
    outstream: {
      vastTagUrl: env.VITE_VAST_OUTSTREAM_FEED_URL || '',
      fallbackClipUrl: env.VITE_SPONSOR_FEED_MP4 || ''
    },
    widget: {
      scriptUrl:
        env.VITE_NATIVE_BANNER_SCRIPT_URL ||
        'https://bancadeltempoidea.org/21/8d2700637e83c3b771645211fe23a8a8',
      containerId:
        env.VITE_NATIVE_BANNER_CONTAINER_ID ||
        'container-8d2700637e83c3b771645211fe23a8a8'
    },
    offers: [
      {
        id: 'native-vpn-4k',
        sponsorName: 'Sponsored',
        title: 'Featured Cinema Partner',
        subtitle: 'Ultra-smooth 4K routing & zero-throttle playback',
        ctaLabel: 'Learn more',
        targetUrl: smartlinkUrl,
        visualKind: 'uhd'
      },
      {
        id: 'native-stardusty-app',
        sponsorName: 'Sponsored',
        title: 'Stardusty App · Offline Cinema',
        subtitle: 'Install for instant fullscreen & background downloads',
        ctaLabel: 'Get App',
        targetUrl: '#downloads',
        internalTab: 'downloads',
        visualKind: 'app'
      },
      {
        id: 'native-telegram-offers',
        sponsorName: 'Sponsored',
        title: `Stardusty Plus via ${TELEGRAM_HANDLE}`,
        subtitle: 'Daily promo drops, APK updates & free 4K passes',
        ctaLabel: 'Join Free',
        targetUrl: TELEGRAM_CHANNEL_URL,
        visualKind: 'telegram'
      }
    ]
  },

  // 4. Rewarded Ad Value Exchange (15s Completed View -> 24h 4K Priority Pass + Batch Season Downloads)
  rewardedPass: {
    enabled: true,
    vastTagUrl: env.VITE_VAST_REWARDED_URL || env.VITE_VAST_PREROLL_URL || hilltopVastUrl,
    fallbackClipUrl: env.VITE_SPONSOR_REWARDED_MP4 || DEFAULT_FALLBACK_AD_MP4,
    durationSec: 15,
    passDurationHours: 24
  },

  // 4b. Rewarded Save-to-Gallery Download Export (30s Unskippable Ad per video/episode)
  rewardedGallerySave: {
    enabled: true,
    vastTagUrl: env.VITE_VAST_REWARDED_URL || env.VITE_VAST_PREROLL_URL || hilltopVastUrl,
    fallbackClipUrl: env.VITE_SPONSOR_REWARDED_MP4 || '',
    durationSec: 30
  },

  // 5. Strict 24h Capped Direct-Link Safety (Golden Rule: max 1 trigger per 24h)
  directLinkCap: {
    enabled: true,
    url: env.VITE_DIRECT_LINK_URL || 'https://uplcm.com/4/12513656',
    cooldownHours: 24
  }
};
