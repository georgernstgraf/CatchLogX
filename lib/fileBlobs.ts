/**
 * Storage conventions for {@link FileBlob} rows (#131). File bytes live in
 * PostgreSQL; these helpers keep the mime/size rules in one place and stay
 * free of I/O so they are trivial to unit test.
 */

export const XLSX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Input for a new `FileBlob` row. */
export type FileBlobInput = {
  fileName: string;
  mimeType: string;
  data: Buffer;
};

/**
 * Prisma (>= 6.19) types BYTEA as `Uint8Array<ArrayBuffer>`, a plain `Buffer`
 * is `Buffer<ArrayBufferLike>` (#175). Node backs a Buffer with a
 * `SharedArrayBuffer` only when one is passed in explicitly — uploads and
 * templates never are — so the bytes go through as they are (no copy of a
 * 500 MiB upload, #132). Only a shared backing store is copied.
 */
function toBytes(data: Buffer): Uint8Array<ArrayBuffer> {
  if (data.buffer instanceof ArrayBuffer) {
    return data as Uint8Array<ArrayBuffer>;
  }
  return new Uint8Array(data);
}

/** Shapes a file buffer into the fields of a `FileBlob` row. */
export function buildFileBlobData({ fileName, mimeType, data }: FileBlobInput) {
  return {
    fileName,
    mimeType,
    sizeBytes: data.length,
    data: toBytes(data),
  };
}

/** Prisma hands BYTEA back as `Uint8Array`; normalise it to a `Buffer`. */
export function blobToBuffer(data: Uint8Array): Buffer {
  return Buffer.from(data);
}
