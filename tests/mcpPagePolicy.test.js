import test from 'node:test';
import assert from 'node:assert/strict';
import {
    MAX_BATCH_PROFILES,
    MAX_TYPE_CHUNK_CHARS,
    buildDomSnapshotScript,
    buildResolveTargetPointScript,
    chunkTextForHumanizedInsert,
    formatSnapshotCompactText,
    resolveKeyboardKeyDescriptor,
    validateBatchProfilesArgs,
    validatePageClickArgs,
    validatePageEvalArgs,
    validatePageNavigateArgs,
    validatePageScreenshotArgs,
    validatePageScrollArgs,
    validatePageSnapshotArgs,
    validatePageTabsArgs,
    validatePageTypeArgs,
} from '../apps/desktop/src/domain/mcpPagePolicy.js';

const UUID_A = '11111111-1111-4111-8111-111111111111';

test('validateBatchProfilesArgs supports name strings and selector objects with bounds', () => {
    const start = validateBatchProfilesArgs({
        action: 'start',
        profiles: ['alpha', { profileId: UUID_A }],
        concurrency: 2,
    });
    assert.equal(start.action, 'start');
    assert.equal(start.concurrency, 2);
    assert.equal(start.profiles.length, 2);
    assert.equal(start.profiles[0].name, 'alpha');
    assert.equal(start.profiles[0].setActive, false);
    assert.equal(start.profiles[0].background, true);
    assert.equal(start.profiles[1].profileId, UUID_A);

    assert.throws(() => validateBatchProfilesArgs({ action: 'start', profiles: [] }));
    assert.throws(() =>
        validateBatchProfilesArgs({
            action: 'start',
            profiles: Array.from({ length: MAX_BATCH_PROFILES + 1 }, (_, i) => `p-${i}`),
        }),
    );
    assert.throws(() => validateBatchProfilesArgs({ action: 'restart', profiles: ['alpha'] }));
});

test('page_* validators enforce selector, target, URL, and format boundaries', () => {
    assert.equal(validatePageTabsArgs({ name: 'p1' }).action, 'list');
    assert.equal(validatePageTabsArgs({ name: 'p1', action: 'release', agentId: 'worker-1', force: true }).force, true);
    assert.equal(validatePageTabsArgs({ name: 'p1', action: 'release', agentId: 'worker-1' }).agentId, 'worker-1');
    assert.throws(() => validatePageTabsArgs({ name: 'p1', action: 'list', agentId: 'bad\nagent' }));
    assert.throws(() => validatePageTabsArgs({ name: 'p1', action: 'select' }));
    assert.equal(validatePageTabsArgs({ name: 'p1', action: 'new', url: 'about:blank' }).url, 'about:blank');
    assert.throws(() => validatePageTabsArgs({ name: 'p1', action: 'new', url: 'file:///etc/passwd' }));

    const nav = validatePageNavigateArgs({ name: 'p1', url: 'https://example.com' });
    assert.equal(nav.action, 'goto');
    assert.equal(nav.url, 'https://example.com/');
    assert.equal(nav.waitUntil, 'load');
    assert.throws(() => validatePageNavigateArgs({ name: 'p1', url: 'javascript:alert(1)' }));
    assert.equal(validatePageNavigateArgs({ name: 'p1', action: 'reload' }).action, 'reload');

    const snap = validatePageSnapshotArgs({ profileId: UUID_A, maxElements: 50 });
    assert.equal(snap.maxElements, 50);
    assert.equal(snap.maxTextChars, 4000);

    assert.equal(validatePageClickArgs({ name: 'p1', ref: 'e3' }).ref, 'e3');
    assert.equal(validatePageClickArgs({ name: 'p1', x: 10.4, y: 20.6 }).y, 21);
    assert.throws(() => validatePageClickArgs({ name: 'p1', ref: 'bad' }));
    assert.throws(() => validatePageClickArgs({ name: 'p1' }));

    const typed = validatePageTypeArgs({ name: 'p1', ref: 'e2', text: 'hello', clear: true, submit: true });
    assert.equal(typed.clear, true);
    assert.equal(typed.submit, true);
    assert.throws(() => validatePageTypeArgs({ name: 'p1' }));
    assert.throws(() => validatePageTypeArgs({ name: 'p1', key: 'UnknownSuperKey' }));

    const scrolled = validatePageScrollArgs({ name: 'p1', direction: 'up', amount: 300 });
    assert.equal(scrolled.direction, 'up');
    assert.equal(scrolled.amount, 300);

    const shot = validatePageScreenshotArgs({ name: 'p1', format: 'jpeg', quality: 75 });
    assert.equal(shot.format, 'jpeg');
    assert.equal(shot.quality, 75);

    const evalArgs = validatePageEvalArgs({ name: 'p1', expression: 'document.title' });
    assert.equal(evalArgs.awaitPromise, true);
    assert.throws(() => validatePageEvalArgs({ name: 'p1', expression: '   ' }));
});

test('chunkTextForHumanizedInsert respects Unicode code points and max chunk length', () => {
    const sample = '你'.repeat(200) + '😀'.repeat(50) + 'abc';
    const chunks = chunkTextForHumanizedInsert(sample, MAX_TYPE_CHUNK_CHARS);
    assert.equal(chunks.join(''), sample);
    assert.equal(chunks.length, 2);
    assert.ok(Array.from(chunks[0]).length <= MAX_TYPE_CHUNK_CHARS);
    assert.ok(Array.from(chunks[1]).length <= MAX_TYPE_CHUNK_CHARS);
    assert.deepEqual(chunkTextForHumanizedInsert(''), []);
});

test('resolveKeyboardKeyDescriptor resolves named keys and US printable characters', () => {
    const enter = resolveKeyboardKeyDescriptor('Enter');
    assert.equal(enter.windowsVirtualKeyCode, 13);
    assert.equal(enter.text, '\r');
    const letter = resolveKeyboardKeyDescriptor('a');
    assert.equal(letter.code, 'KeyA');
    assert.throws(() => resolveKeyboardKeyDescriptor('Ctrl+Shift+Z'));
});

test('snapshot scripts use non-mutating Symbol ref storage and formatSnapshotCompactText outputs compact lines', () => {
    const snapScript = buildDomSnapshotScript({ maxElements: 50, maxTextChars: 1000 });
    assert.match(snapScript, /Symbol\.for\('mirage\.snapshot\.refs'\)/);
    assert.doesNotMatch(snapScript, /setAttribute\(/);

    const resolveScript = buildResolveTargetPointScript({ ref: 'e2' });
    assert.match(resolveScript, /Symbol\.for\('mirage\.snapshot\.refs'\)/);
    assert.match(resolveScript, /scrollIntoView/);

    const formatted = formatSnapshotCompactText({
        url: 'https://example.com/',
        title: 'Example',
        viewport: { width: 1280, height: 720 },
        truncated: false,
        elements: [
            { ref: 'e1', tag: 'button', label: 'Sign in', x: 100, y: 50 },
            { ref: 'e2', tag: 'input', type: 'password', label: 'Password', value: '[redacted]', x: 100, y: 90 },
        ],
        textPreview: 'Welcome to Example',
    });
    assert.match(formatted, /URL: https:\/\/example\.com\//);
    assert.match(formatted, /- \[e1\] button "Sign in"/);
    assert.match(formatted, /- \[e2\] input\[password\] "Password" value="\[redacted\]"/);
    assert.match(formatted, /Welcome to Example/);
});
