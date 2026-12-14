export type LogoPlacement =
  | 'landing_navbar'
  | 'footer'
  | 'workspace_header'
  | 'workspace_menu'
  | 'auth'
  | 'password_reset';

export interface BrandLogoConfig {
  imageUrl: string | null;
  offsetX: number;
  offsetY: number;
  scale: number;
  version: number;
}

const PLACEMENTS: LogoPlacement[] = [
  'landing_navbar',
  'footer',
  'workspace_header',
  'workspace_menu',
  'auth',
  'password_reset',
];

export function isLogoPlacement(value: string): value is LogoPlacement {
  return PLACEMENTS.includes(value as LogoPlacement);
}
