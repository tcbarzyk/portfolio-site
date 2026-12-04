const END_SIGNATURE = 0x06054b50;
const ENTRY_SIGNATURE = 0x02014b50;
const END_LENGTH = 22;
const LONGEST_COMMENT = 0xffff;
/** Larger files than any song needs are refused rather than unpacked. */
const MAX_ENTRY_BYTES = 150 * 1024 * 1024;

export interface ZipEntry {
  name: string;
  read: () => Promise<Uint8Array<ArrayBuffer>>;
}

/** The files in a zip archive, such as an .osz. Contents are unpacked only when read. */
export function readZip(buffer: ArrayBuffer): ZipEntry[] {
  const view = new DataView(buffer);
  const damaged = () => new Error('not a readable zip archive');

  // The index is found from the record at the very end, which a comment may follow
  let end = buffer.byteLength - END_LENGTH;
  const stop = Math.max(end - LONGEST_COMMENT, 0);
  while (end >= stop && view.getUint32(end, true) !== END_SIGNATURE) end--;
  if (end < stop) throw damaged();

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new Error('zip64 archives are not supported');

  const entries: ZipEntry[] = [];
  const names = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (at + 46 > buffer.byteLength || view.getUint32(at, true) !== ENTRY_SIGNATURE) throw damaged();
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const skip = nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const header = view.getUint32(at + 42, true);
    const name = names.decode(new Uint8Array(buffer, at + 46, nameLength));
    at += 46 + skip;
    if (name.endsWith('/')) continue;

    entries.push({
      name,
      read: async () => {
        if (flags & 1) throw new Error(`${name} is encrypted`);
        if (size > MAX_ENTRY_BYTES) throw new Error(`${name} is too large`);
        if (header + 30 > buffer.byteLength) throw damaged();
        const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
        if (start + packed > buffer.byteLength) throw damaged();
        const data = new Uint8Array(buffer, start, packed);
        if (method === 0) return data.slice();
        if (method !== 8) throw new Error(`${name} uses an unsupported compression`);
        return inflate(data, size);
      },
    });
  }
  return entries;
}

/** Unpack deflated data that should come to exactly `size` bytes. */
async function inflate(data: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const result = new Uint8Array(size);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > size) {
      void reader.cancel();
      throw new Error('zip entry is larger than it claims');
    }
    result.set(value, length);
    length += value.length;
  }
  if (length !== size) throw new Error('zip entry is cut short');
  return result;
}
