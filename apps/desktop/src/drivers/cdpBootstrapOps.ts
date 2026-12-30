import type WebSocket from 'ws';
import log from 'electron-log';
import { decideStartupUrlAction } from '../domain/startupUrlPolicy.js';

export type CdpCommandSender = (
    envId: string,
    ws: WebSocket,
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string,
    timeoutMs?: number,
) => Promise<Record<string, unknown> | null>;

/**
 * 为 Ungoogled Chromium（fingerprint-chromium）把默认搜索引擎从 "No Search" 升级为 Google。
 * 通过后台静默打开 chrome://settings/searchEngines 调用 Chromium 原生 SearchEnginesHandler，
 * 由内核自身生成带合法 url_hash 与 Secure Preferences HMAC 的持久化记录，仅首次执行一次。
 * 若用户已改为其他搜索引擎（如 DuckDuckGo / Bing），则保持用户选择不变。
 */
export async function ensureDefaultGoogleSearchOnConnection(
    envId: string,
    ws: WebSocket,
    sendCommand: CdpCommandSender,
): Promise<boolean> {
    // 先确认浏览器已有至少一个主页面目标，避免关闭临时后台标签页时把整个浏览器窗口关闭
    let hasOtherPage = false;
    const pageWaitDeadline = Date.now() + 5000;
    while (Date.now() < pageWaitDeadline) {
        const targetsResp = await sendCommand(
            envId,
            ws,
            'Target.getTargets',
            {},
            undefined,
            1500,
        );
        const infos = (
            targetsResp?.result as
                | { targetInfos?: Array<{ type?: string }> }
                | undefined
        )?.targetInfos;
        if (Array.isArray(infos) && infos.some((t) => t.type === 'page')) {
            hasOtherPage = true;
            break;
        }
        await new Promise((r) => setTimeout(r, 100));
    }
    if (!hasOtherPage) {
        log.warn(
            `[CDP] C++ 内核等待主页面目标超时，稍后重试 (${envId.substring(0, 8)})`,
        );
        return false;
    }

    let targetId: string | undefined;
    try {
        const created = await sendCommand(
            envId,
            ws,
            'Target.createTarget',
            { url: 'chrome://settings/searchEngines', background: true },
            undefined,
            3000,
        );
        targetId = (created?.result as { targetId?: string } | undefined)
            ?.targetId;
        if (!targetId) return false;

        const attached = await sendCommand(
            envId,
            ws,
            'Target.attachToTarget',
            { targetId, flatten: true },
            undefined,
            3000,
        );
        const sessionId = (
            attached?.result as { sessionId?: string } | undefined
        )?.sessionId;
        if (!sessionId) return false;

        // 等待 chrome://settings WebUI 脚本就绪
        const readyDeadline = Date.now() + 6000;
        let ready = false;
        while (Date.now() < readyDeadline) {
            const probe = await sendCommand(
                envId,
                ws,
                'Runtime.evaluate',
                {
                    expression: `document.readyState !== 'loading' && typeof chrome !== 'undefined' && typeof chrome.send === 'function'`,
                    returnByValue: true,
                },
                sessionId,
                1000,
            );
            if (
                (probe?.result as { result?: { value?: boolean } } | undefined)
                    ?.result?.value === true
            ) {
                ready = true;
                break;
            }
            await new Promise((r) => setTimeout(r, 120));
        }
        if (!ready) {
            log.warn(
                `[CDP] C++ 内核 chrome://settings WebUI 未在超时内就绪 (${envId.substring(0, 8)})`,
            );
            return false;
        }

        const evalResp = await sendCommand(
            envId,
            ws,
            'Runtime.evaluate',
            {
                expression: `(async () => {
                        const mod = await import('chrome://settings/settings.js');
                        const proxy = mod.SearchEnginesBrowserProxyImpl && mod.SearchEnginesBrowserProxyImpl.getInstance();
                        if (!proxy) return { ok: false, reason: 'no_proxy' };

                        const findGoogle = (list) => {
                            const all = [
                                ...(list.defaults || []),
                                ...(list.actives || []),
                                ...(list.others || []),
                            ];
                            return all.find(
                                (e) =>
                                    typeof e.url === 'string' &&
                                    (e.url.includes('google.com/search?q=') || e.url.includes('google.com/search?')),
                            );
                        };

                        const deadline = Date.now() + 4500;
                        let lastReason = 'timeout';
                        while (Date.now() < deadline) {
                            const before = await proxy.getSearchEnginesList();
                            const totalCount =
                                (before.defaults || []).length +
                                (before.actives || []).length +
                                (before.others || []).length;
                            if (totalCount === 0) {
                                lastReason = 'service_not_loaded';
                                await new Promise((r) => setTimeout(r, 200));
                                continue;
                            }

                            const currentDefault = (before.defaults || []).find((d) => d.default);
                            const isNoSearch =
                                !currentDefault ||
                                currentDefault.keyword === 'nosearch' ||
                                currentDefault.name === 'No Search' ||
                                currentDefault.url === 'http://%s';
                            if (!isNoSearch) {
                                return { ok: true, skipped: true, current: currentDefault.name };
                            }

                            let googleEntry = findGoogle(before);
                            if (!googleEntry) {
                                let validated = false;
                                for (const startId of [-1, 0]) {
                                    proxy.searchEngineEditStarted(startId);
                                    const okName = await proxy.validateSearchEngineInput('searchEngine', 'Google');
                                    const okKey = await proxy.validateSearchEngineInput('keyword', 'google.com');
                                    const okUrl = await proxy.validateSearchEngineInput('queryUrl', 'https://www.google.com/search?q=%s');
                                    if (okName && okKey && okUrl) {
                                        proxy.searchEngineEditCompleted(
                                            'Google',
                                            'google.com',
                                            'https://www.google.com/search?q=%s',
                                            ''
                                        );
                                        validated = true;
                                        break;
                                    }
                                    proxy.searchEngineEditCancelled();
                                }
                                if (!validated) {
                                    lastReason = 'validate_not_ready';
                                    await new Promise((r) => setTimeout(r, 250));
                                    continue;
                                }
                                await new Promise((r) => setTimeout(r, 250));
                                const afterAdd = await proxy.getSearchEnginesList();
                                googleEntry = findGoogle(afterAdd);
                            }

                            if (!googleEntry) {
                                lastReason = 'add_failed';
                                await new Promise((r) => setTimeout(r, 250));
                                continue;
                            }

                            proxy.setDefaultSearchEngine(googleEntry.id, 0, null);
                            await new Promise((r) => setTimeout(r, 250));
                            const afterSet = await proxy.getSearchEnginesList();
                            const finalDefault = (afterSet.defaults || []).find((d) => d.default);
                            if (finalDefault && finalDefault.name === 'Google') {
                                return {
                                    ok: true,
                                    finalDefault: finalDefault.name,
                                };
                            }
                            lastReason = 'set_default_pending';
                            await new Promise((r) => setTimeout(r, 200));
                        }
                        return { ok: false, reason: lastReason };
                    })()`,
                awaitPromise: true,
                returnByValue: true,
            },
            sessionId,
            8000,
        );

        const val = (
            evalResp?.result as
                | {
                      result?: {
                          value?: {
                              ok?: boolean;
                              skipped?: boolean;
                              finalDefault?: string;
                          };
                      };
                  }
                | undefined
        )?.result?.value;
        if (val?.ok) {
            log.info(
                `[CDP] C++ 内核默认搜索引擎检查完成 (${envId.substring(0, 8)}): ${val.skipped ? '保留用户现有设置' : `已设为 ${val.finalDefault}`}`,
            );
            return true;
        }
        log.warn(
            `[CDP] C++ 内核设置默认 Google 搜索未成功 (${envId.substring(0, 8)}):`,
            val,
        );
        return false;
    } catch (err) {
        log.warn(`[CDP] 设置默认搜索引擎异常 (${envId.substring(0, 8)}):`, err);
        return false;
    } finally {
        if (targetId) {
            try {
                await sendCommand(
                    envId,
                    ws,
                    'Target.closeTarget',
                    { targetId },
                    undefined,
                    1000,
                );
            } catch {
                /* ignore */
            }
        }
    }
}

/**
 * 启动页智能去重：
 * 仅在当前未恢复任何旧业务标签页、且未已打开相同启动页时，才复用空白页导航到启动页。
 * 避免每次重启因 `--restore-last-session` 导致启动页（如 ip125.com）越开越多。
 */
export async function ensureStartupUrlOnConnection(
    envId: string,
    ws: WebSocket,
    startupUrl: string,
    sendCommand: CdpCommandSender,
): Promise<boolean> {
    const trimmed = startupUrl?.trim() || '';
    if (!trimmed) return false;

    try {
        let latestTargets: Array<{
            targetId: string;
            url?: string;
            type?: string;
        }> = [];
        // 给 Chrome 最多 900ms 完成上次会话标签页恢复，一旦发现旧页面立即跳过
        const deadline = Date.now() + 900;
        while (Date.now() < deadline) {
            const resp = await sendCommand(
                envId,
                ws,
                'Target.getTargets',
                {},
                undefined,
                1000,
            );
            const infos = (
                resp?.result as
                    | {
                          targetInfos?: Array<{
                              targetId: string;
                              url?: string;
                              type?: string;
                          }>;
                      }
                    | undefined
            )?.targetInfos;
            if (Array.isArray(infos)) {
                latestTargets = infos;
                const quickDecision = decideStartupUrlAction(
                    latestTargets,
                    trimmed,
                );
                if (quickDecision.action === 'skip') {
                    log.info(
                        `[CDP] 启动页已跳过 (${envId.substring(0, 8)}): ${quickDecision.reason}`,
                    );
                    return false;
                }
            }
            await new Promise((r) => setTimeout(r, 120));
        }

        const decision = decideStartupUrlAction(latestTargets, trimmed);
        if (decision.action === 'skip') {
            log.info(
                `[CDP] 启动页已跳过 (${envId.substring(0, 8)}): ${decision.reason}`,
            );
            return false;
        }

        if (decision.action === 'navigate') {
            const attached = await sendCommand(
                envId,
                ws,
                'Target.attachToTarget',
                { targetId: decision.targetId, flatten: true },
                undefined,
                1500,
            );
            const sessionId = (
                attached?.result as { sessionId?: string } | undefined
            )?.sessionId;
            if (sessionId) {
                await sendCommand(
                    envId,
                    ws,
                    'Page.navigate',
                    { url: decision.url },
                    sessionId,
                    2000,
                );
                log.info(
                    `[CDP] 已在空白标签页打开启动页 (${envId.substring(0, 8)})`,
                );
                return true;
            }
        }

        await sendCommand(
            envId,
            ws,
            'Target.createTarget',
            { url: decision.url },
            undefined,
            2000,
        );
        log.info(`[CDP] 已新建标签页打开启动页 (${envId.substring(0, 8)})`);
        return true;
    } catch (err) {
        log.warn(`[CDP] 启动页智能处理异常 (${envId.substring(0, 8)}):`, err);
        return false;
    }
}
