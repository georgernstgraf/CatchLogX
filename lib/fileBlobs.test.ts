import { describe, expect, expectTypeOf, it } from "vitest";
import type { Prisma } from "@/app/generated/prisma";
import { blobToBuffer, buildFileBlobData, XLSX_MIME_TYPE } from "@/lib/fileBlobs";

// Tests for the FileBlob storage helpers (#131).

describe("buildFileBlobData", () => {
  // Prisma 6.19 types BYTEA as `Uint8Array<ArrayBuffer>`; a plain
  // `Buffer<ArrayBufferLike>` no longer fits the nested `blob: { create }` of
  // imports and template files (#175, Dependabot PR #218 failed on this).
  // `npm run typecheck` checks this file, so the assertion fails the gate.
  it("fits the nested FileBlob create of imports and template files", () => {
    const blob = buildFileBlobData({
      fileName: "upload.xlsx",
      mimeType: XLSX_MIME_TYPE,
      data: Buffer.from(new ArrayBuffer(3)),
    });
    expectTypeOf(blob).toExtend<Prisma.FileBlobCreateWithoutImportsInput>();
    expectTypeOf(blob).toExtend<Prisma.FileBlobCreateWithoutTemplateFilesInput>();
  });

  // Uploads reach 500 MiB (#132) on a ~3.8 GB host: shaping the row must not
  // copy the bytes.
  it("hands the upload bytes through without copying them", () => {
    const data = Buffer.from(new ArrayBuffer(8), 2, 4);
    const blob = buildFileBlobData({
      fileName: "upload.xlsx",
      mimeType: XLSX_MIME_TYPE,
      data,
    });
    expect(blob.data.buffer).toBe(data.buffer);
    expect(blob.data.byteOffset).toBe(2);
    expect(blob.data.byteLength).toBe(4);
  });

  it("copies a buffer backed by shared memory instead of passing it on", () => {
    const shared = Buffer.from(new SharedArrayBuffer(3));
    shared.set([7, 8, 9]);
    const blob = buildFileBlobData({
      fileName: "upload.xlsx",
      mimeType: XLSX_MIME_TYPE,
      data: shared,
    });
    expect(blob.data.buffer).toBeInstanceOf(ArrayBuffer);
    expect([...blob.data]).toEqual([7, 8, 9]);
  });

  it("derives the byte size from the buffer", () => {
    const data = Buffer.from("hello");
    expect(
      buildFileBlobData({
        fileName: "upload.xlsx",
        mimeType: XLSX_MIME_TYPE,
        data,
      }),
    ).toEqual({
      fileName: "upload.xlsx",
      mimeType: XLSX_MIME_TYPE,
      sizeBytes: 5,
      data,
    });
  });

  it("reports zero for an empty buffer", () => {
    const { sizeBytes } = buildFileBlobData({
      fileName: "empty.xlsx",
      mimeType: XLSX_MIME_TYPE,
      data: Buffer.alloc(0),
    });
    expect(sizeBytes).toBe(0);
  });
});

describe("blobToBuffer", () => {
  it("converts the Uint8Array Prisma returns back to a Buffer", () => {
    const buffer = blobToBuffer(new Uint8Array([1, 2, 3]));
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.equals(Buffer.from([1, 2, 3]))).toBe(true);
  });
});
