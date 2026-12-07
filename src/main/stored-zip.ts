import { once } from "node:events";
import { createReadStream, createWriteStream } from "node:fs";
import { access, type FileHandle, open, rename, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { crc32 } from "node:zlib";

export const INVALID_FILE_MESSAGE = "Tệp không hợp lệ.";
export const FILE_GREW_MESSAGE = "Một tệp thay đổi trong lúc xuất. Hãy thử lại.";

export class InvalidZipError extends Error {
  constructor() {
    super(INVALID_FILE_MESSAGE);
  }
}

export type ZipSource = { path: string } & ({ file: string } | { bytes: Uint8Array });

export interface ZipWriteOptions {
  onProgress?: (bytesWritten: number) => void;
  zip64Above?: number;
}

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_EXTRA_ID = 0x0001;
const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const EOCD_SIZE = 22;
const ZIP64_EOCD_SIZE = 56;
const ZIP64_LOCATOR_SIZE = 20;
const MAX_32 = 0xffffffff;
const MAX_16 = 0xffff;
const MAX_COMMENT = 0xffff;
const UTF8_FLAG = 0x800;
const ENCRYPTED_FLAG = 0x1;
const VERSION_PLAIN = 20;
const VERSION_ZIP64 = 45;
const MADE_BY_UNIX = 3 << 8;
const REGULAR_FILE_MODE = 0o100644;
const CHUNK_BYTES = 1024 * 1024;
const MAX_TEXT_BYTES = 64 * 1024 * 1024;
const MAX_DIRECTORY_BYTES = 512 * 1024 * 1024;

interface WrittenEntry {
  name: Buffer;
  offset: number;
  size: number;
  crc: number;
  time: number;
  date: number;
  zip64Sizes: boolean;
}

function dosDateTime(at: Date): { time: number; date: number } {
  const year = Math.min(Math.max(at.getFullYear(), 1980), 2107);
  return {
    time: (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
  };
}

function zip64Extra(values: readonly number[]): Buffer {
  if (values.length === 0) return Buffer.alloc(0);
  const extra = Buffer.alloc(4 + 8 * values.length);
  extra.writeUInt16LE(ZIP64_EXTRA_ID, 0);
  extra.writeUInt16LE(8 * values.length, 2);
  values.forEach((value, index) => {
    extra.writeBigUInt64LE(BigInt(value), 4 + 8 * index);
  });
  return extra;
}

function localHeader(entry: WrittenEntry): Buffer {
  const extra = entry.zip64Sizes ? zip64Extra([entry.size, entry.size]) : Buffer.alloc(0);
  const header = Buffer.alloc(LOCAL_HEADER_SIZE);
  const storedSize = entry.zip64Sizes ? MAX_32 : entry.size;
  header.writeUInt32LE(LOCAL_SIGNATURE, 0);
  header.writeUInt16LE(entry.zip64Sizes ? VERSION_ZIP64 : VERSION_PLAIN, 4);
  header.writeUInt16LE(UTF8_FLAG, 6);
  header.writeUInt16LE(0, 8);
  header.writeUInt16LE(entry.time, 10);
  header.writeUInt16LE(entry.date, 12);
  header.writeUInt32LE(entry.crc, 14);
  header.writeUInt32LE(storedSize, 18);
  header.writeUInt32LE(storedSize, 22);
  header.writeUInt16LE(entry.name.length, 26);
  header.writeUInt16LE(extra.length, 28);
  return Buffer.concat([header, entry.name, extra]);
}

function centralHeader(entry: WrittenEntry, zip64Above: number): Buffer {
  const offsetNeedsZip64 = entry.offset >= zip64Above;
  const extra = zip64Extra([
    ...(entry.zip64Sizes ? [entry.size, entry.size] : []),
    ...(offsetNeedsZip64 ? [entry.offset] : []),
  ]);
  const usesZip64 = extra.length > 0;
  const storedSize = entry.zip64Sizes ? MAX_32 : entry.size;
  const header = Buffer.alloc(CENTRAL_HEADER_SIZE);
  header.writeUInt32LE(CENTRAL_SIGNATURE, 0);
  header.writeUInt16LE(MADE_BY_UNIX | VERSION_ZIP64, 4);
  header.writeUInt16LE(usesZip64 ? VERSION_ZIP64 : VERSION_PLAIN, 6);
  header.writeUInt16LE(UTF8_FLAG, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(entry.time, 12);
  header.writeUInt16LE(entry.date, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(storedSize, 20);
  header.writeUInt32LE(storedSize, 24);
  header.writeUInt16LE(entry.name.length, 28);
  header.writeUInt16LE(extra.length, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE((REGULAR_FILE_MODE << 16) >>> 0, 38);
  header.writeUInt32LE(offsetNeedsZip64 ? MAX_32 : entry.offset, 42);
  return Buffer.concat([header, entry.name, extra]);
}

function endRecords(
  directory: { count: number; size: number; offset: number },
  zip64Above: number,
): Buffer {
  const needsZip64 =
    directory.count >= Math.min(MAX_16, zip64Above) ||
    directory.size >= zip64Above ||
    directory.offset >= zip64Above;
  const end = Buffer.alloc(EOCD_SIZE);
  end.writeUInt32LE(EOCD_SIGNATURE, 0);
  end.writeUInt16LE(needsZip64 ? MAX_16 : directory.count, 8);
  end.writeUInt16LE(needsZip64 ? MAX_16 : directory.count, 10);
  end.writeUInt32LE(needsZip64 ? MAX_32 : directory.size, 12);
  end.writeUInt32LE(needsZip64 ? MAX_32 : directory.offset, 16);
  if (!needsZip64) return end;
  const zip64End = Buffer.alloc(ZIP64_EOCD_SIZE);
  zip64End.writeUInt32LE(ZIP64_EOCD_SIGNATURE, 0);
  zip64End.writeBigUInt64LE(BigInt(ZIP64_EOCD_SIZE - 12), 4);
  zip64End.writeUInt16LE(MADE_BY_UNIX | VERSION_ZIP64, 12);
  zip64End.writeUInt16LE(VERSION_ZIP64, 14);
  zip64End.writeBigUInt64LE(BigInt(directory.count), 24);
  zip64End.writeBigUInt64LE(BigInt(directory.count), 32);
  zip64End.writeBigUInt64LE(BigInt(directory.size), 40);
  zip64End.writeBigUInt64LE(BigInt(directory.offset), 48);
  const locator = Buffer.alloc(ZIP64_LOCATOR_SIZE);
  locator.writeUInt32LE(ZIP64_LOCATOR_SIGNATURE, 0);
  locator.writeBigUInt64LE(BigInt(directory.offset + directory.size), 8);
  locator.writeUInt32LE(1, 16);
  return Buffer.concat([zip64End, locator, end]);
}

class ArchiveOut {
  position = 0;

  constructor(
    private readonly handle: FileHandle,
    private readonly onProgress?: (bytesWritten: number) => void,
  ) {}

  async append(bytes: Uint8Array) {
    let done = 0;
    while (done < bytes.length) {
      const { bytesWritten } = await this.handle.write(
        bytes,
        done,
        bytes.length - done,
        this.position,
      );
      done += bytesWritten;
      this.position += bytesWritten;
    }
    this.onProgress?.(this.position);
  }

  async writeAt(bytes: Buffer, position: number) {
    let done = 0;
    while (done < bytes.length) {
      const { bytesWritten } = await this.handle.write(
        bytes,
        done,
        bytes.length - done,
        position + done,
      );
      done += bytesWritten;
    }
  }
}

interface OpenedSource {
  expectedSize: number;
  modified: Date;
  chunks(): AsyncIterable<Uint8Array>;
  close(): Promise<void>;
}

const vanished = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

async function openSource(source: ZipSource): Promise<OpenedSource | null> {
  if ("bytes" in source) {
    return {
      expectedSize: source.bytes.length,
      modified: new Date(),
      async *chunks() {
        yield source.bytes;
      },
      close: async () => {},
    };
  }
  let handle: FileHandle;
  try {
    handle = await open(source.file, "r");
  } catch (error) {
    if (vanished(error)) return null;
    throw error;
  }
  const info = await handle.stat();
  return {
    expectedSize: info.size,
    modified: info.mtime,
    async *chunks() {
      const buffer = Buffer.alloc(CHUNK_BYTES);
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, CHUNK_BYTES, null);
        if (bytesRead === 0) return;
        yield buffer.subarray(0, bytesRead);
      }
    },
    close: () => handle.close(),
  };
}

async function appendEntry(
  out: ArchiveOut,
  source: ZipSource,
  zip64Above: number,
): Promise<WrittenEntry | null> {
  const opened = await openSource(source);
  if (!opened) return null;
  try {
    const entry: WrittenEntry = {
      name: Buffer.from(source.path, "utf8"),
      offset: out.position,
      size: 0,
      crc: 0,
      ...dosDateTime(opened.modified),
      zip64Sizes: opened.expectedSize >= zip64Above,
    };
    await out.append(localHeader(entry));
    for await (const chunk of opened.chunks()) {
      entry.crc = crc32(chunk, entry.crc);
      entry.size += chunk.length;
      await out.append(chunk);
    }
    if (!entry.zip64Sizes && entry.size >= zip64Above) throw new Error(FILE_GREW_MESSAGE);
    await out.writeAt(localHeader(entry), entry.offset);
    return entry;
  } finally {
    await opened.close();
  }
}

async function writeArchive(
  handle: FileHandle,
  sources: readonly ZipSource[],
  options: ZipWriteOptions,
) {
  const zip64Above = Math.min(options.zip64Above ?? MAX_32, MAX_32);
  const out = new ArchiveOut(handle, options.onProgress);
  const entries: WrittenEntry[] = [];
  for (const source of sources) {
    const entry = await appendEntry(out, source, zip64Above);
    if (entry) entries.push(entry);
  }
  const directoryOffset = out.position;
  const directory = Buffer.concat(entries.map((entry) => centralHeader(entry, zip64Above)));
  await out.append(directory);
  await out.append(
    endRecords(
      { count: entries.length, size: directory.length, offset: directoryOffset },
      zip64Above,
    ),
  );
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

function alreadyExists(target: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${target} already exists`), { code: "EEXIST" });
}

export async function writeStoredZip(
  target: string,
  sources: readonly ZipSource[],
  options: ZipWriteOptions = {},
) {
  if (await exists(target)) throw alreadyExists(target);
  const partial = `${target}.part`;
  const handle = await open(partial, "w");
  try {
    await writeArchive(handle, sources, options);
    await handle.sync();
    await handle.close();
    if (await exists(target)) throw alreadyExists(target);
    await rename(partial, target);
  } catch (error) {
    await handle.close().catch(() => undefined);
    await rm(partial, { force: true });
    throw error;
  }
}

export interface ZipEntry {
  path: string;
  size: number;
  offset: number;
}

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  if (bytesRead !== length) throw new InvalidZipError();
  return buffer;
}

function safeNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new InvalidZipError();
  return Number(value);
}

function findEndRecord(tail: Buffer): number {
  for (let at = tail.length - EOCD_SIZE; at >= 0; at--) {
    if (tail.readUInt32LE(at) === EOCD_SIGNATURE) return at;
  }
  throw new InvalidZipError();
}

function zip64ExtraValues(extra: Buffer, wanted: number): number[] {
  let at = 0;
  while (at + 4 <= extra.length) {
    const id = extra.readUInt16LE(at);
    const length = extra.readUInt16LE(at + 2);
    const end = at + 4 + length;
    if (end > extra.length) throw new InvalidZipError();
    if (id === ZIP64_EXTRA_ID) {
      if (length < wanted * 8) throw new InvalidZipError();
      return Array.from({ length: wanted }, (_, index) =>
        safeNumber(extra.readBigUInt64LE(at + 4 + index * 8)),
      );
    }
    at = end;
  }
  throw new InvalidZipError();
}

interface CentralNumbers {
  size: number;
  compressed: number;
  offset: number;
}

function resolveZip64(numbers: CentralNumbers, extra: Buffer): CentralNumbers {
  const fields = (["size", "compressed", "offset"] as const).filter((f) => numbers[f] === MAX_32);
  if (fields.length === 0) return numbers;
  const values = zip64ExtraValues(extra, fields.length);
  const resolved = { ...numbers };
  fields.forEach((field, index) => {
    resolved[field] = values[index] as number;
  });
  return resolved;
}

function parseCentralDirectory(directory: Buffer, count: number, dataEnd: number): ZipEntry[] {
  if (count * CENTRAL_HEADER_SIZE > directory.length) throw new InvalidZipError();
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let index = 0; index < count; index++) {
    if (
      at + CENTRAL_HEADER_SIZE > directory.length ||
      directory.readUInt32LE(at) !== CENTRAL_SIGNATURE
    ) {
      throw new InvalidZipError();
    }
    const flags = directory.readUInt16LE(at + 8);
    const method = directory.readUInt16LE(at + 10);
    const nameLength = directory.readUInt16LE(at + 28);
    const extraLength = directory.readUInt16LE(at + 30);
    const commentLength = directory.readUInt16LE(at + 32);
    const nameEnd = at + CENTRAL_HEADER_SIZE + nameLength;
    const extraEnd = nameEnd + extraLength;
    if (extraEnd > directory.length) throw new InvalidZipError();
    const { size, compressed, offset } = resolveZip64(
      {
        compressed: directory.readUInt32LE(at + 20),
        size: directory.readUInt32LE(at + 24),
        offset: directory.readUInt32LE(at + 42),
      },
      directory.subarray(nameEnd, extraEnd),
    );
    if (method !== 0 || flags & ENCRYPTED_FLAG || compressed !== size) throw new InvalidZipError();
    if (offset + size > dataEnd) throw new InvalidZipError();
    const name = directory.subarray(at + CENTRAL_HEADER_SIZE, nameEnd);
    const path = name.toString(flags & UTF8_FLAG ? "utf8" : "latin1");
    entries.push({ path, size, offset });
    at = extraEnd + commentLength;
  }
  return entries;
}

export interface StoredZip {
  entries: ZipEntry[];
  readText(path: string): Promise<string | null>;
  extract(entry: ZipEntry, target: string): Promise<void>;
  close(): Promise<void>;
}

interface DirectoryPlace {
  count: number;
  size: number;
  offset: number;
  mustEndBy: number;
}

async function zip64Place(handle: FileHandle, endAt: number): Promise<DirectoryPlace | null> {
  const locatorAt = endAt - ZIP64_LOCATOR_SIZE;
  if (locatorAt < 0) return null;
  const locator = await readAt(handle, locatorAt, ZIP64_LOCATOR_SIZE);
  if (locator.readUInt32LE(0) !== ZIP64_LOCATOR_SIGNATURE) return null;
  const recordAt = safeNumber(locator.readBigUInt64LE(8));
  if (recordAt + ZIP64_EOCD_SIZE > locatorAt) throw new InvalidZipError();
  const record = await readAt(handle, recordAt, ZIP64_EOCD_SIZE);
  if (record.readUInt32LE(0) !== ZIP64_EOCD_SIGNATURE) throw new InvalidZipError();
  return {
    count: safeNumber(record.readBigUInt64LE(32)),
    size: safeNumber(record.readBigUInt64LE(40)),
    offset: safeNumber(record.readBigUInt64LE(48)),
    mustEndBy: recordAt,
  };
}

async function directoryPlace(handle: FileHandle, fileSize: number): Promise<DirectoryPlace> {
  if (fileSize < EOCD_SIZE) throw new InvalidZipError();
  const tailLength = Math.min(fileSize, EOCD_SIZE + MAX_COMMENT);
  const tail = await readAt(handle, fileSize - tailLength, tailLength);
  const end = findEndRecord(tail);
  const endAt = fileSize - tailLength + end;
  const zip64 = await zip64Place(handle, endAt);
  if (zip64) return zip64;
  return {
    count: tail.readUInt16LE(end + 10),
    size: tail.readUInt32LE(end + 12),
    offset: tail.readUInt32LE(end + 16),
    mustEndBy: endAt,
  };
}

async function readDirectory(
  handle: FileHandle,
): Promise<{ entries: ZipEntry[]; directoryOffset: number }> {
  const { size } = await handle.stat();
  const place = await directoryPlace(handle, size);
  if (place.size > MAX_DIRECTORY_BYTES || place.offset + place.size > place.mustEndBy) {
    throw new InvalidZipError();
  }
  const directory = await readAt(handle, place.offset, place.size);
  const entries = parseCentralDirectory(directory, place.count, place.offset);
  if (new Set(entries.map((e) => e.path)).size !== entries.length) throw new InvalidZipError();
  return { entries, directoryOffset: place.offset };
}

async function dataStart(handle: FileHandle, entry: ZipEntry, dataEnd: number): Promise<number> {
  const header = await readAt(handle, entry.offset, LOCAL_HEADER_SIZE);
  if (header.readUInt32LE(0) !== LOCAL_SIGNATURE) throw new InvalidZipError();
  const start =
    entry.offset + LOCAL_HEADER_SIZE + header.readUInt16LE(26) + header.readUInt16LE(28);
  if (start + entry.size > dataEnd) throw new InvalidZipError();
  return start;
}

export async function openStoredZip(file: string): Promise<StoredZip> {
  const handle = await open(file, "r");
  try {
    const { entries, directoryOffset } = await readDirectory(handle);
    return {
      entries,
      async readText(path) {
        const entry = entries.find((e) => e.path === path);
        if (!entry) return null;
        if (entry.size > MAX_TEXT_BYTES) throw new InvalidZipError();
        const start = await dataStart(handle, entry, directoryOffset);
        return (await readAt(handle, start, entry.size)).toString("utf8");
      },
      async extract(entry, target) {
        const start = await dataStart(handle, entry, directoryOffset);
        const out = createWriteStream(target);
        if (entry.size === 0) {
          out.end();
          await once(out, "finish");
          return;
        }
        await pipeline(createReadStream(file, { start, end: start + entry.size - 1 }), out);
      },
      close: () => handle.close(),
    };
  } catch (error) {
    await handle.close();
    throw error;
  }
}
