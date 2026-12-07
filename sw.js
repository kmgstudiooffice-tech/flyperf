// FlyPerf suite (all-in-one home screen app): portal + every module, one shared storage.
importScripts('./shared/js/sw-core.js');
self.flyperfSW('suite', 'v1.3.0', [
  './', './index.html', './manifest.webmanifest',
  './shared/icons/icon-192.png', './shared/icons/icon-512.png', './shared/icons/apple-touch-icon.png',
  ...self.FLYPERF_MODULES.flatMap(m => self.FLYPERF_MODULE_FILES.map(f => `./${m}/${f}`)),
], './');
