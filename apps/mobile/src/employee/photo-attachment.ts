import { File, FileMode, Paths } from 'expo-file-system';
import {
  ImageManipulator,
  SaveFormat,
  type ImageManipulatorContext,
  type ImageRef,
} from 'expo-image-manipulator';
import type { ImagePickerAsset } from 'expo-image-picker';
import type { DocumentPickerAsset } from 'expo-document-picker';
import { randomUUID } from 'expo-crypto';
import { fileLimit } from '../../../../packages/api-client/documents';

class PhotoAttachmentError extends Error {}

function photoName(original: string | null | undefined, extension: 'jpg' | 'png') {
  const basename = (original ?? 'Foto').split(/[\\/]/).pop() ?? 'Foto';
  const stem = basename
    .replace(/\.[^.]*$/, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 120);
  return (stem || 'Foto') + '.' + extension;
}

async function photoFormat(file: File): Promise<'jpg' | 'png' | null> {
  const handle = file.open(FileMode.ReadOnly);
  try {
    const bytes = await handle.readBytes(Math.min(12, file.size));
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
      return 'jpg';
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (bytes.length >= png.length && png.every((byte, index) => bytes[index] === byte))
      return 'png';
    return null;
  } finally {
    await handle.close();
  }
}

async function discard(file: File | null) {
  if (!file || !file.uri.startsWith(Paths.cache.uri)) return;
  try {
    if (file.exists) await file.delete();
  } catch {
    /* Cache cleanup is best effort. */
  }
}

/** Prepare only the selected photo, on the device, for the existing PDF/JPEG/PNG upload. */
export async function preparePhotoAttachment(
  asset: ImagePickerAsset,
): Promise<DocumentPickerAsset> {
  let output: File | null = null;
  let context: ImageManipulatorContext | null = null;
  let rendered: ImageRef | null = null;
  let keepOutput = false;
  try {
    const source = new File(asset.uri);
    if (!source.exists || source.size < 1)
      throw new PhotoAttachmentError('Das Foto ist nicht mehr verfügbar. Bitte erneut auswählen.');
    const format = await photoFormat(source);
    if (format && source.size <= fileLimit) {
      output = new File(Paths.cache, 'reluvo-mail-' + randomUUID() + '.' + format);
      await source.copy(output);
      if (!output.exists || output.size < 1 || output.size > fileLimit)
        throw new PhotoAttachmentError(
          'Das Foto konnte nicht übernommen werden. Bitte erneut auswählen.',
        );
      keepOutput = true;
      return {
        uri: output.uri,
        name: photoName(asset.fileName, format),
        size: output.size,
        lastModified: Date.now(),
        mimeType: format === 'png' ? 'image/png' : 'image/jpeg',
      };
    }
    context = ImageManipulator.manipulate(asset.uri);
    if (Math.max(asset.width, asset.height) > 3600)
      context.resize(asset.width >= asset.height ? { width: 3600 } : { height: 3600 });
    rendered = await context.renderAsync();
    for (const compress of [0.9, 0.75, 0.6]) {
      const result = await rendered.saveAsync({ format: SaveFormat.JPEG, compress });
      output = new File(result.uri);
      if (output.exists && output.size > 0 && output.size <= fileLimit) {
        keepOutput = true;
        return {
          uri: output.uri,
          name: photoName(asset.fileName, 'jpg'),
          size: output.size,
          lastModified: Date.now(),
          mimeType: 'image/jpeg',
        };
      }
      await discard(output);
      output = null;
    }
    throw new PhotoAttachmentError(
      'Das Foto ist zu groß. Bitte ein kleineres Foto auswählen (maximal 10 MB).',
    );
  } catch (error) {
    if (error instanceof PhotoAttachmentError) throw error;
    throw new Error(
      'Das Foto konnte nicht vorbereitet werden. Bitte wähle ein anderes Foto oder nutze „Dateien“.',
    );
  } finally {
    if (!keepOutput) await discard(output);
    try {
      rendered?.release();
    } catch {
      /* Native resources may already be released. */
    }
    try {
      context?.release();
    } catch {
      /* Native resources may already be released. */
    }
  }
}
