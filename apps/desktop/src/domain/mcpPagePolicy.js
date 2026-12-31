/**
 * Pure MCP Multi-Profile Page Automation Policy (Layer 0 Domain Core).
 *
 * Zero I/O, zero Electron, zero ws, zero SQLite. Validates arguments for
 * batch_profiles and page_* MCP tools, builds DOM snapshot / ref-resolution
 * scripts, maps keyboard key descriptors, and chunks text so Guarded CDP
 * input shaping stays within MAX_CDP_HUMANIZE_INSERT_CHARS.
 */
import {
    createValidationError,
    validateProfileAction,
    validateUuid,
} from './automationPolicy.js';
import { hasControlCharacters } from './identifierPolicy.js';
import { resolveUsKeyboardKeySpec } from './humanTypingPolicy.js';

export const DEFAULT_PAGE_IDLE_TIMEOUT_MS = 60000;
export const DEFAULT_PAGE_COMMAND_TIMEOUT_MS = 20000;
export const MAX_BATCH_PROFILES = 20;
export const MAX_TYPE_CHUNK_CHARS = 180;

const REF_RE = /^e\d+$/;

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function checkAllowedKeys(obj, allowedKeys) {
    const allowed = new Set(allowedKeys);
    const unknownKeys = Object.keys(obj).filter((k) => !allowed.has(k));
    if (unknownKeys.length > 0) {
        throw createValidationError(
            `Unknown parameter(s): ${unknownKeys.join(', ')}`,
            'INVALID_INPUT',
            400,
            { unknownKeys, allowedKeys: [...allowedKeys] },
        );
    }
}

function validateSelector(args) {
    const profileId =
        args.profileId === undefined || args.profileId === null || args.profileId === ''
            ? undefined
            : validateUuid(args.profileId, 'profileId');
    const name =
        args.name === undefined || args.name === null || args.name === ''
            ? undefined
            : typeof args.name === 'string'
              ? args.name.trim()
              : null;
    if (name === null || (name !== undefined && name.length > 120)) {
        throw createValidationError(
            'name must be a non-empty string up to 120 characters',
            'INVALID_INPUT',
            400,
        );
    }
    if (Boolean(profileId) === Boolean(name)) {
        throw createValidationError(
            'Exactly one of profileId or name is required',
            'INVALID_INPUT',
            400,
        );
    }
    return { profileId, name };
}

function validateOptionalTargetId(raw) {
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (typeof raw !== 'string' || !raw.trim() || raw.trim().length > 256) {
        throw createValidationError(
            'targetId must be a non-empty string up to 256 characters',
            'INVALID_INPUT',
            400,
        );
    }
    return raw.trim();
}

function validateOptionalAgentId(raw) {
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (typeof raw !== 'string') {
        throw createValidationError(
            'agentId must be a string up to 80 characters',
            'INVALID_INPUT',
            400,
        );
    }
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 80 || hasControlCharacters(trimmed)) {
        throw createValidationError(
            'agentId must be 1 to 80 printable characters',
            'INVALID_INPUT',
            400,
        );
    }
    return trimmed;
}

function validateOptionalRef(raw) {
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (typeof raw !== 'string' || !REF_RE.test(raw.trim())) {
        throw createValidationError(
            'ref must match snapshot format like "e1"',
            'INVALID_INPUT',
            400,
        );
    }
    return raw.trim();
}

function validateOptionalCssSelector(raw) {
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (typeof raw !== 'string' || !raw.trim() || raw.trim().length > 500) {
        throw createValidationError(
            'selector must be a non-empty string up to 500 characters',
            'INVALID_INPUT',
            400,
        );
    }
    return raw.trim();
}

function validateHttpUrl(raw, fieldName = 'url', { allowAboutBlank = false } = {}) {
    if (typeof raw !== 'string' || !raw.trim()) {
        throw createValidationError(
            `${fieldName} must be a non-empty URL string`,
            'INVALID_INPUT',
            400,
        );
    }
    const trimmed = raw.trim();
    if (trimmed.length > 4096) {
        throw createValidationError(
            `${fieldName} exceeds maximum length`,
            'INVALID_INPUT',
            400,
        );
    }
    if (allowAboutBlank && trimmed === 'about:blank') {
        return 'about:blank';
    }
    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw createValidationError(
            `${fieldName} must be a valid http:// or https:// URL`,
            'INVALID_INPUT',
            400,
        );
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw createValidationError(
            `${fieldName} must use http:// or https:// protocol`,
            'INVALID_INPUT',
            400,
        );
    }
    return parsed.toString();
}

function validateBoundedInt(raw, fieldName, min, max, defaultValue) {
    if (raw === undefined || raw === null) return defaultValue;
    if (!Number.isInteger(raw) || raw < min || raw > max) {
        throw createValidationError(
            `${fieldName} must be an integer between ${min} and ${max}`,
            'INVALID_INPUT',
            400,
        );
    }
    return raw;
}

export function validateBatchProfilesArgs(raw = {}) {
    if (!isPlainObject(raw)) {
        throw createValidationError(
            'batch_profiles arguments must be an object',
            'INVALID_INPUT',
            400,
        );
    }
    checkAllowedKeys(raw, [
        'action',
        'profiles',
        'concurrency',
        'background',
        'clearCache',
        'force',
    ]);
    const action = typeof raw.action === 'string' ? raw.action.trim() : '';
    if (action !== 'start' && action !== 'stop') {
        throw createValidationError(
            'action must be "start" or "stop"',
            'INVALID_INPUT',
            400,
        );
    }
    if (
        !Array.isArray(raw.profiles) ||
        raw.profiles.length === 0 ||
        raw.profiles.length > MAX_BATCH_PROFILES
    ) {
        throw createValidationError(
            `profiles must be an array of 1 to ${MAX_BATCH_PROFILES} profile names or selectors`,
            'INVALID_INPUT',
            400,
        );
    }
    const selectors = raw.profiles.map((item) => {
        if (typeof item === 'string') {
            return validateProfileAction({ name: item }, action === 'start');
        }
        if (!isPlainObject(item)) {
            throw createValidationError(
                'Each entry in profiles must be a profile name string or { profileId | name } object',
                'INVALID_INPUT',
                400,
            );
        }
        return validateProfileAction(
            {
                ...(item.profileId !== undefined ? { profileId: item.profileId } : {}),
                ...(item.name !== undefined ? { name: item.name } : {}),
                ...(action === 'start'
                    ? {
                          setActive: false,
                          ...(typeof raw.background === 'boolean'
                              ? { background: raw.background }
                              : {}),
                      }
                    : {
                          ...(raw.clearCache ? { clearCache: true } : {}),
                          ...(raw.force ? { force: true } : {}),
                      }),
            },
            action === 'start',
        );
    });
    const concurrency = validateBoundedInt(raw.concurrency, 'concurrency', 1, 10, 4);
    const background = raw.background === undefined ? true : raw.background;
    if (typeof background !== 'boolean') {
        throw createValidationError('background must be a boolean', 'INVALID_INPUT', 400);
    }
    const clearCache = raw.clearCache === undefined ? false : raw.clearCache;
    if (typeof clearCache !== 'boolean') {
        throw createValidationError('clearCache must be a boolean', 'INVALID_INPUT', 400);
    }
    const force = raw.force === undefined ? false : raw.force;
    if (typeof force !== 'boolean') {
        throw createValidationError('force must be a boolean', 'INVALID_INPUT', 400);
    }
    const normalizedProfiles = selectors.map((sel) => ({
        profileId: sel.profileId,
        name: sel.name,
        ...(action === 'start'
            ? { setActive: false, explicitSetActive: false, background }
            : {
                  ...(clearCache ? { clearCache: true } : {}),
                  ...(force ? { force: true } : {}),
              }),
    }));
    return {
        action,
        profiles: normalizedProfiles,
        concurrency,
        background,
        clearCache,
        force,
    };
}

export function validatePageTabsArgs(raw = {}) {
    if (!isPlainObject(raw)) {
        throw createValidationError('page_tabs arguments must be an object', 'INVALID_INPUT', 400);
    }
    checkAllowedKeys(raw, ['profileId', 'name', 'action', 'targetId', 'url', 'agentId', 'force']);
    const selector = validateSelector(raw);
    const agentId = validateOptionalAgentId(raw.agentId);
    const action = raw.action === undefined || raw.action === '' ? 'list' : String(raw.action).trim();
    if (!['list', 'new', 'select', 'close', 'release'].includes(action)) {
        throw createValidationError(
            'action must be one of: list, new, select, close, release',
            'INVALID_INPUT',
            400,
        );
    }
    const targetId = validateOptionalTargetId(raw.targetId);
    if ((action === 'select' || action === 'close') && !targetId) {
        throw createValidationError(
            `targetId is required when action is "${action}"`,
            'INVALID_INPUT',
            400,
        );
    }
    const url =
        action === 'new' && raw.url !== undefined && raw.url !== null && raw.url !== ''
            ? validateHttpUrl(raw.url, 'url', { allowAboutBlank: true })
            : undefined;
    const force = raw.force === undefined ? false : raw.force;
    if (typeof force !== 'boolean') {
        throw createValidationError('force must be a boolean', 'INVALID_INPUT', 400);
    }
    return { ...selector, agentId, action, targetId, url, force };
}

export function validatePageNavigateArgs(raw = {}) {
    if (!isPlainObject(raw)) {
        throw createValidationError('page_navigate arguments must be an object', 'INVALID_INPUT', 400);
    }
    checkAllowedKeys(raw, ['profileId', 'name', 'targetId', 'action', 'url', 'waitUntil', 'timeoutMs', 'agentId']);
    const selector = validateSelector(raw);
    const agentId = validateOptionalAgentId(raw.agentId);
    const targetId = validateOptionalTargetId(raw.targetId);
    const action = raw.action === undefined || raw.action === '' ? 'goto' : String(raw.action).trim();
    if (!['goto', 'back', 'forward', 'reload'].includes(action)) {
        throw createValidationError(
            'action must be one of: goto, back, forward, reload',
            'INVALID_INPUT',
            400,
        );
    }
    const url =
        action === 'goto'
            ? validateHttpUrl(raw.url, 'url')
            : undefined;
    const waitUntil =
        raw.waitUntil === undefined || raw.waitUntil === ''
            ? 'load'
            : String(raw.waitUntil).trim();
    if (!['load', 'domcontentloaded', 'none'].includes(waitUntil)) {
        throw createValidationError(
            'waitUntil must be one of: load, domcontentloaded, none',
            'INVALID_INPUT',
            400,
        );
    }
    const timeoutMs = validateBoundedInt(raw.timeoutMs, 'timeoutMs', 1000, 60000, 15000);
    return { ...selector, agentId, targetId, action, url, waitUntil, timeoutMs };
}

export function validatePageSnapshotArgs(raw = {}) {
    if (!isPlainObject(raw)) {
        throw createValidationError('page_snapshot arguments must be an object', 'INVALID_INPUT', 400);
    }
    checkAllowedKeys(raw, ['profileId', 'name', 'targetId', 'maxElements', 'maxTextChars', 'selector', 'agentId']);
    const profileSel = validateSelector(raw);
    const agentId = validateOptionalAgentId(raw.agentId);
    const targetId = validateOptionalTargetId(raw.targetId);
    const maxElements = validateBoundedInt(raw.maxElements, 'maxElements', 10, 300, 120);
    const maxTextChars = validateBoundedInt(raw.maxTextChars, 'maxTextChars', 200, 20000, 4000);
    const selector = validateOptionalCssSelector(raw.selector);
    return { ...profileSel, agentId, targetId, maxElements, maxTextChars, selector };
}

export function validatePageClickArgs(raw = {}) {
    if (!isPlainObject(raw)) {
        throw createValidationError('page_click arguments must be an object', 'INVALID_INPUT', 400);
    }
    checkAllowedKeys(raw, ['profileId', 'name', 'targetId', 'ref', 'selector', 'x', 'y', 'button', 'clickCount', 'agentId']);
    const profileSel = validateSelector(raw);
    const agentId = validateOptionalAgentId(raw.agentId);
    const targetId = validateOptionalTargetId(raw.targetId);
    const ref = validateOptionalRef(raw.ref);
    const selector = validateOptionalCssSelector(raw.selector);
    const hasCoords = raw.x !== undefined || raw.y !== undefined;
    let x;
    let y;
    if (hasCoords) {
        if (
            typeof raw.x !== 'number' ||
            !Number.isFinite(raw.x) ||
            raw.x < 0 ||
            typeof raw.y !== 'number' ||
            !Number.isFinite(raw.y) ||
            raw.y < 0
        ) {
            throw createValidationError(
                'x and y must both be finite non-negative numbers',
                'INVALID_INPUT',
                400,
            );
        }
        x = Math.round(raw.x);
        y = Math.round(raw.y);
    }
    if (!ref && !selector && !hasCoords) {
        throw createValidationError(
            'Provide one target: ref (e.g. "e1"), selector, or x/y coordinates',
            'INVALID_INPUT',
            400,
        );
    }
    const button = raw.button === undefined || raw.button === '' ? 'left' : String(raw.button).trim();
    if (!['left', 'right', 'middle'].includes(button)) {
        throw createValidationError('button must be left, right, or middle', 'INVALID_INPUT', 400);
    }
    const clickCount = validateBoundedInt(raw.clickCount, 'clickCount', 1, 2, 1);
    return { ...profileSel, agentId, targetId, ref, selector, x, y, button, clickCount };
}

export function validatePageTypeArgs(raw = {}) {
    if (!isPlainObject(raw)) {
        throw createValidationError('page_type arguments must be an object', 'INVALID_INPUT', 400);
    }
    checkAllowedKeys(raw, ['profileId', 'name', 'targetId', 'ref', 'selector', 'text', 'key', 'clear', 'submit', 'agentId']);
    const profileSel = validateSelector(raw);
    const agentId = validateOptionalAgentId(raw.agentId);
    const targetId = validateOptionalTargetId(raw.targetId);
    const ref = validateOptionalRef(raw.ref);
    const selector = validateOptionalCssSelector(raw.selector);
    let text;
    if (raw.text !== undefined && raw.text !== null) {
        if (typeof raw.text !== 'string' || raw.text.length > 10000) {
            throw createValidationError(
                'text must be a string up to 10000 characters',
                'INVALID_INPUT',
                400,
            );
        }
        text = raw.text;
    }
    let key;
    if (raw.key !== undefined && raw.key !== null && raw.key !== '') {
        if (typeof raw.key !== 'string' || !raw.key.trim()) {
            throw createValidationError('key must be a non-empty string', 'INVALID_INPUT', 400);
        }
        key = raw.key.trim();
        resolveKeyboardKeyDescriptor(key);
    }
    const clear = raw.clear === undefined ? false : raw.clear;
    if (typeof clear !== 'boolean') {
        throw createValidationError('clear must be a boolean', 'INVALID_INPUT', 400);
    }
    const submit = raw.submit === undefined ? false : raw.submit;
    if (typeof submit !== 'boolean') {
        throw createValidationError('submit must be a boolean', 'INVALID_INPUT', 400);
    }
    if (text === undefined && !key && !clear && !submit) {
        throw createValidationError(
            'Provide at least one of text, key, clear: true, or submit: true',
            'INVALID_INPUT',
            400,
        );
    }
    return { ...profileSel, agentId, targetId, ref, selector, text, key, clear, submit };
}

export function validatePageScrollArgs(raw = {}) {
    if (!isPlainObject(raw)) {
        throw createValidationError('page_scroll arguments must be an object', 'INVALID_INPUT', 400);
    }
    checkAllowedKeys(raw, ['profileId', 'name', 'targetId', 'direction', 'amount', 'ref', 'selector', 'x', 'y', 'agentId']);
    const profileSel = validateSelector(raw);
    const agentId = validateOptionalAgentId(raw.agentId);
    const targetId = validateOptionalTargetId(raw.targetId);
    const direction = raw.direction === undefined || raw.direction === '' ? 'down' : String(raw.direction).trim();
    if (!['down', 'up', 'left', 'right'].includes(direction)) {
        throw createValidationError(
            'direction must be one of: down, up, left, right',
            'INVALID_INPUT',
            400,
        );
    }
    const amount = raw.amount === undefined || raw.amount === null ? 600 : raw.amount;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 50 || amount > 5000) {
        throw createValidationError(
            'amount must be a finite number between 50 and 5000',
            'INVALID_INPUT',
            400,
        );
    }
    const ref = validateOptionalRef(raw.ref);
    const selector = validateOptionalCssSelector(raw.selector);
    let x;
    let y;
    if (raw.x !== undefined || raw.y !== undefined) {
        if (
            typeof raw.x !== 'number' ||
            !Number.isFinite(raw.x) ||
            raw.x < 0 ||
            typeof raw.y !== 'number' ||
            !Number.isFinite(raw.y) ||
            raw.y < 0
        ) {
            throw createValidationError(
                'x and y must both be finite non-negative numbers',
                'INVALID_INPUT',
                400,
            );
        }
        x = Math.round(raw.x);
        y = Math.round(raw.y);
    }
    return { ...profileSel, agentId, targetId, direction, amount: Math.round(amount), ref, selector, x, y };
}

export function validatePageScreenshotArgs(raw = {}) {
    if (!isPlainObject(raw)) {
        throw createValidationError('page_screenshot arguments must be an object', 'INVALID_INPUT', 400);
    }
    checkAllowedKeys(raw, ['profileId', 'name', 'targetId', 'format', 'quality', 'fullPage', 'agentId']);
    const profileSel = validateSelector(raw);
    const agentId = validateOptionalAgentId(raw.agentId);
    const targetId = validateOptionalTargetId(raw.targetId);
    const format = raw.format === undefined || raw.format === '' ? 'png' : String(raw.format).trim();
    if (format !== 'png' && format !== 'jpeg') {
        throw createValidationError('format must be "png" or "jpeg"', 'INVALID_INPUT', 400);
    }
    const quality = validateBoundedInt(raw.quality, 'quality', 10, 100, 80);
    const fullPage = raw.fullPage === undefined ? false : raw.fullPage;
    if (typeof fullPage !== 'boolean') {
        throw createValidationError('fullPage must be a boolean', 'INVALID_INPUT', 400);
    }
    return { ...profileSel, agentId, targetId, format, quality, fullPage };
}

export function validatePageEvalArgs(raw = {}) {
    if (!isPlainObject(raw)) {
        throw createValidationError('page_eval arguments must be an object', 'INVALID_INPUT', 400);
    }
    checkAllowedKeys(raw, ['profileId', 'name', 'targetId', 'expression', 'awaitPromise', 'agentId']);
    const profileSel = validateSelector(raw);
    const agentId = validateOptionalAgentId(raw.agentId);
    const targetId = validateOptionalTargetId(raw.targetId);
    if (
        typeof raw.expression !== 'string' ||
        !raw.expression.trim() ||
        raw.expression.length > 16000
    ) {
        throw createValidationError(
            'expression must be a non-empty string up to 16000 characters',
            'INVALID_INPUT',
            400,
        );
    }
    const awaitPromise = raw.awaitPromise === undefined ? true : raw.awaitPromise;
    if (typeof awaitPromise !== 'boolean') {
        throw createValidationError('awaitPromise must be a boolean', 'INVALID_INPUT', 400);
    }
    return { ...profileSel, agentId, targetId, expression: raw.expression, awaitPromise };
}

const NAMED_KEYS = {
    Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' },
    Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 },
    Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 },
    Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 },
    Delete: { key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46, nativeVirtualKeyCode: 46 },
    ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38, nativeVirtualKeyCode: 38 },
    ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 },
    ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37 },
    ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 },
    Home: { key: 'Home', code: 'Home', windowsVirtualKeyCode: 36, nativeVirtualKeyCode: 36 },
    End: { key: 'End', code: 'End', windowsVirtualKeyCode: 35, nativeVirtualKeyCode: 35 },
    PageUp: { key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33, nativeVirtualKeyCode: 33 },
    PageDown: { key: 'PageDown', code: 'PageDown', windowsVirtualKeyCode: 34, nativeVirtualKeyCode: 34 },
    Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32, text: ' ' },
};

export function resolveKeyboardKeyDescriptor(rawKey) {
    const key = typeof rawKey === 'string' ? rawKey : '';
    if (NAMED_KEYS[key]) {
        return { ...NAMED_KEYS[key] };
    }
    const chars = Array.from(key);
    if (chars.length === 1) {
        const spec = resolveUsKeyboardKeySpec(chars[0]);
        if (spec) {
            return {
                key: spec.key,
                code: spec.code,
                windowsVirtualKeyCode: spec.windowsVirtualKeyCode,
                nativeVirtualKeyCode: spec.nativeVirtualKeyCode,
                text: spec.text ?? chars[0],
            };
        }
    }
    throw createValidationError(
        `Unsupported key "${key}". Supported: ${Object.keys(NAMED_KEYS).join(', ')} or a single US keyboard character.`,
        'INVALID_INPUT',
        400,
    );
}

export function chunkTextForHumanizedInsert(text, maxChars = MAX_TYPE_CHUNK_CHARS) {
    if (!text) return [];
    const limit = Math.max(1, Math.min(240, Number(maxChars) || MAX_TYPE_CHUNK_CHARS));
    const codePoints = Array.from(String(text));
    const chunks = [];
    for (let i = 0; i < codePoints.length; i += limit) {
        chunks.push(codePoints.slice(i, i + limit).join(''));
    }
    return chunks;
}

export function buildDomSnapshotScript({
    maxElements = 120,
    maxTextChars = 4000,
    selector = '',
} = {}) {
    const opts = JSON.stringify({
        maxElements,
        maxTextChars,
        selector: selector || '',
    });
    return `(() => {
        const opts = ${opts};
        const REF_KEY = Symbol.for('mirage.snapshot.refs');
        const refMap = new Map();
        globalThis[REF_KEY] = refMap;

        const INTERACTIVE_SELECTOR = [
            'a[href]',
            'button',
            'input',
            'textarea',
            'select',
            'summary',
            '[role="button"]',
            '[role="link"]',
            '[role="textbox"]',
            '[role="searchbox"]',
            '[role="checkbox"]',
            '[role="radio"]',
            '[role="tab"]',
            '[role="menuitem"]',
            '[role="combobox"]',
            '[role="option"]',
            '[role="switch"]',
            '[contenteditable="true"]',
            '[contenteditable=""]',
        ].join(',');

        const rootNode = opts.selector ? document.querySelector(opts.selector) : document;
        if (opts.selector && !rootNode) {
            return {
                url: location.href,
                title: document.title || '',
                viewport: { width: window.innerWidth || 0, height: window.innerHeight || 0 },
                elementCount: 0,
                truncated: false,
                elements: [],
                textPreview: '',
                error: 'Selector not found: ' + opts.selector,
            };
        }

        const isVisible = (el) => {
            if (!el || typeof el.getBoundingClientRect !== 'function') return false;
            const style = getComputedStyle(el);
            if (!style || style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
                return false;
            }
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        };

        const norm = (s, limit = 120) => {
            const cleaned = String(s || '').replace(/\\s+/g, ' ').trim();
            return cleaned.length > limit ? cleaned.slice(0, limit) + '…' : cleaned;
        };

        const getLabel = (el) => {
            const aria = el.getAttribute && el.getAttribute('aria-label');
            if (aria) return norm(aria);
            if (el.id) {
                const lbl = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
                if (lbl && lbl.innerText) return norm(lbl.innerText);
            }
            const title = el.getAttribute && el.getAttribute('title');
            const placeholder = el.getAttribute && el.getAttribute('placeholder');
            const text = el.innerText || el.textContent || '';
            if (norm(text)) return norm(text);
            if (placeholder) return norm(placeholder);
            if (title) return norm(title);
            return '';
        };

        const collected = [];
        const seen = new Set();
        let truncated = false;

        const visit = (node) => {
            if (!node || typeof node.querySelectorAll !== 'function') return;
            const matches = node.querySelectorAll(INTERACTIVE_SELECTOR);
            for (const el of matches) {
                if (seen.has(el)) continue;
                seen.add(el);
                if (!isVisible(el)) continue;
                if (collected.length >= opts.maxElements) {
                    truncated = true;
                    return;
                }
                const ref = 'e' + (collected.length + 1);
                refMap.set(ref, el);
                const tag = (el.tagName || '').toLowerCase();
                const role = (el.getAttribute && el.getAttribute('role')) || '';
                const type = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : '';
                const label = getLabel(el);
                const rect = el.getBoundingClientRect();
                const entry = {
                    ref,
                    tag,
                    ...(role ? { role } : {}),
                    ...(type ? { type } : {}),
                    ...(label ? { label } : {}),
                    x: Math.round(rect.left + rect.width / 2),
                    y: Math.round(rect.top + rect.height / 2),
                };
                if (tag === 'input' && type === 'password') {
                    entry.value = el.value ? '[redacted]' : '';
                } else if (tag === 'input' || tag === 'textarea' || tag === 'select') {
                    const val = norm(el.value, 80);
                    if (val) entry.value = val;
                }
                if (tag === 'a' && el.getAttribute('href')) {
                    entry.href = norm(el.getAttribute('href'), 120);
                }
                if (el.disabled) entry.disabled = true;
                if (type === 'checkbox' || type === 'radio') entry.checked = Boolean(el.checked);
                collected.push(entry);
            }
            const all = node.querySelectorAll('*');
            for (const el of all) {
                if (el.shadowRoot) {
                    visit(el.shadowRoot);
                    if (truncated) return;
                }
            }
        };

        visit(rootNode);

        const bodyTextSource = opts.selector
            ? (rootNode.innerText || rootNode.textContent || '')
            : (document.body ? (document.body.innerText || document.body.textContent || '') : '');
        const textPreview = String(bodyTextSource).replace(/\\n{3,}/g, '\\n\\n').trim().slice(0, opts.maxTextChars);

        return {
            url: location.href,
            title: document.title || '',
            viewport: { width: window.innerWidth || 0, height: window.innerHeight || 0 },
            elementCount: collected.length,
            truncated,
            elements: collected,
            textPreview,
        };
    })()`;
}

export function buildResolveTargetPointScript({ ref = '', selector = '' } = {}) {
    const opts = JSON.stringify({ ref: ref || '', selector: selector || '' });
    return `(() => {
        const opts = ${opts};
        let el = null;
        if (opts.ref) {
            const refMap = globalThis[Symbol.for('mirage.snapshot.refs')];
            if (!refMap || typeof refMap.get !== 'function') {
                return { ok: false, reason: 'No active snapshot refs. Call page_snapshot first.' };
            }
            el = refMap.get(opts.ref) || null;
            if (!el) {
                return { ok: false, reason: 'Unknown ref "' + opts.ref + '". Call page_snapshot again.' };
            }
            if (!el.isConnected) {
                return { ok: false, reason: 'Element "' + opts.ref + '" is detached. Call page_snapshot again.' };
            }
        } else if (opts.selector) {
            el = document.querySelector(opts.selector);
            if (!el) {
                return { ok: false, reason: 'Element not found for selector: ' + opts.selector };
            }
        } else {
            return { ok: false, reason: 'Missing target ref or selector' };
        }
        if (typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        }
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
            return { ok: false, reason: 'Target element has zero visible bounding box' };
        }
        return {
            ok: true,
            x: Math.round(rect.left + rect.width / 2),
            y: Math.round(rect.top + rect.height / 2),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            tag: (el.tagName || '').toLowerCase(),
            disabled: Boolean(el.disabled),
        };
    })()`;
}

export function formatSnapshotCompactText(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') {
        return '';
    }
    const lines = [
        `URL: ${snapshot.url || ''}`,
        `Title: ${snapshot.title || ''}`,
        `Viewport: ${snapshot.viewport?.width || 0}x${snapshot.viewport?.height || 0}`,
    ];
    if (snapshot.error) {
        lines.push(`Error: ${snapshot.error}`);
    }
    const elements = Array.isArray(snapshot.elements) ? snapshot.elements : [];
    if (elements.length > 0) {
        lines.push(`Interactive Elements (${elements.length}${snapshot.truncated ? ', truncated' : ''}):`);
        for (const el of elements) {
            const rolePart = el.role || el.tag || 'el';
            const typePart = el.type ? `[${el.type}]` : '';
            const labelPart = el.label ? ` "${el.label}"` : '';
            const valPart = el.value !== undefined && el.value !== '' ? ` value="${el.value}"` : '';
            const checkedPart = el.checked ? ' [checked]' : '';
            const disabledPart = el.disabled ? ' [disabled]' : '';
            const hrefPart = el.href ? ` -> ${el.href}` : '';
            lines.push(`- [${el.ref}] ${rolePart}${typePart}${labelPart}${valPart}${checkedPart}${disabledPart}${hrefPart}`);
        }
    } else {
        lines.push('Interactive Elements: (none visible)');
    }
    if (snapshot.textPreview) {
        lines.push('', '--- Page Text ---', snapshot.textPreview);
    }
    return lines.join('\n');
}
