const EXT_MIME_MAP = {
  jpeg: { ext: 'jpg', mimeType: 'image/jpeg' },
  jpg: { ext: 'jpg', mimeType: 'image/jpeg' },
  png: { ext: 'png', mimeType: 'image/png' },
  webp: { ext: 'webp', mimeType: 'image/webp' },
  gif: { ext: 'gif', mimeType: 'image/gif' },
  avif: { ext: 'avif', mimeType: 'image/avif' },
  bmp: { ext: 'bmp', mimeType: 'image/bmp' },
  'svg+xml': { ext: 'svg', mimeType: 'image/svg+xml' },
};

/**
 * Validates and decodes a base64 image data URL into a binary Buffer + content metadata.
 */
export function parseImageDataUrl(dataUrl, { maxBytes = 10 * 1024 * 1024 } = {}) {
  const raw = String(dataUrl || '').trim();
  const match = raw.match(
    /^data:image\/([a-zA-Z0-9.+-]+)(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/
  );
  if (!match) {
    throw new Error(
      'Could not read this image format. Please choose a JPG, PNG, WebP, GIF, or AVIF image.'
    );
  }

  const subtype = match[1].toLowerCase();
  const meta = EXT_MIME_MAP[subtype] || { ext: 'jpg', mimeType: 'image/jpeg' };
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');

  if (buffer.length === 0) {
    throw new Error('Uploaded image file is empty');
  }
  if (buffer.length > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    throw new Error(`Image must be smaller than ${maxMb} MB`);
  }

  return {
    ext: meta.ext,
    mimeType: meta.mimeType,
    buffer,
  };
}
