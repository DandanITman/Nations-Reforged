// Web Worker of the skirmish setup's map preview (mapPreview.ts workerRunner): builds one map per job off
// the main thread, so changing an option never stalls the menu. The height and kind grids are transferred.

import { buildPreviewMap, type PreviewJob, type PreviewResult } from './mapPreview';

self.addEventListener('message', (e: MessageEvent<PreviewJob>) => {
  const map = buildPreviewMap(e.data.key);
  const result: PreviewResult = { id: e.data.id, map };
  const transfer = [...new Set<ArrayBufferLike>([map.heights.buffer, map.kinds.buffer])] as ArrayBuffer[];
  self.postMessage(result, { transfer });
});
