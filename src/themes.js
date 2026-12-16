export const VENUE_THEMES = [
  {
    id: 'zomato-crimson',
    name: 'Crimson Bistro',
    badge: 'Modern Food App',
    isDark: false,
    accent: '#E23744',
    bg: '#F4F5F7',
    surface: '#FFFFFF',
    surfaceMuted: '#F3F4F6',
    ink: '#1C1C1C',
    inkMuted: '#696969',
    border: '#E8E8E8',
    accentSoft: '#FFF1F2',
  },
  {
    id: 'lumiere-gold',
    name: 'Lumière Obsidian Gold',
    badge: 'Luxury Dark',
    isDark: true,
    accent: '#E5B869',
    bg: '#090807',
    surface: '#14120F',
    surfaceMuted: '#1F1B15',
    ink: '#FAF6F0',
    inkMuted: '#BFB6A9',
    border: '#2E271C',
    accentSoft: '#221C12',
  },
  {
    id: 'terracotta-warm',
    name: 'Terracotta Roast',
    badge: 'Warm Café',
    isDark: false,
    accent: '#C2410C',
    bg: '#FAF6F0',
    surface: '#FFFFFF',
    surfaceMuted: '#F3ECE2',
    ink: '#1F1612',
    inkMuted: '#64564E',
    border: '#E5DACD',
    accentSoft: '#FFF7ED',
  },
  {
    id: 'saffron-royal',
    name: 'Saffron & Gold',
    badge: 'Royal Dining',
    isDark: false,
    accent: '#B45309',
    bg: '#FDFAF3',
    surface: '#FFFFFF',
    surfaceMuted: '#F5EFE0',
    ink: '#1C1917',
    inkMuted: '#57534E',
    border: '#E7DCC5',
    accentSoft: '#FFFBEB',
  },
  {
    id: 'emerald-botanical',
    name: 'Botanical Sage',
    badge: 'Fresh & Organic',
    isDark: false,
    accent: '#0F766E',
    bg: '#F2F8F5',
    surface: '#FFFFFF',
    surfaceMuted: '#E3F1EB',
    ink: '#0F2922',
    inkMuted: '#426158',
    border: '#CDE2D9',
    accentSoft: '#ECFDF5',
  },
  {
    id: 'midnight-bistro',
    name: 'Midnight Lounge',
    badge: 'Nightlife Dark',
    isDark: true,
    accent: '#F97316',
    bg: '#0F172A',
    surface: '#1E293B',
    surfaceMuted: '#293548',
    ink: '#F8FAFC',
    inkMuted: '#CBD5E1',
    border: '#334155',
    accentSoft: '#2B201B',
  },
  {
    id: 'berry-velvet',
    name: 'Berry Patisserie',
    badge: 'Dessert Bar',
    isDark: false,
    accent: '#BE123C',
    bg: '#FDF6F8',
    surface: '#FFFFFF',
    surfaceMuted: '#F8E8EE',
    ink: '#2A121D',
    inkMuted: '#6D4757',
    border: '#EED4DE',
    accentSoft: '#FFF1F2',
  },
  {
    id: 'ocean-coastal',
    name: 'Coastal Indigo',
    badge: 'Contemporary',
    isDark: false,
    accent: '#1D4ED8',
    bg: '#F3F7FC',
    surface: '#FFFFFF',
    surfaceMuted: '#E5EEF9',
    ink: '#0F172A',
    inkMuted: '#475569',
    border: '#D3E1F4',
    accentSoft: '#EFF6FF',
  },
];

export const LAYOUT_STYLES = [
  { id: 'zomato', name: 'Zomato Cards', desc: 'Photo cards with overlapping ADD button & quick tags' },
  { id: 'editorial', name: 'Editorial Luxury', desc: 'Refined fine-dining rows with serif typography' },
  { id: 'grid', name: 'Visual Tile Grid', desc: '2-column photo grid for cafés & lounges' },
];

export const FONT_STYLES = [
  { id: 'modern', name: 'Modern Sans', family: "'Plus Jakarta Sans', system-ui, sans-serif", display: "'Plus Jakarta Sans', system-ui, sans-serif" },
  { id: 'luxury', name: 'Luxury Serif', family: "'Plus Jakarta Sans', system-ui, sans-serif", display: "'Cormorant Garamond', Georgia, serif" },
  { id: 'rounded', name: 'Soft Rounded', family: "'Nunito', system-ui, sans-serif", display: "'Nunito', system-ui, sans-serif" },
];

export const RADIUS_STYLES = [
  { id: 'soft', name: 'Soft', card: '20px', btn: '12px' },
  { id: 'pill', name: 'Rounded Pill', card: '26px', btn: '999px' },
  { id: 'sharp', name: 'Minimal Sharp', card: '8px', btn: '6px' },
];

export function getVenueTheme(themeId, customAccent) {
  const base = VENUE_THEMES.find((t) => t.id === themeId) || VENUE_THEMES[0];
  return {
    ...base,
    accent: customAccent || base.accent,
  };
}

export function getThemeCssVars(venue) {
  const theme = getVenueTheme(venue?.themeId, venue?.accentColor);
  const font = FONT_STYLES.find((f) => f.id === venue?.fontStyle) || FONT_STYLES[0];
  const radius = RADIUS_STYLES.find((r) => r.id === venue?.radiusStyle) || RADIUS_STYLES[0];

  return {
    '--bg': theme.bg,
    '--surface': theme.surface,
    '--surface-muted': theme.surfaceMuted,
    '--ink': theme.ink,
    '--ink-muted': theme.inkMuted,
    '--border': theme.border,
    '--venue-accent': theme.accent,
    '--accent-soft': theme.accentSoft,
    '--font-body': font.family,
    '--font-heading': font.display,
    '--card-radius': radius.card,
    '--btn-radius': radius.btn,
  };
}

const inrWhole = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const inrDecimal = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(amount) {
  const num = Number(amount) || 0;
  return Number.isInteger(num) ? inrWhole.format(num) : inrDecimal.format(num);
}
