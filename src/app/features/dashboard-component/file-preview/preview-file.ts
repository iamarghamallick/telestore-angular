import { Media, MediaType } from '../../../shared/models/media';
import type { Observable } from 'rxjs';

export type PreviewFile = Pick<Media, 'id' | 'filename' | 'mimeType' | 'extension' | 'size' | 'mediaType'>;

const formats = new Map([
  ['pdf', 'application/pdf'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['jfif', 'image/jpeg'],
  ['png', 'image/png'],
  ['apng', 'image/apng'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
  ['avif', 'image/avif'],
  ['bmp', 'image/bmp'],
  ['ico', 'image/x-icon'],
  ['mp4', 'video/mp4'],
  ['m4v', 'video/mp4'],
  ['webm', 'video/webm'],
  ['ogv', 'video/ogg'],
  ['mov', 'video/quicktime'],
  ['mkv', 'video/x-matroska'],
  ['avi', 'video/x-msvideo'],
  ['mpg', 'video/mpeg'],
  ['mpeg', 'video/mpeg'],
  ['3gp', 'video/3gpp'],
  ['mp3', 'audio/mpeg'],
  ['m4a', 'audio/mp4'],
  ['m4b', 'audio/mp4'],
  ['ogg', 'audio/ogg'],
  ['oga', 'audio/ogg'],
  ['opus', 'audio/ogg'],
  ['wav', 'audio/wav'],
  ['aac', 'audio/aac'],
  ['flac', 'audio/flac'],
  ['weba', 'audio/webm'],
]);
const supportedTypes = new Set([...formats.values(), 'audio/opus', 'audio/3gpp']);
const aliases = new Map([
  ['image/jpg', 'image/jpeg'],
  ['application/x-pdf', 'application/pdf'],
  ['video/x-m4v', 'video/mp4'],
  ['audio/mp3', 'audio/mpeg'],
  ['audio/x-m4a', 'audio/mp4'],
  ['audio/x-wav', 'audio/wav'],
  ['audio/wave', 'audio/wav'],
  ['audio/x-flac', 'audio/flac'],
  ['audio/x-aac', 'audio/aac'],
]);

// Some uploads arrive as generic binary data. Only fall back to known file formats.
export function previewMimeType(file: PreviewFile): string | undefined {
  const mime = file.mimeType?.split(';')[0].trim().toLowerCase();
  if (supportedTypes.has(mime)) return mime;
  if (aliases.has(mime)) return aliases.get(mime);
  if (mime === 'application/ogg')
    return file.mediaType === MediaType.VIDEO ? 'video/ogg' : 'audio/ogg';
  if (mime && mime !== 'application/octet-stream' && mime !== 'binary/octet-stream') return;
  const extension = (
    file.extension?.replace(/^\./, '') ||
    file.filename.match(/\.([^.]+)$/)?.[1] ||
    ''
  ).toLowerCase();
  if (extension === 'ogg' && file.mediaType === MediaType.VIDEO) return 'video/ogg';
  if (file.mediaType === MediaType.AUDIO && (extension === 'webm' || extension === 'mp4')) {
    return 'audio/' + extension;
  }
  return formats.get(extension);
}

export function previewKind(file: PreviewFile) {
  const mime = previewMimeType(file);
  if (!mime) return undefined;
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'image';
}

export const previewIcons = {
  image: 'heroPhoto',
  pdf: 'heroDocument',
  video: 'heroFilm',
  audio: 'heroMusicalNote',
};

export interface PreviewSelection<T extends PreviewFile = Media> {
  files: T[];
  index: number;
  download?: (id: string) => Observable<Blob>;
}
