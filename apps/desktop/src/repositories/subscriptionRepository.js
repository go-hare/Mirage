import path from 'node:path';

/**
 * Encrypted Proxy Subscription Persistence Repository (`safeStorage` + `electron-store`).
 * Strictly Fail-Closed: refuses plaintext fallback when OS keyring is unavailable.
 */
export class SubscriptionRepository {
    /**
     * @param {{
     *   store: any,
     *   secretStorage: any,
     *   configDirectory?: string,
     * }} options
     */
    constructor({ store, secretStorage, configDirectory = '' }) {
        this.store = store;
        this.secretStorage = secretStorage;
        this.sourcePath =
            store.path ||
            path.join(configDirectory, 'proxy-subscriptions.json');
        const saved = store.get('subscriptions', []);
        if (!Array.isArray(saved)) {
            throw new Error('订阅配置格式无效');
        }
        this.records = saved;
    }

    encryptionAvailable() {
        return (
            this.secretStorage.isEncryptionAvailable() &&
            this.secretStorage.getSelectedStorageBackend?.() !== 'basic_text'
        );
    }

    encryptPayload(data) {
        if (!this.encryptionAvailable()) {
            throw new Error('系统安全存储不可用，无法保存订阅配置');
        }
        try {
            return this.secretStorage
                .encryptString(JSON.stringify(data))
                .toString('base64');
        } catch {
            throw new Error('订阅配置加密失败');
        }
    }

    decodePayload(record) {
        try {
            if (!this.encryptionAvailable()) throw new Error();
            return JSON.parse(
                this.secretStorage.decryptString(
                    Buffer.from(record.payload, 'base64'),
                ),
            );
        } catch {
            throw new Error(
                '无法解密订阅配置，请在原系统账户下使用，或重新添加此订阅',
            );
        }
    }

    getRecords() {
        return this.records;
    }

    findById(id) {
        return this.records.find((item) => item.id === id) || null;
    }

    find(id) {
        const record = this.findById(id);
        if (!record) throw new Error('订阅不存在');
        return record;
    }

    persist(records) {
        try {
            this.store.set('subscriptions', records);
            this.records = records;
        } catch {
            throw new Error('订阅配置保存失败');
        }
    }

    saveRecord(record, replacing = false) {
        const nextRecords = replacing
            ? this.records.map((item) =>
                  item.id === record.id ? record : item,
              )
            : [...this.records, record];
        this.persist(nextRecords);
        return record;
    }

    removeRecord(id) {
        this.persist(this.records.filter((item) => item.id !== id));
    }
}
