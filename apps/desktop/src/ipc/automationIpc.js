export function registerAutomationIpc({ ipcMain, automationService }) {
    if (!ipcMain || typeof ipcMain.handle !== 'function') {
        throw new Error('registerAutomationIpc requires ipcMain');
    }
    if (!automationService) {
        throw new Error('registerAutomationIpc requires automationService');
    }
    ipcMain.handle('automation:test-connection', () => automationService.testConnection());
    ipcMain.handle('automation:get-status', () => automationService.getStatus());
    ipcMain.handle('automation:update-config', (_, patch) =>
        automationService.updateConfig(patch),
    );
    ipcMain.handle('automation:pick-available-port', () =>
        automationService.pickAvailablePort(),
    );
    ipcMain.handle('automation:set-active-profile', (_, profileId) =>
        automationService.setActiveProfile(profileId),
    );
    ipcMain.handle('automation:get-token', () => automationService.getToken());
    ipcMain.handle('automation:rotate-token', () => automationService.rotateToken());
}
