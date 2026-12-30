export const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Checks whether a value is a trimmed UUID string (case-insensitive, 8-4-4-4-12).
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isUuid(value) {
    return typeof value === 'string' && UUID_PATTERN.test(value.trim());
}

/**
 * Returns true if the string contains ASCII control characters (0x00–0x1F or 0x7F).
 *
 * @param {string} value
 * @returns {boolean}
 */
export function hasControlCharacters(value) {
    return (
        typeof value === 'string' &&
        [...value].some((char) => {
            const code = char.charCodeAt(0);
            return code < 32 || code === 127;
        })
    );
}

/**
 * Strips ASCII control characters (0x00–0x1F and 0x7F) from a string.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function stripControlCharacters(value) {
    return [...String(value)]
        .filter((char) => {
            const code = char.charCodeAt(0);
            return code >= 32 && code !== 127;
        })
        .join('');
}
