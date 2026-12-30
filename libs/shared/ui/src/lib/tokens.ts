export const MIRAGE_TOKENS = {
  surfaceCanvas: '#ffffff',
  surfaceMuted: '#f5f5f7',
  surfaceRail:
    'linear-gradient(180deg, #fff0e7 0%, #feeef2 34%, #f4edfc 64%, #eaedff 100%)',
  surfaceElevated: 'rgba(255, 255, 255, 0.92)',
  inkPrimary: '#141414',
  inkSecondary: '#5f5f64',
  inkMuted: '#6e6e73',
  borderSubtle: 'rgba(0, 0, 0, 0.07)',
  borderHover: 'rgba(0, 0, 0, 0.14)',
  modalRadius: '28px',
  easing: [0.22, 1, 0.36, 1] as const,
} as const;

export const PRIMARY_ACTION_BUTTON_CLASS =
  'bg-gradient-to-br from-blue-500 via-indigo-500 to-violet-600 text-white shadow-[0_6px_18px_-4px_rgba(79,70,229,0.5)] hover:brightness-105';
