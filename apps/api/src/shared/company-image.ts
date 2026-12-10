import { BadRequestException, HttpException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import sharp from 'sharp';

export interface IncomingImage {
  buffer: Buffer;
}

export const imageUpload = FileInterceptor('image', {
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1, fieldSize: 32_000, parts: 3 },
});

let processing = 0;

export async function normalizeImage(file: IncomingImage | undefined) {
  if (!file?.buffer.length) throw new BadRequestException('Bitte eine Bilddatei auswählen.');
  if (processing >= 2) throw new HttpException('Bitte kurz warten und erneut versuchen.', 429);
  processing++;
  try {
    const source = sharp(file.buffer, { limitInputPixels: 16_000_000, failOn: 'warning' });
    const meta = await source.metadata();
    if (!meta.format || !['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) !== 1)
      throw new Error('Invalid image format');
    const output = await source
      .rotate()
      .resize({
        width: 512,
        height: 512,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer();
    if (output.length > 262_144) throw new Error('Image too large after normalization');
    return output;
  } catch {
    throw new BadRequestException(
      'Bitte ein gültiges JPEG-, PNG- oder WebP-Bild mit höchstens 5 MB und 16 Megapixeln auswählen.',
    );
  } finally {
    processing--;
  }
}

export function imageResult(image?: Buffer) {
  return { image: image ? 'data:image/webp;base64,' + image.toString('base64') : null };
}
