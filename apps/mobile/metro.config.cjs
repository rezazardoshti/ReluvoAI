const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Shared source without package.json is not detected as a workspace package.
const sharedApiClient = path.resolve(__dirname, '../../packages/api-client');
config.watchFolders = [...new Set([...config.watchFolders, sharedApiClient])];

module.exports = config;
