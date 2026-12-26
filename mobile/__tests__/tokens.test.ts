import {
  createTheme,
  DARK_COLORS,
  LIGHT_COLORS,
  motion,
  spacing,
  touchTargets,
  typography,
  type ThemeColors,
} from '@/theme';
import { defaultAppState } from '@/domain';

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((value) =>
    value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(foreground: string, background: string): number {
  const [lighter, darker] = [relativeLuminance(foreground), relativeLuminance(background)].sort(
    (a, b) => b - a
  );
  return (lighter + 0.05) / (darker + 0.05);
}

function compositeOver(rgba: string, background: string): string {
  const match = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(rgba);
  if (!match) throw new Error(`Couleur rgba attendue : ${rgba}`);
  const alpha = Number(match[4]);
  const backgroundChannels = [1, 3, 5].map((offset) =>
    parseInt(background.slice(offset, offset + 2), 16)
  );
  const channels = [Number(match[1]), Number(match[2]), Number(match[3])].map((channel, index) => {
    const bg = backgroundChannels[index] ?? 0;
    return Math.round(channel * alpha + bg * (1 - alpha));
  });
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

function opaquePairs(colors: ThemeColors): [string, string][] {
  return [
    [colors.text, colors.bg],
    [colors.text, colors.surface],
    [colors.text, colors.surface2],
    [colors.text2, colors.bg],
    [colors.text2, colors.surface],
    [colors.text2, colors.surface2],
    [colors.text3, colors.bg],
    [colors.text3, colors.surface],
    [colors.text3, colors.surface2],
    [colors.accentContrast, colors.accentFill],
    [colors.accentContrast, colors.accentFillHover],
    [colors.accentInk, colors.surface],
    [colors.accentInk, colors.surface2],
    [colors.accentInk, colors.accentSoft],
    [colors.accentContrast, colors.segPill],
    [colors.text2, colors.segBg],
    [colors.text3, colors.segBg],
    [colors.danger, colors.surface],
    [colors.danger, colors.surface2],
    [colors.danger, colors.dangerSoft],
    [colors.heroText, colors.heroA],
    [colors.heroText, colors.heroB],
    [colors.heroEyebrow, colors.heroA],
    [colors.heroEyebrow, colors.heroB],
    [colors.heroAccent, colors.heroA],
    [colors.heroButtonInk, colors.heroButton],
  ];
}

describe('tokens du design system', () => {
  it('reprend les palettes monochromes claire et sombre', () => {
    expect(LIGHT_COLORS.bg).toBe('#FFFFFF');
    expect(LIGHT_COLORS.surface).toBe('#F4F4F6');
    expect(LIGHT_COLORS.text).toBe('#0A0A0B');
    expect(LIGHT_COLORS.accent).toBe('#111113');
    expect(LIGHT_COLORS.accentFill).toBe('#111113');
    expect(LIGHT_COLORS.accentContrast).toBe('#FFFFFF');
    expect(LIGHT_COLORS.heroA).toBe('#111113');
    expect(LIGHT_COLORS.heroB).toBe('#1D1D21');

    expect(DARK_COLORS.bg).toBe('#000000');
    expect(DARK_COLORS.surface).toBe('#151517');
    expect(DARK_COLORS.text).toBe('#FFFFFF');
    expect(DARK_COLORS.accent).toBe('#FFFFFF');
    expect(DARK_COLORS.accentFill).toBe('#FFFFFF');
    expect(DARK_COLORS.accentInk).toBe('#FFFFFF');
    expect(DARK_COLORS.accentContrast).toBe('#0A0A0B');
    expect(DARK_COLORS.success).toBe('#FFFFFF');
    expect(DARK_COLORS.segPill).toBe('#FFFFFF');
    expect(DARK_COLORS.heroButton).toBe('#FFFFFF');
    expect(DARK_COLORS.heroA).toBe('#111113');
    expect(DARK_COLORS.heroB).toBe('#1D1D21');
  });

  it('garantit un contraste AA (4,5:1) pour les encres dans les deux thèmes', () => {
    const palettes = [
      LIGHT_COLORS,
      DARK_COLORS,
      createTheme('light', { highContrast: true }).colors,
      createTheme('dark', { highContrast: true }).colors,
    ];
    for (const colors of palettes) {
      for (const [foreground, background] of opaquePairs(colors)) {
        expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('garantit un contraste non textuel (3:1) de lineStrong sombre sur les surfaces', () => {
    expect(DARK_COLORS.lineStrong).toBe('rgba(255, 255, 255, 0.34)');
    for (const surface of [DARK_COLORS.surface, DARK_COLORS.surface2]) {
      const border = compositeOver(DARK_COLORS.lineStrong, surface);
      expect(contrast(border, surface)).toBeGreaterThanOrEqual(3);
    }
  });

  it('définit le thème sombre comme préférence par défaut', () => {
    expect(defaultAppState().settings.theme).toBe('dark');
  });

  it('renforce les bordures et encres en contraste élevé', () => {
    const light = createTheme('light', { highContrast: true });
    const dark = createTheme('dark', { highContrast: true });

    expect(light.colors.line).toBe('rgba(10, 10, 11, 0.24)');
    expect(light.colors.lineStrong).toBe('rgba(10, 10, 11, 0.42)');
    expect(light.colors.text2).toBe('#3F3F44');
    expect(light.colors.tabBg).toBe('#FFFFFF');
    expect(dark.colors.line).toBe('rgba(255, 255, 255, 0.22)');
    expect(dark.colors.lineStrong).toBe('rgba(255, 255, 255, 0.4)');
    expect(dark.colors.text2).toBe('#C9C9CE');
    expect(dark.colors.tabBg).toBe('#151517');
  });

  it('définit les cibles tactiles minimales à 44 pt et une échelle typographique complète', () => {
    expect(touchTargets.min).toBe(44);
    expect(touchTargets.button).toBeGreaterThanOrEqual(44);
    expect(touchTargets.tab).toBeGreaterThanOrEqual(44);
    expect(typography.pageTitle.fontWeight).toBe('800');
    expect(typography.pageTitle.fontSize).toBeGreaterThanOrEqual(38);
    expect(typography.heroTitle.fontSize).toBeGreaterThanOrEqual(34);
    expect(typography.title.fontWeight).toBe('800');
    expect(typography.eyebrow.fontWeight).toBe('700');
    expect(typography.eyebrow.textTransform).toBe('uppercase');
    expect(typography.tabLabel.fontSize).toBe(14);
    expect(spacing[16]).toBe(16);
    expect(motion.durations.base).toBe(200);
    expect(motion.easing.out).toEqual([0.22, 1, 0.36, 1]);
    expect(motion.springs.tabIndicator.damping).toBeGreaterThan(0);
  });
});
