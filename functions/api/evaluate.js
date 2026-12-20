const FIELD_SPECS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'dayOfMonth', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'dayOfWeek', min: 0, max: 6 },
];

function parseField(raw, spec) {
  const values = new Set();
  const parts = String(raw || '').split(',');
  for (const part of parts) {
    if (!part) throw new Error(`Empty segment in ${spec.name}`);
    const [rangePart, stepPart] = part.split('/');
    if (part.split('/').length > 2) throw new Error(`Invalid step syntax "${part}" in ${spec.name}`);
    const step = stepPart !== undefined ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step < 1) {
      throw new Error(`Invalid step "${stepPart}" in ${spec.name}`);
    }
    let start = spec.min;
    let end = spec.max;
    if (rangePart !== '*') {
      if (rangePart.includes('-')) {
        const [aStr, bStr] = rangePart.split('-');
        if (rangePart.split('-').length !== 2) throw new Error(`Invalid range "${rangePart}" in ${spec.name}`);
        start = Number(aStr);
        end = Number(bStr);
      } else {
        start = Number(rangePart);
        end = stepPart !== undefined ? spec.max : start;
      }
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < spec.min || end > spec.max || start > end) {
        throw new Error(`Value out of range [${spec.min}-${spec.max}] for ${spec.name}: "${rangePart}"`);
      }
    }
    for (let v = start; v <= end; v += step) values.add(v);
  }
  return Array.from(values).sort((a, b) => a - b);
}

function humanizeCron(rawFields) {
  const [min, hr, dom, mon, dow] = rawFields;
  if (rawFields.every((f) => f === '*')) return 'Every minute';
  if (min.startsWith('*/') && hr === '*' && dom === '*' && mon === '*' && dow === '*') {
    return `Every ${min.slice(2)} minutes`;
  }
  if (/^\d+$/.test(min) && /^\d+$/.test(hr) && dom === '*' && mon === '*' && dow === '*') {
    return `Daily at ${hr.padStart(2, '0')}:${min.padStart(2, '0')} UTC`;
  }
  return `Cron schedule (${rawFields.join(' ')}) UTC`;
}

export function evaluateCron(expression, options = {}) {
  const expr = String(expression || '').trim();
  if (!expr) {
    const err = new Error('Missing required "expression" (5-field cron string).');
    err.code = 'INVALID_CRON_EXPRESSION';
    throw err;
  }
  const rawFields = expr.split(/\s+/);
  if (rawFields.length !== 5) {
    const err = new Error(`Expected 5 cron fields (minute hour dayOfMonth month dayOfWeek), got ${rawFields.length}.`);
    err.code = 'INVALID_CRON_EXPRESSION';
    throw err;
  }

  const parsed = {};
  const sets = {};
  for (let i = 0; i < FIELD_SPECS.length; i++) {
    try {
      const vals = parseField(rawFields[i], FIELD_SPECS[i]);
      parsed[FIELD_SPECS[i].name] = vals;
      sets[FIELD_SPECS[i].name] = new Set(vals);
    } catch (e) {
      const err = new Error(e.message);
      err.code = 'INVALID_CRON_EXPRESSION';
      err.field = FIELD_SPECS[i].name;
      throw err;
    }
  }

  const count = Math.min(Math.max(Number(options.count ?? 5) || 5, 1), 20);
  const baseDate = options.from ? new Date(options.from) : new Date();
  if (Number.isNaN(baseDate.getTime())) {
    const err = new Error(`Invalid ISO timestamp in "from": ${options.from}`);
    err.code = 'INVALID_TIMESTAMP';
    throw err;
  }

  const cursor = new Date(baseDate.getTime());
  cursor.setUTCSeconds(0, 0);
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);

  const nextRuns = [];
  const maxIterations = 525600; // 1 year in minutes
  for (let i = 0; i < maxIterations && nextRuns.length < count; i++) {
    const m = cursor.getUTCMonth() + 1;
    const d = cursor.getUTCDate();
    const dow = cursor.getUTCDay();
    const h = cursor.getUTCHours();
    const min = cursor.getUTCMinutes();
    if (
      sets.month.has(m) &&
      sets.dayOfMonth.has(d) &&
      sets.dayOfWeek.has(dow) &&
      sets.hour.has(h) &&
      sets.minute.has(min)
    ) {
      nextRuns.push(cursor.toISOString());
    }
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  }

  return {
    ok: true,
    service: 'cron-atlas',
    expression: expr,
    human: humanizeCron(rawFields),
    timezone: 'UTC',
    fields: parsed,
    nextRuns,
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
    },
  });
}

export async function onRequestPost(context) {
  try {
    const body = await context.request.json().catch(() => ({}));
    const result = evaluateCron(body.expression, { from: body.from, count: body.count });
    return jsonResponse(result, 200);
  } catch (err) {
    return jsonResponse(
      {
        ok: false,
        code: err.code || 'INVALID_CRON_EXPRESSION',
        error: err.message || 'Invalid cron expression',
        ...(err.field ? { field: err.field } : {}),
      },
      400
    );
  }
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const expression = url.searchParams.get('expression') || '*/15 * * * *';
  const count = url.searchParams.get('count');
  const from = url.searchParams.get('from');
  try {
    const result = evaluateCron(expression, { from, count });
    return jsonResponse(result, 200);
  } catch (err) {
    return jsonResponse(
      {
        ok: false,
        code: err.code || 'INVALID_CRON_EXPRESSION',
        error: err.message || 'Invalid cron expression',
        ...(err.field ? { field: err.field } : {}),
      },
      400
    );
  }
}
