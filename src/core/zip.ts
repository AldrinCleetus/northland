import JSZip from 'jszip';
import { Dataset, ExportMode, SessionChanges } from './types';
import { datasetToFileMap, fileMapToDataset } from './markdown';

/**
 * Serialize a Dataset into a zip Uint8Array containing the Finance/ folder tree.
 */
export async function datasetToZipBytes(
  dataset: Dataset,
  mode: ExportMode = 'everything',
  changes?: SessionChanges
): Promise<Uint8Array> {
  const zip = new JSZip();
  const files = datasetToFileMap(dataset, mode, changes);
  for (const [filePath, content] of files.entries()) {
    zip.file(filePath, content);
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/**
 * Parse a zip buffer (existing Finance/ vault zip) into a Dataset.
 */
export async function zipBytesToDataset(bytes: ArrayBuffer | Uint8Array): Promise<Dataset> {
  const zip = await JSZip.loadAsync(bytes);
  const files = new Map<string, string>();
  const entries = Object.values(zip.files);

  await Promise.all(
    entries.map(async (entry) => {
      if (entry.dir) return;
      const norm = entry.name.replace(/\\/g, '/');
      if (!norm.endsWith('.md')) return;
      const text = await entry.async('string');
      files.set(norm, text);
    })
  );

  return fileMapToDataset(files);
}
