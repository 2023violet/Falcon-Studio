// Disposable TECH-01 experiment. Synthetic data only; no device access.
export const datasets = Object.freeze({
  D01: [4, 1000, 10], D02: [8, 5000, 60], D03: [16, 10000, 60],
  D04: [32, 10000, 120], D05: [64, 20000, 60],
});

export function history(id) {
  const [channels, hz, seconds] = datasets[id];
  const rows = hz * seconds;
  const values = Array.from({ length: channels }, (_, ch) => {
    const samples = new Float32Array(rows);
    for (let i = 0; i < rows; i++) {
      const phase = (i * (ch + 1)) % 257;
      const triangle = 1 - Math.abs(phase - 128) / 64;
      samples[i] = triangle * 0.6 + (i >= rows / 3 ? 0.3 : 0) + i / rows * 0.15;
    }
    samples[17 + ch] = 3.5;
    samples[37 + ch] = -3.5;
    samples.fill(NaN, Math.floor(rows / 2), Math.floor(rows / 2) + 11);
    return samples;
  });
  return { id, hz, rows, values };
}

// Return original sample indices as independent line pairs. Each contiguous
// finite run within a bucket retains first, last, minimum and maximum in time order.
export function envelope(samples, start, end, buckets) {
  if (![start, end, buckets].every(Number.isSafeInteger) || start < 0 ||
      end > samples.length || end <= start || buckets < 1) throw new RangeError('viewport');
  const width = Math.ceil((end - start) / buckets);
  const pairs = [];
  let previous = -1;
  for (let lo = start; lo < end; lo += width) {
    const hi = Math.min(lo + width, end);
    for (let i = lo; i < hi;) {
      if (!Number.isFinite(samples[i])) { previous = -1; i++; continue; }
      const first = i;
      let min = i, max = i;
      while (++i < hi && Number.isFinite(samples[i])) {
        if (samples[i] < samples[min]) min = i;
        if (samples[i] > samples[max]) max = i;
      }
      const last = i - 1;
      const points = [first, Math.min(min, max), Math.max(min, max), last];
      if (previous >= 0) pairs.push(previous, first);
      if (first === last) pairs.push(first, first);
      for (let j = 1; j < points.length; j++) {
        if (points[j] !== points[j - 1]) pairs.push(points[j - 1], points[j]);
      }
      previous = last;
    }
  }
  return pairs;
}

export const palette = [[0.35,0.78,1],[0.32,0.92,0.67],[1,0.7,0.3],[0.78,0.62,1],
  [1,0.44,0.57],[0.4,0.85,0.84],[0.9,0.91,0.45],[0.7,0.75,0.86]];

export function geometry(data, start, end, buckets) {
  const groups = [], indices = [];
  let count = 0;
  for (let ch = 0; ch < data.values.length; ch++) {
    const pairs = envelope(data.values[ch], start, end, buckets);
    indices.push(pairs);
    groups.push({ begin: count, end: count + pairs.length, color: palette[ch % palette.length] });
    count += pairs.length;
  }
  // Allocate packed output exactly once instead of growing a boxed JS array.
  const vertices = new Float32Array(count * 5);
  const span = Math.max(1, end - start - 1);
  let offset = 0;
  for (let ch = 0; ch < indices.length; ch++) {
    const samples = data.values[ch], pairs = indices[ch], color = groups[ch].color;
    for (let k = 0; k < pairs.length; k++) {
      const i = pairs[k];
      let x = (i - start) / span * 2 - 1;
      const y = 1 - 2 * (ch + 0.5 - samples[i] / 8) / data.values.length;
      // A singleton needs a visible tick rather than a zero-length line.
      if (k % 2 && i === pairs[k - 1]) x += x < 0 ? 1 / buckets : -1 / buckets;
      vertices[offset++] = x;
      vertices[offset++] = y;
      vertices[offset++] = color[0];
      vertices[offset++] = color[1];
      vertices[offset++] = color[2];
    }
  }
  return { vertices, groups };
}

// Explicit synthetic ingress events for later session/clock tests. No decoder claim.
export const ingressFixture = Object.freeze([
  { epoch: 1, seq: 7, tick: 4294967294, kind: 'start' },
  { epoch: 1, seq: 8, tick: 1, kind: 'wrap' },
  { epoch: 1, seq: 8, tick: 1, kind: 'duplicate' },
  { epoch: 1, seq: 10, tick: 4, kind: 'gap' },
  { epoch: 1, seq: 9, tick: 2, kind: 'late' },
  { epoch: 2, seq: 0, tick: 0, kind: 'restart' },
]);
