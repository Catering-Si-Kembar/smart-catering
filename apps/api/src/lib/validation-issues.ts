import type { ValidationIssue } from '@smart-catering/types';
import type Joi from 'joi';

export function formatValidationPath(pathSegments: readonly PropertyKey[]): string {
  if (pathSegments.length === 0) {
    return '$';
  }
  const normalized = pathSegments.map((segment) => String(segment)).filter(Boolean);
  return normalized.length > 0 ? normalized.join('.') : '$';
}

export function formatJoiIssues(joiError: Joi.ValidationError): readonly ValidationIssue[] {
  if (!joiError.details || joiError.details.length === 0) {
    return Object.freeze([
      Object.freeze({
        path: '$',
        code: 'invalid_value' as const,
        message: 'Invalid value' as const,
      }),
    ]);
  }

  const seenPaths = new Set<string>();
  const issues: ValidationIssue[] = [];
  const pushPath = (segments: readonly PropertyKey[]) => {
    const formattedPath = formatValidationPath(segments);
    if (seenPaths.has(formattedPath)) return;
    seenPaths.add(formattedPath);
    issues.push(
      Object.freeze({
        path: formattedPath,
        code: 'invalid_value' as const,
        message: 'Invalid value' as const,
      }),
    );
  };

  for (const detail of joiError.details) {
    if (detail.type === 'alternatives.match') {
      const matches = detail.context?.details as
        readonly { readonly path?: readonly PropertyKey[] }[] | undefined;
      if (matches && matches.length > 0) {
        for (const match of matches) {
          pushPath(match.path ?? detail.path);
        }
        continue;
      }
    }
    pushPath(detail.path);
  }

  return Object.freeze(issues);
}
