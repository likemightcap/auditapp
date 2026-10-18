export class AuditDataError extends Error {
  readonly path: string;

  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "AuditDataError";
    this.path = path;
  }
}

export interface Schema<T> {
  parse(value: unknown, path?: string): T;
  create(): T;
}

export type Infer<S> = S extends Schema<infer T> ? T : never;

function fail(path: string, message: string): never {
  throw new AuditDataError(path, message);
}

export function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    fail(path, "Expected a plain object");
  }
  return value as Record<string, unknown>;
}

export const text: Schema<string> = {
  parse: (value, path = "$") => typeof value === "string" ? value : fail(path, "Expected text"),
  create: () => "",
};

export const number: Schema<number> = {
  parse: (value, path = "$") => typeof value === "number" && Number.isFinite(value)
    ? value : fail(path, "Expected a finite number"),
  create: () => 0,
};

export const boolean: Schema<boolean> = {
  parse: (value, path = "$") => typeof value === "boolean" ? value : fail(path, "Expected a boolean"),
  create: () => false,
};

export function literal<const T extends string | number>(expected: T): Schema<T> {
  return {
    parse: (value, path = "$") => value === expected ? expected : fail(path, `Expected ${expected}`),
    create: () => expected,
  };
}

export function choice<const T extends readonly [string, ...string[]]>(values: T): Schema<T[number]> {
  return {
    parse(value, path = "$") {
      if (typeof value !== "string" || !values.includes(value)) fail(path, "Unrecognized option code");
      return value;
    },
    create: () => values[0],
  };
}

export function nullable<T>(schema: Schema<T>): Schema<T | null> {
  return {
    parse: (value, path = "$") => value === null ? null : schema.parse(value, path),
    create: () => null,
  };
}

export function array<T>(schema: Schema<T>): Schema<T[]> {
  return {
    parse(value, path = "$") {
      if (!Array.isArray(value)) fail(path, "Expected an array");
      return Array.from(value, (item: unknown, i) => schema.parse(item, `${path}[${i}]`));
    },
    create: () => [],
  };
}

export function object<const S extends Record<string, Schema<unknown>>>(shape: S): Schema<{
  -readonly [K in keyof S]: Infer<S[K]>;
}> {
  type Result = { -readonly [K in keyof S]: Infer<S[K]> };
  return {
    parse(value, path = "$") {
      const input = record(value, path);
      for (const key of Object.keys(input)) {
        if (!Object.hasOwn(shape, key)) fail(`${path}.${key}`, "Unexpected property");
      }
      const result: Record<string, unknown> = {};
      for (const [key, schema] of Object.entries(shape)) {
        if (!Object.hasOwn(input, key)) fail(`${path}.${key}`, "Missing property");
        result[key] = schema.parse(input[key], `${path}.${key}`);
      }
      return result as Result;
    },
    create() {
      return Object.fromEntries(Object.entries(shape).map(([key, schema]) => [key, schema.create()])) as Result;
    },
  };
}

export function union<const S extends readonly Schema<unknown>[]>(...schemas: S): Schema<Infer<S[number]>> {
  return {
    parse(value, path = "$") {
      for (const schema of schemas) {
        try {
          return schema.parse(value, path) as Infer<S[number]>;
        } catch (error) {
          if (!(error instanceof AuditDataError)) throw error;
        }
      }
      return fail(path, "Invalid field state or value");
    },
    create: () => schemas[0].create() as Infer<S[number]>,
  };
}

export function refined<T>(schema: Schema<T>, check: (value: T) => boolean, message: string): Schema<T> {
  return {
    parse(value, path = "$") {
      const parsed = schema.parse(value, path);
      return check(parsed) ? parsed : fail(path, message);
    },
    create: () => schema.create(),
  };
}

export const identifier: Schema<string> = {
  parse: (value, path = "$") => typeof value === "string" && value.trim().length > 0
    ? value : fail(path, "Expected a nonempty identifier"),
  create: () => crypto.randomUUID(),
};

export const timestamp: Schema<string> = {
  parse(value, path = "$") {
    const parsed = text.parse(value, path);
    if (!Number.isFinite(Date.parse(parsed)) || new Date(parsed).toISOString() !== parsed) {
      fail(path, "Expected an ISO UTC timestamp");
    }
    return parsed;
  },
  create: () => new Date().toISOString(),
};

export const date = refined(text, (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value, "Expected a valid calendar date");

export const revision = refined(number, (value) => Number.isSafeInteger(value) && value >= 0,
  "Expected a nonnegative safe-integer revision");
