/**
 * Extensible game registry for Xbox App cloud save import and Save Garage bridging.
 * Add future Rockstar titles here without rewriting the Xbox import pipeline.
 */

export const DEFAULT_GAME_ID = 'gta6';

export const SUPPORTED_GAMES = Object.freeze([
  Object.freeze({
    id: 'gta6',
    title: 'Grand Theft Auto VI',
    shortTitle: 'GTA VI',
    enabled: true,
    supportsXboxCloud: true,
    supportsSaveGarageBridge: true,
    badge: null,
    packageHints: Object.freeze(['rockstar', 'gta6', 'gtavi', 'grandtheftautovi', 'grandtheftauto6', 'gta']),
    saveFileHints: Object.freeze(['0000', 'sgta', 'save', 'profile']),
  }),
  Object.freeze({
    id: 'rdr2',
    title: 'Red Dead Redemption 2',
    shortTitle: 'RDR2',
    enabled: false,
    supportsXboxCloud: false,
    supportsSaveGarageBridge: false,
    badge: 'Coming soon',
    packageHints: Object.freeze(['reddead', 'rdr2']),
    saveFileHints: Object.freeze(['srdr']),
  }),
  Object.freeze({
    id: 'gtav',
    title: 'Grand Theft Auto V',
    shortTitle: 'GTA V',
    enabled: false,
    supportsXboxCloud: false,
    supportsSaveGarageBridge: false,
    badge: 'Coming soon',
    packageHints: Object.freeze(['gtav', 'gta5', 'grandtheftautov', 'grandtheftauto5']),
    saveFileHints: Object.freeze(['sgta5']),
  }),
]);

export function getSupportedGames() {
  return SUPPORTED_GAMES.map((game) => ({
    ...game,
    packageHints: [...game.packageHints],
    saveFileHints: [...game.saveFileHints],
  }));
}

export function getGameById(gameId) {
  const normalized = String(gameId || '').trim().toLowerCase();
  return SUPPORTED_GAMES.find((game) => game.id === normalized) || null;
}

export function getDefaultGame() {
  return getGameById(DEFAULT_GAME_ID) || SUPPORTED_GAMES[0];
}
