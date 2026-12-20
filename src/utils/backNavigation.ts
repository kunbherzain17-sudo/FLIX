export type BackLayerKind =
  | 'erotic-gate'
  | 'clear-continue'
  | 'share'
  | 'report'
  | 'player'
  | 'trailer'
  | 'detail'
  | 'ai-mood'
  | 'pick-one'
  | 'profiles'
  | 'settings'
  | 'ott-modal'
  | 'search'
  | 'ott-platform'
  | 'continue-watching-all'
  | 'tab';

export interface BackNavSnapshot {
  showEroticGate: boolean;
  isConfirmingClearContinue: boolean;
  hasShareTarget: boolean;
  isReportOpen: boolean;
  hasPlayer: boolean;
  hasTrailer: boolean;
  hasDetail: boolean;
  isAiMoodOpen: boolean;
  isPickOneOpen: boolean;
  isProfilesOpen: boolean;
  isSettingsOpen: boolean;
  isOttModalOpen: boolean;
  isSearchOpen: boolean;
  hasOttPlatformFilter: boolean;
  showAllContinueWatching: boolean;
  activeTab: string;
}

/**
 * Returns the ordered stack of open UI layers from bottom-most to top-most.
 * Pressing Back pops ONLY the last (top-most) layer instead of exiting the app.
 */
export function getActiveBackLayers(snapshot: BackNavSnapshot): BackLayerKind[] {
  const stack: BackLayerKind[] = [];
  if (snapshot.activeTab && snapshot.activeTab !== 'home') stack.push('tab');
  if (snapshot.showAllContinueWatching) stack.push('continue-watching-all');
  if (snapshot.hasOttPlatformFilter) stack.push('ott-platform');
  if (snapshot.isSearchOpen) stack.push('search');
  if (snapshot.isOttModalOpen) stack.push('ott-modal');
  if (snapshot.isSettingsOpen) stack.push('settings');
  if (snapshot.isProfilesOpen) stack.push('profiles');
  if (snapshot.isPickOneOpen) stack.push('pick-one');
  if (snapshot.isAiMoodOpen) stack.push('ai-mood');
  if (snapshot.hasDetail) stack.push('detail');
  if (snapshot.hasTrailer) stack.push('trailer');
  if (snapshot.hasPlayer) stack.push('player');
  if (snapshot.isReportOpen) stack.push('report');
  if (snapshot.hasShareTarget) stack.push('share');
  if (snapshot.isConfirmingClearContinue) stack.push('clear-continue');
  if (snapshot.showEroticGate) stack.push('erotic-gate');
  return stack;
}

export function getTopmostBackLayer(snapshot: BackNavSnapshot): BackLayerKind | null {
  const layers = getActiveBackLayers(snapshot);
  return layers.length > 0 ? layers[layers.length - 1] : null;
}
