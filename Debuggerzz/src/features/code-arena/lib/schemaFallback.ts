export interface DbErrorLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

/**
 * Extracts a column name from PostgREST PGRST204 schema-cache errors or Postgres 42703 errors.
 * Example PostgREST: "Could not find the 'instructor_designation' column of 'coding_battles' in the schema cache"
 * Example Postgres:  "column coding_battles.instructor_designation does not exist"
 */
export function extractMissingSchemaColumn(error: DbErrorLike | null | undefined): string | null {
  const msg = String(error?.message || '');
  if (!msg) return null;

  const pgrstMatch = msg.match(/Could not find the ['"]([a-zA-Z0-9_]+)['"] column of/i);
  if (pgrstMatch?.[1]) {
    return pgrstMatch[1];
  }

  const pgMatch = msg.match(/column\s+(?:["a-zA-Z0-9_]+\.)?["']?([a-zA-Z0-9_]+)["']?(?:\s+of\s+relation\s+[^ ]+)?\s+does\s+not\s+exist/i);
  if (pgMatch?.[1]) {
    return pgMatch[1];
  }

  return null;
}

/**
 * Runs an insert/update operation and automatically strips optional un-migrated columns
 * one by one if PostgREST rejects them as absent from the remote schema cache.
 */
export async function executeWithMissingColumnFallback<TResult extends { error: DbErrorLike | null }>(opts: {
  payload: Record<string, any>;
  optionalColumns: string[];
  run: (payload: Record<string, any>) => PromiseLike<TResult>;
}): Promise<{ result: TResult; finalPayload: Record<string, any>; strippedColumns: string[] }> {
  const optionalSet = new Set(opts.optionalColumns);
  let currentPayload: Record<string, any> = { ...opts.payload };
  const strippedColumns: string[] = [];
  const maxAttempts = opts.optionalColumns.length + 1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const result = await opts.run(currentPayload);
    if (!result.error) {
      return { result, finalPayload: currentPayload, strippedColumns };
    }

    const missingCol = extractMissingSchemaColumn(result.error);
    if (!missingCol || !optionalSet.has(missingCol) || !(missingCol in currentPayload)) {
      return { result, finalPayload: currentPayload, strippedColumns };
    }

    const nextPayload = { ...currentPayload };
    delete nextPayload[missingCol];
    currentPayload = nextPayload;
    strippedColumns.push(missingCol);
  }

  const finalResult = await opts.run(currentPayload);
  return { result: finalResult, finalPayload: currentPayload, strippedColumns };
}

