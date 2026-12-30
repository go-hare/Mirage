export {
    getAppPlatform,
    getElectronApi,
    isElectronAvailable,
    subscribeIpcEvent,
} from './lib/ipcGateway';
export {
    environmentApi,
    hasEnvironmentApi,
    hasTrashApi,
    trashApi,
} from './lib/environmentApi';
export { proxyApi } from './lib/proxyApi';
export { kernelApi } from './lib/kernelApi';
export { automationApi } from './lib/automationApi';
export { systemApi } from './lib/systemApi';
