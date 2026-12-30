import http from 'node:http';

/**
 * Fetches JSON from a loopback Chromium DevTools HTTP endpoint.
 *
 * @param {number} port
 * @param {string} pathname
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
export function fetchLocalDevToolsJson(port, pathname, timeoutMs = 2000) {
    return new Promise((resolve, reject) => {
        const startedAt = Date.now();
        const req = http.get(
            `http://127.0.0.1:${port}${pathname}`,
            (res) => {
                const chunks = [];
                res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
                res.on('end', () => {
                    const text = Buffer.concat(chunks).toString('utf8');
                    if (res.statusCode !== 200) {
                        reject(
                            new Error(
                                `Upstream DevTools GET ${pathname} returned HTTP ${res.statusCode}`,
                            ),
                        );
                        return;
                    }
                    try {
                        resolve(JSON.parse(text));
                    } catch {
                        reject(
                            new Error(
                                `Invalid JSON from upstream DevTools GET ${pathname}`,
                            ),
                        );
                    }
                });
            },
        );
        req.on('error', (err) => reject(err));
        req.setTimeout(timeoutMs, () => {
            const elapsedMs = Math.max(0, Date.now() - startedAt);
            req.destroy();
            reject(
                new Error(
                    `Upstream DevTools GET ${pathname} timed out after ${elapsedMs}ms (limit ${timeoutMs}ms)`,
                ),
            );
        });
    });
}

/**
 * Fetches the browser-level WebSocket debugger URL from `/json/version`.
 *
 * @param {number} debugPort
 * @param {number} [timeoutMs]
 * @returns {Promise<string | null>}
 */
export async function fetchLocalDevToolsWsEndpoint(
    debugPort,
    timeoutMs = 1500,
) {
    if (!Number.isInteger(debugPort) || debugPort <= 0) {
        return null;
    }
    try {
        const parsed = await fetchLocalDevToolsJson(
            debugPort,
            '/json/version',
            timeoutMs,
        );
        return typeof parsed?.webSocketDebuggerUrl === 'string' &&
            parsed.webSocketDebuggerUrl.trim()
            ? parsed.webSocketDebuggerUrl.trim()
            : null;
    } catch {
        return null;
    }
}
