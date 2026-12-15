export interface ByteRange {
  start: number;
  end: number;
}

export type RangeParse =
  | { kind: "range"; start: number; end: number }
  | { kind: "unsatisfiable" }
  | { kind: "invalid" };

export function parseRangeHeader(header: string, size: number): RangeParse {
  const trimmed = header.trim();
  if (trimmed.slice(0, 6).toLowerCase() !== "bytes=") return { kind: "invalid" };

  const spec = trimmed.slice("bytes=".length);
  if (spec.includes(",")) return { kind: "invalid" };

  const dashIdx = spec.indexOf("-");
  if (dashIdx === -1) return { kind: "invalid" };

  const startStr = spec.slice(0, dashIdx);
  const endStr = spec.slice(dashIdx + 1);

  if (startStr !== "" && !/^\d+$/.test(startStr)) return { kind: "invalid" };
  if (endStr !== "" && !/^\d+$/.test(endStr)) return { kind: "invalid" };

  if (startStr === "") {
    if (endStr === "") return { kind: "invalid" };
    const suffix = Number(endStr);
    if (suffix === 0) return { kind: "invalid" };
    if (size === 0) return { kind: "unsatisfiable" };
    const length = Math.min(suffix, size);
    return { kind: "range", start: size - length, end: size - 1 };
  }

  const start = Number(startStr);
  if (start >= size) return { kind: "unsatisfiable" };

  let end: number;
  if (endStr === "") {
    end = size - 1;
  } else {
    end = Number(endStr);
    if (end < start) return { kind: "unsatisfiable" };
    end = Math.min(end, size - 1);
  }

  return { kind: "range", start, end };
}

export function sliceByteStream(
  body: ReadableStream<Uint8Array>,
  { start, end }: ByteRange,
  size: number,
): ReadableStream<Uint8Array> {
  let pos = 0;
  let finalSlice: Uint8Array | undefined;
  const limit = end + 1;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const chunkStart = pos;
        pos += chunk.byteLength;
        if (pos > size) throw new Error("Asset exceeds its declared size");
        if (pos <= start || chunk.byteLength === 0) return;

        const slice = chunk.subarray(Math.max(start - chunkStart, 0), limit - chunkStart);
        if (limit === size && pos === size) {
          // Don't deliver the advertised byte count until EOF confirms the suffix position.
          finalSlice = slice;
          return;
        }
        controller.enqueue(slice);
        if (pos >= limit) controller.terminate();
      },
      flush(controller) {
        if (pos < limit) throw new Error("Asset ended before the requested range was complete");
        if (finalSlice) controller.enqueue(finalSlice);
      },
    }),
  );
}
