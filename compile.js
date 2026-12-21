// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// One source string per worker. No editor types, project or runtime state.
async function read(name, integrity) {
  const response = await fetch(name, {
    integrity, mode: 'same-origin', redirect: 'error', cache: 'no-cache',
  });
  if (!response.ok) throw Error('Download failed');
  return response.arrayBuffer();
}

self.onmessage = async ({ data: source }) => {
  self.onmessage = null;
  if (typeof source !== 'string' || source.includes('\0') || new TextEncoder().encode(source).length > 16384) {
    return self.postMessage({ error: 'invalid-source' });
  }
  let worker;
  const finish = result => {
    worker?.terminate();
    self.postMessage(result);
  };
  try {
    const [module, archive] = await Promise.all([
      read('./uno.worker.js', '@WORKER_INTEGRITY@'),
      read('./uno.bin', '@ARCHIVE_INTEGRITY@'),
    ]);
    worker = new Worker('./runtime.js', { type: 'module' });
    worker.onerror = event => { event.preventDefault(); finish({ error: 'runtime' }); };
    worker.onmessage = ({ data }) => finish(data);
    worker.postMessage({ source, module, archive }, [module, archive]);
  } catch {
    finish({ error: 'unavailable' });
  }
};
