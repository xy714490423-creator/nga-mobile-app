import { Buffer } from 'buffer';
import { _dbcs as DBCSCodec, type DbcsCodecInstance } from 'iconv-lite/encodings/dbcs-codec';
import cp936Table from 'iconv-lite/encodings/tables/cp936.json';
import gb18030Ranges from 'iconv-lite/encodings/tables/gb18030-ranges.json';
import gbkAddedTable from 'iconv-lite/encodings/tables/gbk-added.json';

let cachedCodec: DbcsCodecInstance | null = null;

function getGb18030Codec(): DbcsCodecInstance {
  if (!cachedCodec) {
    cachedCodec = new DBCSCodec(
      {
        encodingName: 'gb18030',
        table: () => cp936Table.concat(gbkAddedTable),
        gb18030: () => gb18030Ranges,
        encodeSkipVals: [0x80],
        encodeAdd: { '€': 0xa2e3 },
      },
      {
        defaultCharUnicode: '\uFFFD',
        defaultCharSingleByte: '?',
      }
    );
  }
  return cachedCodec;
}

export function decodeGb18030(bytes: Uint8Array): string {
  const codec = getGb18030Codec();
  const decoder = new codec.decoder(undefined, codec);
  const buf = Buffer.isBuffer(bytes)
    ? bytes
    : Buffer.from(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength);
  const res = decoder.write(buf);
  const trail = decoder.end();
  return trail ? res + trail : res;
}

export function encodeGb18030(text: string): Uint8Array {
  const codec = getGb18030Codec();
  const encoder = new codec.encoder(undefined, codec);
  const res = encoder.write(text);
  const trail = encoder.end();
  if (trail && trail.length > 0) {
    const a = Buffer.isBuffer(res)
      ? res
      : Buffer.from(res.buffer as ArrayBuffer, res.byteOffset, res.byteLength);
    const b = Buffer.isBuffer(trail)
      ? trail
      : Buffer.from(trail.buffer as ArrayBuffer, trail.byteOffset, trail.byteLength);
    return Buffer.concat([a, b]);
  }
  return res;
}
