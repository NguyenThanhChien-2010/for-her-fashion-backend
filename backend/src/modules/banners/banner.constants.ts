export const BANNER_POSITIONS = [
  'HOME_HERO',
  'HOME_AO_DAI',
  'HOME_GALLERY',
] as const;

export type BannerPositionValue = (typeof BANNER_POSITIONS)[number];

export const BANNER_LINK_PATTERN = /^(?:\/(?!\/)[^\s]*|https?:\/\/[^\s]+)$/i;
