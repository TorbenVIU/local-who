import { installChromeMock, MockHelper } from './chrome.ts';
import { parseOptions } from './options.ts';
import { serversFor } from './scenarios.ts';
import { seedPreviews } from './screenshots.ts';

const options = parseOptions(window.location.search);
if (options.theme !== 'system') document.documentElement.style.colorScheme = options.theme;

const helper = new MockHelper(serversFor(options.scenario), options);
installChromeMock(helper, options);
await seedPreviews(options.previews ? helper.allServers() : [], helper.startedAtOf);

// The panel modules read `chrome` on import, so they load only after the mock is in place.
await import('../panel/main.tsx');
