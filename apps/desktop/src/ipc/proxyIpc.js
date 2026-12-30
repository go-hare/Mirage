import { BUILTIN_DIRECT_PROXY_ID } from '../domain/singboxConfig.js';

/**
 * @param {{
 *   ipcMain: import('electron').IpcMain,
 *   proxyCoordinator: import('../services/proxyCoordinator.js').ProxyCoordinator,
 *   subscriptionService?: import('../services/subscriptionService.js').SubscriptionService,
 *   validateId: (id: unknown) => string,
 * }} options
 */
export function registerProxyIpc({
    ipcMain,
    proxyCoordinator,
    subscriptionService,
    validateId,
}) {
    const manager = proxyCoordinator.proxyService;
    ipcMain.handle('proxies:list', () => manager.list());
    ipcMain.handle('proxies:core-info', () => manager.getCoreInfo());
    ipcMain.handle('proxies:network-interfaces', () =>
        manager.listNetworkInterfaces(),
    );
    // A lookup is cancellable and must not block profile launches or stopping.
    ipcMain.handle('proxies:refresh-exit-info', (_, id) =>
        manager.refreshExitInfo(validateId(id)),
    );
    ipcMain.handle('proxies:editor', (_, id, asJson) =>
        manager.getEditor(validateId(id), asJson === true),
    );
    ipcMain.handle('proxies:config', (_, id, reveal) =>
        manager.getConfig(validateId(id), reveal === true),
    );
    ipcMain.handle('proxies:save', (_, input) =>
        proxyCoordinator.run(async () => {
            if (input?.id) {
                await proxyCoordinator.assertProxyUnused(validateId(input.id));
            }
            return manager.save(input);
        }),
    );
    ipcMain.handle('proxies:batch-import', (_, payload) =>
        proxyCoordinator.run(async () => manager.batchImport(payload)),
    );
    ipcMain.handle('proxies:remove', (_, id) =>
        proxyCoordinator.run(async () => {
            const validId = validateId(id);
            await proxyCoordinator.assertProxyUnused(validId, true);
            return manager.remove(validId);
        }),
    );
    ipcMain.handle('proxies:start', (_, id) =>
        proxyCoordinator.run(() => manager.ensureStarted(validateId(id))),
    );
    ipcMain.handle('proxies:stop', (_, id) =>
        proxyCoordinator.run(async () => {
            const validId = validateId(id);
            await proxyCoordinator.assertProxyUnused(validId);
            return manager.stop(validId);
        }),
    );
    ipcMain.handle('proxies:logs', (_, id) =>
        manager.getLogs(id ? validateId(id) : undefined),
    );
    ipcMain.handle('proxies:clear-logs', (_, id) =>
        proxyCoordinator.run(() =>
            manager.clearLogs(id ? validateId(id) : undefined),
        ),
    );
    ipcMain.handle('proxies:rotate-ip', (_, id) =>
        manager.rotateProxyIp(validateId(id)),
    );
    ipcMain.handle('proxies:batch-remove', (_, ids) =>
        proxyCoordinator.run(async () => {
            if (!Array.isArray(ids) || ids.length === 0) {
                throw new Error('请至少选择一个代理');
            }
            let removedCount = 0;
            let skippedInUseCount = 0;
            let failedCount = 0;
            const remainingIds = [];
            for (const validId of new Set(ids.map(id => validateId(id)))) {
                if (validId === BUILTIN_DIRECT_PROXY_ID) {
                    continue;
                }
                try {
                    await proxyCoordinator.assertProxyUnused(validId, true);
                    await manager.remove(validId);
                    removedCount += 1;
                } catch (error) {
                    remainingIds.push(validId);
                    if (error?.code === 'PROXY_IN_USE') skippedInUseCount += 1;
                    else failedCount += 1;
                }
            }
            return { removedCount, skippedInUseCount, failedCount, remainingIds };
        }),
    );

    if (subscriptionService) {
        ipcMain.handle('proxies:subscriptions:list', () =>
            subscriptionService.list(),
        );
        ipcMain.handle('proxies:subscriptions:add', (_, payload) =>
            proxyCoordinator.run(() => subscriptionService.add(payload)),
        );
        ipcMain.handle(
            'proxies:subscriptions:refresh',
            (_, id, options) =>
                proxyCoordinator.run(() =>
                    subscriptionService.refresh(validateId(id), options),
                ),
        );
        ipcMain.handle('proxies:subscriptions:update', (_, id, patch) =>
            proxyCoordinator.run(() =>
                subscriptionService.update(validateId(id), patch),
            ),
        );
        ipcMain.handle('proxies:subscriptions:remove', (_, id) =>
            proxyCoordinator.run(() =>
                subscriptionService.remove(validateId(id)),
            ),
        );
    }
}
