import type Joi from 'joi';
import type {
  NextFunction,
  Request as ExpressRequest,
  RequestHandler,
  Response as ExpressResponse,
} from 'express';
import { createBadRequestError, createValidationError } from './errors.js';
import { formatJoiIssues } from './validation-issues.js';

interface ValidatedRequestStore {
  body?: unknown;
  query?: unknown;
  params?: unknown;
}

const validatedRequestMap = new WeakMap<ExpressRequest, ValidatedRequestStore>();

function getOrCreateValidatedStore(req: ExpressRequest): ValidatedRequestStore {
  let store = validatedRequestMap.get(req);
  if (!store) {
    store = {};
    validatedRequestMap.set(req, store);
  }
  return store;
}

export function validatePayload<T>(schema: Joi.Schema<T>, input: unknown): T {
  const result = schema.validate(input, {
    abortEarly: false,
    convert: false,
    allowUnknown: false,
  });

  if (result.error) {
    throw createValidationError(formatJoiIssues(result.error));
  }

  return result.value as T;
}

function searchParamsToRecord(searchParams: URLSearchParams): Record<string, unknown> {
  const record: Record<string, unknown> = Object.create(null);
  for (const key of new Set(searchParams.keys())) {
    const values = searchParams.getAll(key);
    record[key] = values.length > 1 ? values : values[0];
  }
  return record;
}

export function validateQuery<T>(
  schema: Joi.Schema<T>,
  source: Request | ExpressRequest | URL | URLSearchParams | Record<string, unknown> | string,
): T {
  let rawQuery: Record<string, unknown>;

  if (typeof source === 'string') {
    const parsed = new URL(source, 'http://127.0.0.1');
    rawQuery = searchParamsToRecord(parsed.searchParams);
  } else if (source instanceof Request) {
    const parsed = new URL(source.url, 'http://127.0.0.1');
    rawQuery = searchParamsToRecord(parsed.searchParams);
  } else if (source instanceof URL) {
    rawQuery = searchParamsToRecord(source.searchParams);
  } else if (source instanceof URLSearchParams) {
    rawQuery = searchParamsToRecord(source);
  } else if (typeof source === 'object' && source !== null) {
    const candidate = source as Record<string, unknown>;
    if (typeof candidate['originalUrl'] === 'string' || typeof candidate['url'] === 'string') {
      const urlString = (candidate['originalUrl'] ?? candidate['url']) as string;
      const parsed = new URL(urlString, 'http://127.0.0.1');
      rawQuery = searchParamsToRecord(parsed.searchParams);
    } else {
      rawQuery = source as Record<string, unknown>;
    }
  } else {
    rawQuery = Object.create(null);
  }

  return validatePayload(schema, rawQuery);
}

export async function parseJsonBody(request: Request | ExpressRequest | string): Promise<unknown> {
  if (typeof request === 'string') {
    if (request.trim().length === 0) {
      throw createBadRequestError('The request body contains malformed JSON.');
    }
    try {
      return JSON.parse(request) as unknown;
    } catch {
      throw createBadRequestError('The request body contains malformed JSON.');
    }
  }

  if (typeof (request as Request).text === 'function') {
    let rawText: string;
    try {
      rawText = await (request as Request).text();
    } catch {
      throw createBadRequestError('The request body could not be read.');
    }

    if (rawText.trim().length === 0) {
      throw createBadRequestError('The request body contains malformed JSON.');
    }

    try {
      return JSON.parse(rawText) as unknown;
    } catch {
      throw createBadRequestError('The request body contains malformed JSON.');
    }
  }

  const expressReq = request as ExpressRequest;
  if (expressReq.body !== undefined) {
    if (expressReq.body === null) {
      throw createBadRequestError('The request body contains malformed JSON.');
    }
    if (typeof expressReq.body === 'string' && expressReq.body.trim().length === 0) {
      throw createBadRequestError('The request body contains malformed JSON.');
    }
    return expressReq.body;
  }

  throw createBadRequestError('The request body contains malformed JSON.');
}

export async function parseAndValidateJsonBody<T>(
  request: Request | ExpressRequest | string,
  schema: Joi.Schema<T>,
): Promise<T> {
  const parsedJson = await parseJsonBody(request);
  return validatePayload(schema, parsedJson);
}

export function validateBody<T>(schema: Joi.Schema<T>): RequestHandler {
  return (req: ExpressRequest, _res: ExpressResponse, next: NextFunction): void => {
    try {
      const candidate: unknown = req.body === undefined ? {} : req.body;
      const validated = validatePayload(schema, candidate);
      getOrCreateValidatedStore(req).body = validated;
      req.body = validated;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function validateQueryMiddleware<T>(schema: Joi.Schema<T>): RequestHandler {
  return (req: ExpressRequest, _res: ExpressResponse, next: NextFunction): void => {
    try {
      const validated = validateQuery(schema, req);
      getOrCreateValidatedStore(req).query = validated;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function validateParams<T>(schema: Joi.Schema<T>): RequestHandler {
  return (req: ExpressRequest, _res: ExpressResponse, next: NextFunction): void => {
    try {
      const rawParams: Record<string, unknown> = Object.create(null);
      if (req.params && typeof req.params === 'object') {
        for (const [key, value] of Object.entries(req.params)) {
          rawParams[key] = value;
        }
      }
      const validated = validatePayload(schema, rawParams);
      getOrCreateValidatedStore(req).params = validated;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function getValidatedBody<T>(req: ExpressRequest): T {
  const store = validatedRequestMap.get(req);
  if (!store || !Object.hasOwn(store, 'body')) {
    throw new Error('Validated body is not available on this request.');
  }
  return store.body as T;
}

export function getValidatedQuery<T>(req: ExpressRequest): T {
  const store = validatedRequestMap.get(req);
  if (!store || !Object.hasOwn(store, 'query')) {
    throw new Error('Validated query is not available on this request.');
  }
  return store.query as T;
}

export function getValidatedParams<T>(req: ExpressRequest): T {
  const store = validatedRequestMap.get(req);
  if (!store || !Object.hasOwn(store, 'params')) {
    throw new Error('Validated params are not available on this request.');
  }
  return store.params as T;
}
