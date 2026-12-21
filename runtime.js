// SPDX-FileCopyrightText: 2026 CircuitRoom contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// No fetch, no child workers. Only the verified compiler is imported.
self.onmessage = async ({ data: { module, archive, source } }) => {
  self.onmessage = null;
  const url = URL.createObjectURL(new Blob([module], { type: 'text/javascript' }));
  try {
    await import(url);
    if (!self.onmessage) throw Error('Missing compiler');
    self.dispatchEvent(new MessageEvent('message', { data: { source, archive } }));
  } catch {
    self.postMessage({ error: 'runtime' });
  } finally {
    URL.revokeObjectURL(url);
  }
};
