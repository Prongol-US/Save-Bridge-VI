export interface SupportedGame {
  id: string;
  title: string;
  shortTitle: string;
  enabled: boolean;
  supportsXboxCloud: boolean;
  supportsSaveGarageBridge: boolean;
  badge: string | null;
}

export const DEFAULT_GAME_ID = 'gta6';

export const DEFAULT_SUPPORTED_GAMES: SupportedGame[] = [
  {
    id: 'gta6',
    title: 'Grand Theft Auto VI',
    shortTitle: 'GTA VI',
    enabled: true,
    supportsXboxCloud: true,
    supportsSaveGarageBridge: true,
    badge: null,
  },
  {
    id: 'rdr2',
    title: 'Red Dead Redemption 2',
    shortTitle: 'RDR2',
    enabled: false,
    supportsXboxCloud: false,
    supportsSaveGarageBridge: false,
    badge: 'Coming soon',
  },
  {
    id: 'gtav',
    title: 'Grand Theft Auto V',
    shortTitle: 'GTA V',
    enabled: false,
    supportsXboxCloud: false,
    supportsSaveGarageBridge: false,
    badge: 'Coming soon',
  },
];
