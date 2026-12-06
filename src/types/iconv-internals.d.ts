declare module 'iconv-lite/encodings/dbcs-codec' {
  export interface DbcsDecoder {
    write(buf: Uint8Array): string;
    end(): string | undefined;
  }
  export interface DbcsEncoder {
    write(str: string): Uint8Array;
    end(): Uint8Array | undefined;
  }
  export interface DbcsCodecInstance {
    decoder: new (options?: unknown, codec?: DbcsCodecInstance) => DbcsDecoder;
    encoder: new (options?: unknown, codec?: DbcsCodecInstance) => DbcsEncoder;
  }
  export const _dbcs: new (
    codecOptions: {
      encodingName: string;
      table: () => unknown[];
      gb18030?: () => unknown;
      encodeSkipVals?: number[];
      encodeAdd?: Record<string, number>;
    },
    iconv: { defaultCharUnicode: string; defaultCharSingleByte: string }
  ) => DbcsCodecInstance;
}

declare module 'iconv-lite/encodings/tables/cp936.json' {
  const data: unknown[];
  export default data;
}
declare module 'iconv-lite/encodings/tables/gbk-added.json' {
  const data: unknown[];
  export default data;
}
declare module 'iconv-lite/encodings/tables/gb18030-ranges.json' {
  const data: unknown;
  export default data;
}
