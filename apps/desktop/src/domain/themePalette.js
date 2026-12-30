/** Read both current preferences and earlier desktop palette names. */
export function normalizeThemePalette(value) {
    if (value === 'neutral') return 'neutral';
    if (value === 'mirage' || value === 'blue' || value === 'sage') return 'mirage';
    return undefined;
}

/** Match the renderer shell before its first paint and when the appearance changes. */
export function getNativeWindowColors(platform, isDark, palette, forcedColors) {
    const mirage = normalizeThemePalette(palette) === 'mirage';
    let backgroundColor = '#00000000';
    if (mirage) backgroundColor = '#101f40';
    else if (platform === 'linux') backgroundColor = isDark ? '#181818' : '#f3f3f3';

    return {
        backgroundColor: forcedColors?.background ?? backgroundColor,
        titleBarOverlay: {
            color: '#00000000',
            symbolColor: forcedColors?.foreground ?? (mirage ? '#f2f7fa' : isDark ? '#e8e8e8' : '#1b1b1b'),
            height: 48,
        },
    };
}
