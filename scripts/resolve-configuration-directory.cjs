const fs = require('node:fs');
const path = require('node:path');

// Read only the directory locator; never trigger a pending migration from a test worker.
module.exports = function resolveConfigurationDirectory(appData) {
    const mirage = path.join(appData, 'Mirage');
    const locator = path.join(mirage, 'settings-location.json');
    if (fs.existsSync(locator)) {
        const { directory } = JSON.parse(fs.readFileSync(locator, 'utf8'));
        if (
            typeof directory !== 'string' ||
            !path.isAbsolute(directory) ||
            !fs.statSync(directory).isDirectory()
        ) {
            throw new Error('Configuration directory unavailable');
        }
        return directory;
    }
    return mirage;
};
