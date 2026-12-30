/**
 * Pure L0 helper that maps each Mirage profile to a deterministic Chromium
 * native window theme color matching `ProfileAvatar`'s 8-color palette.
 * Zero I/O, zero JS injection, zero web-visible fingerprint side effects.
 */

const PROFILE_THEME_PALETTE = [
    { hex: '#3B82F6', skColor: 0xff3b82f6 | 0 }, // blue
    { hex: '#8B5CF6', skColor: 0xff8b5cf6 | 0 }, // violet
    { hex: '#EC4899', skColor: 0xffec4899 | 0 }, // pink
    { hex: '#F97316', skColor: 0xfff97316 | 0 }, // orange
    { hex: '#14B8A6', skColor: 0xff14b8a6 | 0 }, // teal
    { hex: '#06B6D4', skColor: 0xff06b6d4 | 0 }, // cyan
    { hex: '#10B981', skColor: 0xff10b981 | 0 }, // emerald
    { hex: '#6366F1', skColor: 0xff6366f1 | 0 }, // indigo
];

function hashString(input) {
    let hash = 0;
    for (let i = 0; i < input.length; i += 1) {
        hash = (hash * 31 + input.charCodeAt(i)) | 0;
    }
    return Math.abs(hash);
}

/**
 * Resolve the deterministic signed 32-bit ARGB SkColor for a profile.
 * Matches `ProfileAvatar` (`hashString(id || name) % 8`).
 * @param {string} [profileId]
 * @param {string} [profileName]
 * @returns {{ index: number, hex: string, skColor: number }}
 */
export function resolveProfileThemeColor(profileId = '', profileName = '') {
    const seed = String(profileId || profileName || '');
    const index = hashString(seed) % PROFILE_THEME_PALETTE.length;
    const entry = PROFILE_THEME_PALETTE[index];
    return { index, hex: entry.hex, skColor: entry.skColor };
}

function asPlainObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};
}

/**
 * Mutate a parsed Chromium `Default/Preferences` object in place to set:
 * - `profile.name` and `profile.using_default_name = false`
 * - `browser.theme.user_color2` / `color_variant2` / `is_grayscale2`
 *   (only when the user has not installed a third-party theme extension).
 *
 * @param {Record<string, any>} prefs
 * @param {{ profileId?: string, profileName?: string }} options
 * @returns {{ color: { index: number, hex: string, skColor: number }, themeApplied: boolean }}
 */
export function applyChromeProfileIdentityAndTheme(
    prefs,
    { profileId = '', profileName = '' } = {},
) {
    const trimmedName =
        typeof profileName === 'string' ? profileName.trim().slice(0, 64) : '';
    if (trimmedName) {
        const existingProfile = asPlainObject(prefs.profile);
        prefs.profile = {
            ...existingProfile,
            name: trimmedName,
            using_default_name: false,
        };
    }

    const color = resolveProfileThemeColor(profileId, trimmedName);
    const hasCustomThemeExtension = Boolean(
        asPlainObject(asPlainObject(prefs.extensions).theme).id,
    );
    if (hasCustomThemeExtension) {
        return { color, themeApplied: false };
    }

    const existingBrowser = asPlainObject(prefs.browser);
    const existingTheme = asPlainObject(existingBrowser.theme);
    prefs.browser = {
        ...existingBrowser,
        theme: {
            ...existingTheme,
            user_color2: color.skColor,
            color_variant2: 1,
            is_grayscale2: false,
        },
    };
    return { color, themeApplied: true };
}
