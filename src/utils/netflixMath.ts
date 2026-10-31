/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Netflix clone mathematical engine:
 * 1. Bayesian smoothed rating calculation
 * 2. Genre vector cosine similarity recommendation calculation
 * 3. Iconic Netflix "Ta-dum" sound synthesizer via Web Audio API
 * 4. TMDB genre mapping dictionary
 */

// TMDB Genre dictionary mapping numeric IDs to descriptive categories
export const TMDB_GENRE_MAP: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Anime & Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  10759: 'Action & Adventure',
  10762: 'Kids & Family',
  10763: 'News & Current Affairs',
  10764: 'Reality TV',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap Opera',
  10767: 'Talk Show',
  10768: 'War & Politics'
};

/**
 * Bayesian Weighted Rating formula (IMDb formula with Laplace smoothing):
 * WR = (v / (v + m)) * R + (m / (v + m)) * C
 * where:
 *   v = number of votes for the movie
 *   m = minimum votes required to be listed (default: 500)
 *   R = average rating of the movie (0-10)
 *   C = mean vote across the whole catalog (default: 7.2)
 */
export function calculateBayesianRating(
  voteAverage: number,
  voteCount: number,
  m: number = 500,
  c: number = 7.2
): number {
  const v = Math.max(1, voteCount);
  const r = Math.min(10, Math.max(1, voteAverage));
  const weighted = (v / (v + m)) * r + (m / (v + m)) * c;
  return Math.round(weighted * 10) / 10;
}

/**
 * Vector Cosine Similarity algorithm for dynamic recommendation math:
 * Compares user's liked genre vector with target title's genre vector.
 */
export function calculateGenreCosineSimilarity(
  userGenres: string[],
  mediaGenres: string[]
): number {
  if (userGenres.length === 0 || mediaGenres.length === 0) return 0.5;

  const setA = new Set(userGenres.map((g) => g.toLowerCase().trim()));
  const setB = new Set(mediaGenres.map((g) => g.toLowerCase().trim()));

  let intersection = 0;
  setB.forEach((g) => {
    if (setA.has(g)) intersection++;
  });

  const magnitudeA = Math.sqrt(setA.size);
  const magnitudeB = Math.sqrt(setB.size);

  if (magnitudeA === 0 || magnitudeB === 0) return 0.5;
  return intersection / (magnitudeA * magnitudeB);
}

/**
 * Computes dynamic personalized match score (85% to 99% match):
 * Takes into account:
 * - Cosine similarity to liked/watchlisted genres
 * - Bayesian rating
 * - Vote reliability
 */
export function calculatePersonalizedMatchScore(
  mediaGenres: string[],
  voteAverage: number,
  voteCount: number,
  userFavoriteGenres: string[]
): number {
  const similarity = calculateGenreCosineSimilarity(userFavoriteGenres, mediaGenres);
  const bayes = calculateBayesianRating(voteAverage, voteCount);

  // Math: 70 base + 20 * similarity + (bayes / 10) * 9
  const rawScore = 70 + similarity * 20 + (bayes / 10) * 9;
  return Math.min(99, Math.max(85, Math.round(rawScore)));
}

/**
 * Web Audio API Synthesizer for the iconic Netflix "Ta-dum" intro sonic branding
 * Synthesizes:
 * - First heavy cello/sub thud (55Hz fundamental, rich harmonics)
 * - Second accented hit (82Hz sub-frequency with slight portamento)
 * - Shimmering ambient metallic chime (1280Hz - 1600Hz high resonant decay)
 */
export function playNetflixTaDumSound(): void {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    // Master Gain (boosted for louder, clearer audio)
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.75, now);
    masterGain.connect(ctx.destination);

    // 1. First Sub Bass Hit ("Ta")
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(55, now); // A1 note
    osc1.frequency.exponentialRampToValueAtTime(35, now + 0.35);

    gain1.gain.setValueAtTime(0.8, now);
    gain1.gain.exponentialRampToValueAtTime(0.01, now + 0.4);

    osc1.connect(gain1);
    gain1.connect(masterGain);
    osc1.start(now);
    osc1.stop(now + 0.45);

    // 2. Second Accent Hit ("DUM") - 0.28s later, much deeper and longer
    const hitTime = now + 0.28;
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(82.4, hitTime); // E2 note
    osc2.frequency.exponentialRampToValueAtTime(45, hitTime + 1.2);

    // Low-pass filter for rich cinematic warmth
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, hitTime);
    filter.frequency.exponentialRampToValueAtTime(80, hitTime + 1.2);

    gain2.gain.setValueAtTime(0.9, hitTime);
    gain2.gain.exponentialRampToValueAtTime(0.001, hitTime + 1.4);

    osc2.connect(filter);
    filter.connect(gain2);
    gain2.connect(masterGain);
    osc2.start(hitTime);
    osc2.stop(hitTime + 1.5);

    // 3. Shimmering Ambient Chime (The iconic Netflix high metallic resonance)
    const chimeTime = hitTime + 0.05;
    const oscChime = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    const chimeFilter = ctx.createBiquadFilter();

    oscChime.type = 'sine';
    oscChime.frequency.setValueAtTime(1318.5, chimeTime); // E6 note
    oscChime.frequency.exponentialRampToValueAtTime(1320, chimeTime + 2.0);

    chimeFilter.type = 'bandpass';
    chimeFilter.frequency.setValueAtTime(1318.5, chimeTime);
    chimeFilter.Q.setValueAtTime(8.0, chimeTime);

    chimeGain.gain.setValueAtTime(0.2, chimeTime);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, chimeTime + 2.2);

    oscChime.connect(chimeFilter);
    chimeFilter.connect(chimeGain);
    chimeGain.connect(masterGain);
    oscChime.start(chimeTime);
    oscChime.stop(chimeTime + 2.3);

    // Clean up context after audio decays
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 2800);
  } catch (err) {
    console.debug('[Audio] Web Audio initialization deferred:', err);
  }
}
