import fs from 'node:fs';
import path from 'node:path';
import {
    createEmptyBookmarksDocument,
    mergeBookmarkTemplatesIntoDocument,
    normalizeBookmarkTemplates,
    normalizeExtensionTemplates,
    toChromiumTimestamp,
} from '../domain/profileTemplatePolicy.js';

/**
 * Check whether a Chromium profile directory already contains saved session files.
 */
export function hasSavedChromeSession(dataDir) {
    if (!dataDir || typeof dataDir !== 'string') return false;
    try {
        const defaultDir = path.join(dataDir, 'Default');
        const sessionsDir = path.join(defaultDir, 'Sessions');
        if (fs.existsSync(sessionsDir)) {
            const entries = fs.readdirSync(sessionsDir);
            if (entries.some((name) => /^(Session|Tabs)_/i.test(name))) {
                return true;
            }
        }
        for (const legacyFile of [
            'Current Session',
            'Last Session',
            'Current Tabs',
            'Last Tabs',
        ]) {
            if (fs.existsSync(path.join(defaultDir, legacyFile))) {
                return true;
            }
        }
    } catch {
        return false;
    }
    return false;
}

/**
 * Safely merge bookmark templates into <dataDir>/Default/Bookmarks without
 * overwriting or removing any existing user bookmarks.
 */
export function syncBookmarksToProfile(dataDir, rawTemplates) {
    const templates = normalizeBookmarkTemplates(rawTemplates);
    if (!dataDir || templates.length === 0) {
        return { addedCount: 0, skippedCount: 0 };
    }

    const defaultDir = path.join(dataDir, 'Default');
    const bookmarksPath = path.join(defaultDir, 'Bookmarks');
    fs.mkdirSync(defaultDir, { recursive: true });

    const nowTs = toChromiumTimestamp();
    let existingDoc;
    if (fs.existsSync(bookmarksPath)) {
        try {
            existingDoc = JSON.parse(fs.readFileSync(bookmarksPath, 'utf-8'));
        } catch {
            existingDoc = createEmptyBookmarksDocument(nowTs);
        }
    } else {
        existingDoc = createEmptyBookmarksDocument(nowTs);
    }

    const { doc, addedCount, skippedCount } = mergeBookmarkTemplatesIntoDocument(
        existingDoc,
        templates,
        nowTs,
    );

    if (addedCount > 0) {
        fs.writeFileSync(bookmarksPath, JSON.stringify(doc, null, 2), 'utf-8');
    }

    return { addedCount, skippedCount };
}

/**
 * Pin the local Mirage Start Page as the first item on Chromium's native Bookmarks
 * Bar without modifying or removing existing user bookmarks.
 */
export function ensureStartPageBookmark(
    dataDir,
    startPageUrl,
    { title = 'Mirage 起始页' } = {},
) {
    if (!dataDir || typeof startPageUrl !== 'string' || !startPageUrl.trim()) {
        return false;
    }
    const targetUrl = startPageUrl.trim();
    const defaultDir = path.join(dataDir, 'Default');
    const bookmarksPath = path.join(defaultDir, 'Bookmarks');
    fs.mkdirSync(defaultDir, { recursive: true });

    const nowTs = toChromiumTimestamp();
    let doc;
    if (fs.existsSync(bookmarksPath)) {
        try {
            doc = JSON.parse(fs.readFileSync(bookmarksPath, 'utf-8'));
        } catch {
            doc = createEmptyBookmarksDocument(nowTs);
        }
    } else {
        doc = createEmptyBookmarksDocument(nowTs);
    }

    if (!doc || typeof doc !== 'object') {
        doc = createEmptyBookmarksDocument(nowTs);
    }
    if (!doc.roots || typeof doc.roots !== 'object') {
        doc.roots = createEmptyBookmarksDocument(nowTs).roots;
    }
    if (!doc.roots.bookmark_bar || typeof doc.roots.bookmark_bar !== 'object') {
        doc.roots.bookmark_bar =
            createEmptyBookmarksDocument(nowTs).roots.bookmark_bar;
    }
    if (!Array.isArray(doc.roots.bookmark_bar.children)) {
        doc.roots.bookmark_bar.children = [];
    }

    const isStartPageUrl = (url) => {
        if (typeof url !== 'string') return false;
        const lower = url.toLowerCase();
        return (
            lower.startsWith('file:') &&
            lower.endsWith('/mirage-startpage.html')
        );
    };

    const collectMaxId = (node, currentMax = 0) => {
        if (!node || typeof node !== 'object') return currentMax;
        let max = currentMax;
        const parsed = Number.parseInt(node.id, 10);
        if (Number.isFinite(parsed) && parsed > max) {
            max = parsed;
        }
        if (Array.isArray(node.children)) {
            for (const child of node.children) {
                max = collectMaxId(child, max);
            }
        }
        return max;
    };

    const children = doc.roots.bookmark_bar.children;
    const existing = children.find(
        (item) => item && item.type === 'url' && isStartPageUrl(item.url),
    );
    let changed = false;

    if (existing) {
        if (existing.name !== title) {
            existing.name = title;
            changed = true;
        }
        if (existing.url !== targetUrl) {
            existing.url = targetUrl;
            changed = true;
        }
    } else {
        let maxId = 0;
        for (const root of Object.values(doc.roots)) {
            maxId = collectMaxId(root, maxId);
        }
        children.unshift({
            date_added: nowTs,
            date_last_used: '0',
            id: String(maxId + 1),
            name: title,
            type: 'url',
            url: targetUrl,
        });
        changed = true;
    }

    if (!changed) {
        return false;
    }

    delete doc.checksum;
    fs.writeFileSync(bookmarksPath, JSON.stringify(doc, null, 2), 'utf-8');
    return true;
}

/**
 * Determine which unpacked extension directories exist on disk and should be loaded.
 * Preserves C++ Pure Native Zero-Extension Stealth by default unless explicitly opted in.
 */
export function resolveExtensionTemplatePaths(
    rawTemplates,
    {
        isFingerprintChromium = false,
        allowExtensionsOnFingerprintKernel = false,
    } = {},
) {
    if (isFingerprintChromium && !allowExtensionsOnFingerprintKernel) {
        return [];
    }
    const templates = normalizeExtensionTemplates(rawTemplates);
    const validPaths = [];
    for (const tpl of templates) {
        if (!tpl.enabled) continue;
        try {
            const manifestPath = path.join(tpl.path, 'manifest.json');
            if (fs.existsSync(manifestPath)) {
                validPaths.push(tpl.path);
            }
        } catch {
            // ignore inaccessible path
        }
    }
    return validPaths;
}
