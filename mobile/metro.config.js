const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const config = getDefaultConfig(__dirname);
const web = path.resolve(__dirname, '../frontend/src');

// Types, dates, errors and a few rules are shared with the web app (imported as `@web/…`): plain TypeScript only,
// never React, so that each app is typed and built with its own packages.
config.watchFolders = [...(config.watchFolders ?? []), web];
// Whatever a shared file needs comes from this app, never from a second copy in frontend/node_modules.
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];

module.exports = config;
