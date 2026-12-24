const DEFAULT_MAX_POINTS = 16;

function finiteTimestamp(value) {
  const timestamp = new Date(value ?? NaN).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function toMicroTrendPrice(value) {
  if (value == null || String(value).trim() === '') return null;
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

function idOrder(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function compareEntries(left, right) {
  if (left.timestamp !== right.timestamp) return left.timestamp - right.timestamp;
  const leftId = idOrder(left.record?.id);
  const rightId = idOrder(right.record?.id);
  if (leftId !== null && rightId !== null && leftId !== rightId) return leftId - rightId;
  return left.sourceIndex - right.sourceIndex;
}

// Only successful, non-negative, finite prices with a real timestamp can become
// a micro-trend reading. Failed or malformed captures create a visual break.
export function normalizeMicroTrend(records) {
  const entries = (Array.isArray(records) ? records : [])
    .map((record, sourceIndex) => ({
      record,
      sourceIndex,
      timestamp: finiteTimestamp(record?.fetched_at),
      price: toMicroTrendPrice(record?.price),
    }))
    .filter(entry => entry.timestamp !== null)
    .sort(compareEntries);

  const points = [];
  let gap = false;
  for (const entry of entries) {
    const valid = entry.record?.status === 'success' && entry.price !== null;
    if (!valid) {
      gap = true;
      continue;
    }
    points.push({
      record: entry.record,
      sourceIndex: entry.sourceIndex,
      sequence: points.length,
      timestamp: entry.timestamp,
      price: entry.price,
      breakBefore: points.length > 0 && gap,
    });
    gap = false;
  }
  return points;
}

// Sampling selects existing observations only. It never interpolates or adds a
// point, while the full set remains available for the line and keyboard cursor.
export function sampleMicroTrend(points, maxPoints = DEFAULT_MAX_POINTS) {
  const source = Array.isArray(points) ? points : [];
  if (source.length <= 1) return source.slice();
  const limit = Math.max(2, Math.floor(Number(maxPoints) || DEFAULT_MAX_POINTS));
  if (source.length <= limit) return source.slice();
  return Array.from({length: limit}, (_, index) => {
    const position = Math.round(index * (source.length - 1) / (limit - 1));
    return source[position];
  }).filter((point, index, selected) => index === 0 || point !== selected[index - 1]);
}

function segmentsOf(points) {
  const segments = [];
  let segment = [];
  for (const point of points) {
    if (point.breakBefore && segment.length) {
      segments.push(segment);
      segment = [];
    }
    segment.push(point);
  }
  if (segment.length) segments.push(segment);
  return segments;
}

export function microTrendScale(points) {
  const values = (Array.isArray(points) ? points : []).map(point => point.price).filter(Number.isFinite);
  if (!values.length) return {minimum: null, maximum: null, lower: null, upper: null, ticks: [], flat: false};
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  if (minimum === maximum) {
    return {minimum, maximum, lower: minimum, upper: maximum, ticks: [minimum], flat: true};
  }
  const padding = Math.max((maximum - minimum) * .14, Math.max(maximum, 1) * .012);
  const lower = Math.max(0, minimum - padding);
  const upper = maximum + padding;
  return {
    minimum,
    maximum,
    lower,
    upper,
    ticks: [lower, (lower + upper) / 2, upper],
    flat: false,
  };
}

export function formatMicroTick(value) {
  if (!Number.isFinite(value)) return '--';
  if (value === 0) return '¥0';
  const digits = Math.abs(value) < 10 ? 2 : Math.abs(value) < 100 ? 1 : 0;
  return `¥${value.toFixed(digits)}`;
}

export function microTrendModel(records, maxPoints = DEFAULT_MAX_POINTS) {
  const allPoints = normalizeMicroTrend(records);
  const markers = sampleMicroTrend(allPoints, maxPoints);
  const first = allPoints[0] || null;
  const last = allPoints.at(-1) || null;
  const previous = allPoints.length > 1 && !last.breakBefore ? allPoints.at(-2) : null;
  const duration = first && last ? Math.max(0, last.timestamp - first.timestamp) : 0;
  const change = previous && last ? last.price - previous.price : null;
  const rangeChange = first && last ? last.price - first.price : null;
  return {
    allPoints,
    markers,
    segments: segmentsOf(allPoints),
    scale: microTrendScale(allPoints),
    first,
    last,
    previous,
    duration,
    change,
    rangeChange,
    state: !allPoints.length ? 'empty'
      : allPoints.length === 1 ? 'single'
        : duration === 0 ? 'same-time'
          : microTrendScale(allPoints).flat ? 'flat' : 'trend',
  };
}

export {DEFAULT_MAX_POINTS as MICRO_TREND_MAX_POINTS};

