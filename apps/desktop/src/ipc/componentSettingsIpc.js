export function registerComponentSettingsIpc({
    ipcMain,
    dialog,
    getMainWindow,
    environmentService,
    getKernelStatusPayload,
    isEnglishLocale,
}) {
    ipcMain.handle('kernels:set-system-chrome-path', (_, executablePath) => {
        environmentService.setSystemChromePath(executablePath);
        return getKernelStatusPayload();
    });

    ipcMain.handle('kernels:select-system-chrome', async () => {
        const mainWindow = getMainWindow();
        if (!mainWindow) return { canceled: true, filePaths: [] };
        return dialog.showOpenDialog(mainWindow, {
            title: isEnglishLocale()
                ? 'Select Google Chrome Executable'
                : '选择 Google Chrome 可执行文件',
            defaultPath: environmentService.getSystemChromePath() || undefined,
            properties: ['openFile'],
            filters:
                process.platform === 'win32'
                    ? [{ name: 'Google Chrome', extensions: ['exe'] }]
                    : undefined,
        });
    });
}
