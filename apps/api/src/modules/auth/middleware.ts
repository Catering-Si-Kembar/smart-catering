import type {
  NextFunction,
  Request as ExpressRequest,
  RequestHandler,
  Response as ExpressResponse,
} from 'express';
import { createForbiddenError, createUnauthorizedError } from '../../lib/errors.js';
import type { AuthService } from './service.js';
import { BEARER_WWW_AUTHENTICATE, extractBearerToken } from './token.js';
import type { AuthContext, UserRole } from './types.js';

const authContextMap = new WeakMap<ExpressRequest, AuthContext>();

export function getAuthContext(req: ExpressRequest): AuthContext | undefined {
  return authContextMap.get(req);
}

export function requireAuthContext(req: ExpressRequest): AuthContext {
  const context = authContextMap.get(req);
  if (!context) {
    throw createUnauthorizedError('Authentication is required to access this resource.', {
      'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
    });
  }
  return context;
}

export function createRequireAuth(authService: AuthService): RequestHandler {
  return async (req: ExpressRequest, _res: ExpressResponse, next: NextFunction): Promise<void> => {
    try {
      const token = extractBearerToken(req.get('authorization'));
      if (!token) {
        throw createUnauthorizedError('Authentication token is required.', {
          'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
        });
      }

      const authContext = await authService.authenticateToken(token);
      authContextMap.set(req, authContext);
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(...allowedRoles: readonly UserRole[]): RequestHandler {
  return (req: ExpressRequest, _res: ExpressResponse, next: NextFunction): void => {
    try {
      const authContext = requireAuthContext(req);
      if (!allowedRoles.includes(authContext.user.role)) {
        throw createForbiddenError('You do not have permission to access this resource.');
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireAdmin(): RequestHandler {
  return requireRole('ADMIN');
}
