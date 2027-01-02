import type { OpenAPIObject } from 'openapi3-ts/oas31';
import { SCALAR_CDN_URL } from './docs-security.js';
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT, MAX_SAFE_PAGINATION_INT } from './pagination.js';
import { CANONICAL_UUID_REGEX } from './request-context.js';

const EXAMPLE_REQUEST_ID = 'b4b3cfc5-5a7e-4d0a-9c6f-740078c5158b';

export function generateOpenApiDocument(): OpenAPIObject {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Smart Catering API',
      version: '0.0.0',
      description:
        'REST API v1 contract for @smart-catering/api. Provides public liveness (/health, /api/v1/health), authentication and RBAC user management (/api/v1/auth/*), orders and production schedule management (/api/v1/orders/*), Joi request validation, X-Internal-Token service protection, reusable RFC 9457 Problem Details error components, pagination metadata schemas, and environment-gated OpenAPI 3.1.0 / Scalar documentation.',
    },
    servers: [
      {
        url: '/',
        description: 'Current API origin',
      },
    ],
    tags: [
      {
        name: 'Health',
        description: 'Public liveness verification without external infrastructure dependencies.',
      },
      {
        name: 'Auth',
        description:
          'Authentication, Bearer token session management, RBAC profile inspection, and internal user administration.',
      },
      {
        name: 'Menus',
        description:
          'Authoritative catering menu catalog, standardized per-portion recipes, and exact ingredient aggregation/unit-conversion calculator (FS-04).',
      },
      {
        name: 'Orders',
        description:
          'Catering order lifecycle management, authoritative DB pricing, automatic invoice issuance, ingredient requirement calculation, and production schedule dashboard (FS-05).',
      },
      {
        name: 'Finance',
        description:
          'ADMIN-only financial management: digital invoices, custom DP amounts, final payments, transactional order confirmation, and server-side PDF invoice generation (FS-06).',
      },
      {
        name: 'Analytics',
        description:
          'ADMIN-only business analytics dashboard (FS-08): KPI overview following the locked DS-02 contract (data/dictionary/kpi_definitions.md), AI Business Insight narrative (AI-06), the PDF analytics report, and .csv/.xlsx order data upload.',
      },
      {
        name: 'Chat',
        description:
          'Authenticated web AI chat proxy to FastAPI Agentic RAG (AI-05) with PostgreSQL ChatSession/ChatLog history and per-user rate limiting.',
      },
      {
        name: 'Reminders',
        description:
          'Automated operational and financial reminders (H-1 orders, unpaid DP/invoices, recipe shopping list, ADMIN-only weekly finance summary) with strict idempotency, multi-channel delivery (In-App, WAHA, optional Email), and retry support.',
      },
      {
        name: 'Internal Agent Tools',
        description:
          'Strictly read-only parameterized internal GET endpoints protected by X-Internal-Token and X-Actor-Role RBAC for FastAPI Agentic RAG tool calling.',
      },
      {
        name: 'Documentation',
        description: 'Environment-gated OpenAPI 3.1.0 specification and Scalar API Reference.',
      },
      {
        name: 'Integrations',
        description:
          'Internal prototype WhatsApp (WAHA) webhook & session status endpoints (AI-07).',
      },
    ],
    paths: {
      '/health': {
        get: {
          operationId: 'getApiHealth',
          summary: 'Get API liveness status',
          description:
            'Public liveness endpoint for @smart-catering/api. Performs no external database, Chroma, WAHA, or AI service connections.',
          tags: ['Health'],
          security: [],
          parameters: [
            {
              name: 'X-Request-Id',
              in: 'header',
              required: false,
              description:
                'Optional UUID v1–v8 with the RFC variant. Valid values are normalized to lowercase; missing, invalid, or oversized values are replaced with a generated UUID v4.',
              schema: {
                type: 'string',
                pattern: CANONICAL_UUID_REGEX.source,
                example: EXAMPLE_REQUEST_ID,
              },
            },
          ],
          responses: {
            '200': {
              description:
                'API service is alive and responding with the standard success envelope.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/HealthResponse',
                  },
                  example: {
                    data: {
                      status: 'ok',
                      service: 'api',
                    },
                    meta: {
                      requestId: EXAMPLE_REQUEST_ID,
                    },
                  },
                },
              },
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/health': {
        get: {
          operationId: 'getApiV1Health',
          summary: 'Get API v1 liveness status',
          description:
            'Public liveness endpoint for @smart-catering/api mounted under /api/v1 router.',
          tags: ['Health'],
          security: [],
          parameters: [
            {
              name: 'X-Request-Id',
              in: 'header',
              required: false,
              description:
                'Optional UUID v1–v8 with the RFC variant. Valid values are normalized to lowercase; missing, invalid, or oversized values are replaced with a generated UUID v4.',
              schema: {
                type: 'string',
                pattern: CANONICAL_UUID_REGEX.source,
                example: EXAMPLE_REQUEST_ID,
              },
            },
          ],
          responses: {
            '200': {
              description:
                'API v1 service is alive and responding with the standard success envelope.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/HealthResponse',
                  },
                },
              },
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/auth/login': {
        post: {
          operationId: 'loginAuthUser',
          summary: 'Authenticate credentials and issue Bearer token',
          description:
            'Authenticates an active internal user (ADMIN or STAFF) using scrypt password verification and returns a signed HS256 Bearer token and user profile.',
          tags: ['Auth'],
          security: [],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/LoginRequest',
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Authenticated session token and user profile.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/LoginResponse',
                  },
                },
              },
            },
            '400': {
              $ref: '#/components/responses/BadRequestProblem',
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '422': {
              $ref: '#/components/responses/UnprocessableContentProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/auth/logout': {
        post: {
          operationId: 'logoutAuthUser',
          summary: 'Invalidate active Bearer session token',
          description:
            'Revokes the caller active Bearer token identifier (jti) so subsequent requests with the same token are rejected with 401 Unauthorized.',
          tags: ['Auth'],
          security: [{ BearerAuth: [] }],
          responses: {
            '200': {
              description: 'Active session token invalidated.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/LogoutResponse',
                  },
                },
              },
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '403': {
              $ref: '#/components/responses/ForbiddenProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/auth/me': {
        get: {
          operationId: 'getCurrentAuthUser',
          summary: 'Get authenticated user profile and role',
          description:
            'Returns the live profile and RBAC role (ADMIN or STAFF) for the currently authenticated internal user.',
          tags: ['Auth'],
          security: [{ BearerAuth: [] }],
          responses: {
            '200': {
              description: 'Authenticated user profile.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/UserResponse',
                  },
                },
              },
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '403': {
              $ref: '#/components/responses/ForbiddenProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/auth/users': {
        post: {
          operationId: 'createInternalUser',
          summary: 'Create a new internal staff or admin user (ADMIN only)',
          description:
            'Creates an internal Smart Catering account with a scrypt-hashed password and optional WhatsApp number. Strictly restricted to ADMIN role.',
          tags: ['Auth'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/CreateUserRequest',
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Internal user created successfully.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
                Location: {
                  description: 'Relative URL of the newly created user resource.',
                  schema: {
                    type: 'string',
                    example: '/api/v1/auth/users/usr_01',
                  },
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/UserResponse',
                  },
                },
              },
            },
            '400': {
              $ref: '#/components/responses/BadRequestProblem',
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '403': {
              $ref: '#/components/responses/ForbiddenProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '409': {
              $ref: '#/components/responses/ConflictProblem',
            },
            '422': {
              $ref: '#/components/responses/UnprocessableContentProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
        get: {
          operationId: 'listInternalUsers',
          summary: 'List internal users with pagination (ADMIN only)',
          description:
            'Returns a paginated list of internal accounts without exposing password hashes. Strictly restricted to ADMIN role.',
          tags: ['Auth'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'page',
              in: 'query',
              required: false,
              description: '1-based page number (default 1).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_SAFE_PAGINATION_INT,
                default: DEFAULT_PAGE,
              },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum items per page (default 20, max 100).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_LIMIT,
                default: DEFAULT_LIMIT,
              },
            },
            {
              name: 'role',
              in: 'query',
              required: false,
              description: 'Optional role filter.',
              schema: {
                $ref: '#/components/schemas/UserRole',
              },
            },
            {
              name: 'isActive',
              in: 'query',
              required: false,
              description: 'Optional active account filter.',
              schema: {
                type: 'string',
                enum: ['true', 'false'],
              },
            },
            {
              name: 'hasWhatsapp',
              in: 'query',
              required: false,
              description:
                'Optional filter for internal WhatsApp allowlist linkage (true = linked, false = unlinked).',
              schema: {
                type: 'string',
                enum: ['true', 'false'],
              },
            },
            {
              name: 'search',
              in: 'query',
              required: false,
              description: 'Optional case-insensitive username/name search query.',
              schema: {
                type: 'string',
                minLength: 1,
                maxLength: 100,
              },
            },
          ],
          responses: {
            '200': {
              description: 'Paginated list of internal users.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/ListUsersResponse',
                  },
                },
              },
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '403': {
              $ref: '#/components/responses/ForbiddenProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '422': {
              $ref: '#/components/responses/UnprocessableContentProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/auth/users/{id}': {
        patch: {
          operationId: 'updateInternalUser',
          summary:
            'Update internal user profile, role, active state, or WhatsApp allowlist number (ADMIN only)',
          description:
            'Partially updates an internal user account. Normalizes WhatsApp numbers to canonical 628... format, enforces cross-variant uniqueness, prevents admin self-lockout/self-demotion, and blocks removing the last active ADMIN.',
          tags: ['Auth'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              description: 'Unique identifier of the target internal user.',
              schema: {
                type: 'string',
                minLength: 1,
                maxLength: 120,
                example: 'usr_staff_01',
              },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/UpdateUserRequest',
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Internal user updated successfully.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/UserResponse',
                  },
                },
              },
            },
            '400': {
              $ref: '#/components/responses/BadRequestProblem',
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '403': {
              $ref: '#/components/responses/ForbiddenProblem',
            },
            '404': {
              $ref: '#/components/responses/NotFoundProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '409': {
              $ref: '#/components/responses/ConflictProblem',
            },
            '422': {
              $ref: '#/components/responses/UnprocessableContentProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/menus': {
        get: {
          operationId: 'listMenus',
          summary: 'List catering menus with recipe details, filters, and pagination',
          description:
            'Returns paginated catering menu catalog entries with optional search, category, isActive, and hasRecipe filters. Accessible to ADMIN and STAFF.',
          tags: ['Menus'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_SAFE_PAGINATION_INT,
                default: DEFAULT_PAGE,
              },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_LIMIT,
                default: DEFAULT_LIMIT,
              },
            },
            {
              name: 'search',
              in: 'query',
              required: false,
              description:
                'Case-insensitive keyword search across menu name, category, and description.',
              schema: { type: 'string', minLength: 1, maxLength: 120 },
            },
            {
              name: 'category',
              in: 'query',
              required: false,
              schema: { type: 'string', minLength: 1, maxLength: 64 },
            },
            {
              name: 'isActive',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['true', 'false'] },
            },
            {
              name: 'hasRecipe',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['true', 'false'] },
            },
          ],
          responses: {
            '200': {
              description: 'Paginated menu catalog response.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { type: 'array', items: { $ref: '#/components/schemas/MenuDto' } },
                      meta: { $ref: '#/components/schemas/PaginatedMeta' },
                    },
                    required: ['data', 'meta'],
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
        post: {
          operationId: 'createMenu',
          summary: 'Create a new catering menu item',
          description:
            'Creates a new official menu item and price in the catalog. Restricted to ADMIN.',
          tags: ['Menus'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateMenuRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Menu created successfully.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { $ref: '#/components/schemas/MenuDto' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                    required: ['data', 'meta'],
                  },
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequestProblem' },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/menus/calculate-ingredients': {
        post: {
          operationId: 'calculateMenuIngredients',
          summary: 'Calculate aggregated ingredient requirements across 1..N menus',
          description:
            'Aggregates exact ingredient requirements across one or more menus and portion counts, applies unit conversions (e.g. gram -> kg, ml -> liter), and emits explicit warnings for menus without recipes. Accessible to ADMIN and STAFF.',
          tags: ['Menus'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CalculateIngredientsRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Aggregated ingredient requirements and recipe warnings.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { $ref: '#/components/schemas/CalculateIngredientsResultDto' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                    required: ['data', 'meta'],
                  },
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequestProblem' },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/menus/{id}': {
        get: {
          operationId: 'getMenuById',
          summary: 'Get a single catering menu with its standard recipe',
          tags: ['Menus'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { type: 'string', minLength: 1, maxLength: 64 },
            },
          ],
          responses: {
            '200': {
              description: 'Menu detail response.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { $ref: '#/components/schemas/MenuDto' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                    required: ['data', 'meta'],
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
        patch: {
          operationId: 'updateMenu',
          summary: 'Update menu metadata, official price, or active status',
          description: 'Restricted to ADMIN.',
          tags: ['Menus'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { type: 'string', minLength: 1, maxLength: 64 },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UpdateMenuRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Updated menu detail.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { $ref: '#/components/schemas/MenuDto' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                    required: ['data', 'meta'],
                  },
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequestProblem' },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/menus/{id}/recipe': {
        put: {
          operationId: 'replaceMenuRecipe',
          summary: 'Set or replace standard per-portion recipe for a menu',
          description:
            'Atomically replaces recipe items for the specified menu. Existing ingredients (matched by ingredientId or case-insensitive name) are reused without changing their shared master data; a baseUnit that differs from the master record, an unknown ingredientId, or two items resolving to the same ingredient returns 422. Unknown names create a new ingredient. Replacing the recipe resets isConfirmedByPic to false. Restricted to ADMIN.',
          tags: ['Menus'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { type: 'string', minLength: 1, maxLength: 64 },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UpsertMenuRecipeRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Updated menu with replaced recipe items.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { $ref: '#/components/schemas/MenuDto' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                    required: ['data', 'meta'],
                  },
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequestProblem' },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/orders': {
        get: {
          operationId: 'listOrders',
          summary: 'List catering orders with filters, sorting, and pagination',
          description:
            'Returns a paginated list of catering orders filtered by status, event date range, or search keyword. ADMIN receives full monetary totals and invoice financials; STAFF receives operational fields and invoice payment status label without monetary figures.',
          tags: ['Orders'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'page',
              in: 'query',
              required: false,
              description: '1-based page number (default 1).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_SAFE_PAGINATION_INT,
                default: DEFAULT_PAGE,
              },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum items per page (default 20, max 100).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_LIMIT,
                default: DEFAULT_LIMIT,
              },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              description: 'Optional order status filter.',
              schema: {
                $ref: '#/components/schemas/OrderStatus',
              },
            },
            {
              name: 'dateFrom',
              in: 'query',
              required: false,
              description:
                'Inclusive start of eventDate range (YYYY-MM-DD or ISO-8601 date-time with timezone). Must not be after dateTo.',
              schema: {
                type: 'string',
                example: '2026-12-01',
              },
            },
            {
              name: 'dateTo',
              in: 'query',
              required: false,
              description:
                'Inclusive end of eventDate range (YYYY-MM-DD or ISO-8601 date-time with timezone).',
              schema: {
                type: 'string',
                example: '2026-12-31',
              },
            },
            {
              name: 'search',
              in: 'query',
              required: false,
              description:
                'Optional case-insensitive search against orderNumber, customerName, customerPhone, and deliveryAddress.',
              schema: {
                type: 'string',
                minLength: 1,
                maxLength: 100,
              },
            },
            {
              name: 'sortBy',
              in: 'query',
              required: false,
              description: 'Field used to sort orders (default createdAt).',
              schema: {
                type: 'string',
                enum: ['eventDate', 'createdAt', 'updatedAt', 'orderNumber'],
                default: 'createdAt',
              },
            },
            {
              name: 'sortOrder',
              in: 'query',
              required: false,
              description: 'Sort direction (default desc).',
              schema: {
                type: 'string',
                enum: ['asc', 'desc'],
                default: 'desc',
              },
            },
          ],
          responses: {
            '200': {
              description: 'Paginated list of orders projected according to caller RBAC role.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/ListOrdersResponse',
                  },
                },
              },
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '403': {
              $ref: '#/components/responses/ForbiddenProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '422': {
              $ref: '#/components/responses/UnprocessableContentProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
        post: {
          operationId: 'createOrder',
          summary: 'Create a catering order and automatically issue an UNPAID invoice',
          description:
            'Creates a DRAFT order atomically with OrderItems and a 1:1 UNPAID Invoice inside a database transaction. Catalog menu prices are fetched authoritatively from PostgreSQL (client-supplied catalog prices are rejected with 422); ADMIN may instead add manual items with menuName and unitPrice. Ingredient requirements are calculated from standard recipes (manual items emit warnings instead), and missing recipes emit recipeWarnings.',
          tags: ['Orders'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/CreateOrderRequest',
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Order created in DRAFT status with an associated UNPAID invoice.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
                Location: {
                  description: 'Relative URL of the newly created order resource.',
                  schema: {
                    type: 'string',
                    example: '/api/v1/orders/ord_01',
                  },
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/OrderDetailResponse',
                  },
                },
              },
            },
            '400': {
              $ref: '#/components/responses/BadRequestProblem',
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '403': {
              $ref: '#/components/responses/ForbiddenProblem',
            },
            '404': {
              $ref: '#/components/responses/NotFoundProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '409': {
              $ref: '#/components/responses/ConflictProblem',
            },
            '422': {
              $ref: '#/components/responses/UnprocessableContentProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/orders/schedule': {
        get: {
          operationId: 'getOrderSchedule',
          summary: 'Get kitchen production schedule sorted by nearest event date',
          description:
            'Returns active production orders sorted chronologically by eventDate asc and eventTime asc, including menu items, aggregated ingredient requirements, recipe warnings, and RBAC-projected invoice status. Final statuses (CANCELLED and DELIVERED) are excluded by default unless includeCancelled=true or status is explicitly specified.',
          tags: ['Orders'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'page',
              in: 'query',
              required: false,
              description: '1-based page number (default 1).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_SAFE_PAGINATION_INT,
                default: DEFAULT_PAGE,
              },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum items per page (default 20, max 100).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_LIMIT,
                default: DEFAULT_LIMIT,
              },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              description: 'Optional order status filter.',
              schema: {
                $ref: '#/components/schemas/OrderStatus',
              },
            },
            {
              name: 'includeCancelled',
              in: 'query',
              required: false,
              description: 'Set to "true" to include CANCELLED orders when status is not set.',
              schema: {
                type: 'string',
                enum: ['true', 'false'],
                default: 'false',
              },
            },
            {
              name: 'dateFrom',
              in: 'query',
              required: false,
              description:
                'Inclusive start of eventDate range (YYYY-MM-DD or ISO-8601 date-time with timezone). Must not be after dateTo.',
              schema: {
                type: 'string',
                example: '2026-12-01',
              },
            },
            {
              name: 'dateTo',
              in: 'query',
              required: false,
              description:
                'Inclusive end of eventDate range (YYYY-MM-DD or ISO-8601 date-time with timezone).',
              schema: {
                type: 'string',
                example: '2026-12-31',
              },
            },
            {
              name: 'search',
              in: 'query',
              required: false,
              description:
                'Optional case-insensitive search against orderNumber, customerName, customerPhone, and deliveryAddress.',
              schema: {
                type: 'string',
                minLength: 1,
                maxLength: 100,
              },
            },
          ],
          responses: {
            '200': {
              description: 'Paginated production schedule sorted by nearest event date.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/OrderScheduleResponse',
                  },
                },
              },
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '403': {
              $ref: '#/components/responses/ForbiddenProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '422': {
              $ref: '#/components/responses/UnprocessableContentProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/orders/{id}': {
        get: {
          operationId: 'getOrderById',
          summary: 'Get catering order detail with ingredient requirements and invoice reference',
          description:
            'Returns detailed order information, line items, aggregated ingredient requirements with unit conversion, missing recipe warnings, and RBAC-projected invoice details.',
          tags: ['Orders'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              description: 'Order identifier.',
              schema: {
                type: 'string',
                minLength: 1,
                maxLength: 64,
                pattern: '^[a-zA-Z0-9_-]+$',
                example: 'ord_01',
              },
            },
          ],
          responses: {
            '200': {
              description: 'Order detail projected according to caller RBAC role.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/OrderDetailResponse',
                  },
                },
              },
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '403': {
              $ref: '#/components/responses/ForbiddenProblem',
            },
            '404': {
              $ref: '#/components/responses/NotFoundProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '422': {
              $ref: '#/components/responses/UnprocessableContentProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
        patch: {
          operationId: 'updateOrder',
          summary: 'Edit a DRAFT order and synchronize its UNPAID invoice',
          description:
            'Updates customer details, event schedule, notes, or menu items on a DRAFT order that has no recorded payments (paidAmount === 0). When items change, menu prices are re-derived from PostgreSQL and Invoice.totalAmount / Invoice.minDpAmount are synchronized atomically.',
          tags: ['Orders'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              description: 'Order identifier.',
              schema: {
                type: 'string',
                minLength: 1,
                maxLength: 64,
                pattern: '^[a-zA-Z0-9_-]+$',
                example: 'ord_01',
              },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/UpdateOrderRequest',
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'DRAFT order updated and invoice synchronized.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/OrderDetailResponse',
                  },
                },
              },
            },
            '400': {
              $ref: '#/components/responses/BadRequestProblem',
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '403': {
              $ref: '#/components/responses/ForbiddenProblem',
            },
            '404': {
              $ref: '#/components/responses/NotFoundProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '409': {
              $ref: '#/components/responses/ConflictProblem',
            },
            '422': {
              $ref: '#/components/responses/UnprocessableContentProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/orders/{id}/status': {
        patch: {
          operationId: 'updateOrderStatus',
          summary: 'Transition order status along the operational state machine',
          description:
            'Transitions an order through DRAFT -> CONFIRMED -> IN_PREPARATION -> READY -> DELIVERED, or to CANCELLED from any non-final state. Final states (DELIVERED, CANCELLED) are locked (409). DRAFT -> CONFIRMED requires a recorded payment of any amount unless ADMIN overrides with ORDERS_ALLOW_ADMIN_CONFIRM_WITHOUT_DP=true, allowWithoutDp=true, and a reason. Cancelling an order with paidAmount > 0 is restricted to ADMIN (403 for STAFF).',
          tags: ['Orders'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              description: 'Order identifier.',
              schema: {
                type: 'string',
                minLength: 1,
                maxLength: 64,
                pattern: '^[a-zA-Z0-9_-]+$',
                example: 'ord_01',
              },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/UpdateOrderStatusRequest',
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Order status transitioned successfully.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/OrderDetailResponse',
                  },
                },
              },
            },
            '400': {
              $ref: '#/components/responses/BadRequestProblem',
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '403': {
              $ref: '#/components/responses/ForbiddenProblem',
            },
            '404': {
              $ref: '#/components/responses/NotFoundProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '409': {
              $ref: '#/components/responses/ConflictProblem',
            },
            '422': {
              $ref: '#/components/responses/UnprocessableContentProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/chat/messages': {
        post: {
          operationId: 'sendChatMessage',
          summary: 'Send a chat question via Express proxy to FastAPI Agentic RAG',
          description:
            'Authenticates the caller (ADMIN or STAFF), enforces per-user rate limiting, forwards the message plus bounded recent session history and JWT-verified role to FastAPI /api/v1/rag/chat, persists the interaction to ChatSession/ChatLog, and returns the reply with validated source metadata.',
          tags: ['Chat'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/SendChatMessageRequest',
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'AI assistant reply and validated source citations.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/SendChatMessageResponse',
                  },
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequestProblem' },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '429': { $ref: '#/components/responses/TooManyRequestsProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
            '502': { $ref: '#/components/responses/BadGatewayProblem' },
            '503': { $ref: '#/components/responses/ServiceUnavailableProblem' },
            '504': { $ref: '#/components/responses/GatewayTimeoutProblem' },
          },
        },
      },
      '/api/v1/chat/internal/messages': {
        post: {
          operationId: 'sendInternalChatMessage',
          summary: 'Send an internal staff/admin chat message (AI V2 / V1 fallback)',
          description:
            'Authenticates the caller (ADMIN or STAFF), enforces per-user rate limiting, forwards the message with bounded session history and active workflow state to FastAPI /api/v1/agents/chat when AI_V2_ENABLED=true (or /api/v1/rag/chat when false), persists the turn to an INTERNAL ChatSession/ChatLog, and returns the reply with metadata.',
          tags: ['Chat'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/SendChatMessageRequest',
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'AI assistant reply and validated metadata.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/SendChatMessageResponse',
                  },
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequestProblem' },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '429': { $ref: '#/components/responses/TooManyRequestsProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
            '502': { $ref: '#/components/responses/BadGatewayProblem' },
            '503': { $ref: '#/components/responses/ServiceUnavailableProblem' },
            '504': { $ref: '#/components/responses/GatewayTimeoutProblem' },
          },
        },
      },
      '/api/v1/chat/external/messages': {
        post: {
          operationId: 'sendExternalChatMessage',
          summary: 'Send an external customer/guest chat message (public via BFF)',
          description:
            'Accepts customer/guest messages without staff JWT (protected by server-to-server X-API-Key and strict rate limiting). Optionally verifies orderNumber + phone against PostgreSQL to establish a server-trusted CUSTOMER principal; never accepts role/audience claims from the request body and strips all internal debug fields from the response.',
          tags: ['Chat'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/SendExternalChatMessageRequest',
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Customer-safe AI assistant reply.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/SendExternalChatMessageResponse',
                  },
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequestProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '429': { $ref: '#/components/responses/TooManyRequestsProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
            '502': { $ref: '#/components/responses/BadGatewayProblem' },
            '503': { $ref: '#/components/responses/ServiceUnavailableProblem' },
            '504': { $ref: '#/components/responses/GatewayTimeoutProblem' },
          },
        },
      },
      '/api/v1/chat/sessions': {
        get: {
          operationId: 'listChatSessions',
          summary: 'List web chat sessions owned by the authenticated user',
          description:
            'Returns paginated web chat sessions belonging exclusively to the authenticated caller ordered by most recently updated.',
          tags: ['Chat'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'page',
              in: 'query',
              required: false,
              description: '1-based page number (default 1).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_SAFE_PAGINATION_INT,
                default: DEFAULT_PAGE,
              },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum items per page (default 20, max 100).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_LIMIT,
                default: DEFAULT_LIMIT,
              },
            },
          ],
          responses: {
            '200': {
              description: 'Paginated list of user chat sessions.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/ListChatSessionsResponse',
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
        delete: {
          operationId: 'clearChatSessions',
          summary: 'Clear all chat sessions for the authenticated user',
          description:
            'Permanently deletes all web chat sessions and their message logs owned by the authenticated user.',
          tags: ['Chat'],
          security: [{ BearerAuth: [] }],
          responses: {
            '200': {
              description: 'All user chat sessions deleted.',
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/chat/sessions/{sessionId}': {
        delete: {
          operationId: 'deleteChatSession',
          summary: 'Delete a specific owned chat session',
          description:
            'Permanently deletes a single web chat session and its message logs if owned by the authenticated user.',
          tags: ['Chat'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'sessionId',
              in: 'path',
              required: true,
              description: 'Chat session identifier.',
              schema: {
                type: 'string',
                minLength: 1,
              },
            },
          ],
          responses: {
            '200': {
              description: 'Chat session deleted.',
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/chat/sessions/{sessionId}/messages': {
        get: {
          operationId: 'listChatSessionMessages',
          summary: 'List chat message history for a specific owned session',
          description:
            'Returns paginated chat logs (questions, replies, tools called, source citations, latency, and fallback flag) in chronological order for a session owned by the authenticated caller.',
          tags: ['Chat'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'sessionId',
              in: 'path',
              required: true,
              description: 'Chat session identifier.',
              schema: {
                type: 'string',
                minLength: 1,
                maxLength: 64,
                pattern: '^[A-Za-z0-9_-]+$',
              },
            },
            {
              name: 'page',
              in: 'query',
              required: false,
              description: '1-based page number (default 1).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_SAFE_PAGINATION_INT,
                default: DEFAULT_PAGE,
              },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum items per page (default 20, max 100).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_LIMIT,
                default: DEFAULT_LIMIT,
              },
            },
          ],
          responses: {
            '200': {
              description: 'Paginated chronological chat history entries for the session.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/ListChatMessagesResponse',
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/reminders': {
        get: {
          operationId: 'listReminders',
          summary: 'List reminder notifications with RBAC filtering and pagination',
          description:
            'Returns paginated reminder notifications. STAFF users strictly receive only their own non-financial IN_APP notifications (H_MINUS_1, SHOPPING_LIST, GENERAL) and receive 403 Forbidden if requesting financial types or external channel logs. ADMIN users can inspect all reminder types and channels.',
          tags: ['Reminders'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'page',
              in: 'query',
              required: false,
              description: '1-based page number (default 1).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_SAFE_PAGINATION_INT,
                default: DEFAULT_PAGE,
              },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum items per page (default 20, max 100).',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_LIMIT,
                default: DEFAULT_LIMIT,
              },
            },
            {
              name: 'type',
              in: 'query',
              required: false,
              description: 'Optional reminder type filter (financial types require ADMIN role).',
              schema: { $ref: '#/components/schemas/NotificationType' },
            },
            {
              name: 'channel',
              in: 'query',
              required: false,
              description:
                'Optional delivery channel filter (WHATSAPP and EMAIL require ADMIN role).',
              schema: { $ref: '#/components/schemas/NotificationChannel' },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              description: 'Optional delivery status filter.',
              schema: { $ref: '#/components/schemas/NotificationStatus' },
            },
            {
              name: 'unreadOnly',
              in: 'query',
              required: false,
              description:
                'When set to "true", returns only unread notifications (readAt is null).',
              schema: { type: 'string', enum: ['true', 'false'] },
            },
          ],
          responses: {
            '200': {
              description: 'Paginated list of reminder notifications.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ListRemindersResponse' },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/reminders/{id}/read': {
        patch: {
          operationId: 'markReminderAsRead',
          summary: 'Mark an in-app reminder notification as read',
          description:
            'Sets readAt on the target NotificationLog entry (idempotent if already read). STAFF users may only mark their own non-financial IN_APP reminders.',
          tags: ['Reminders'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              description: 'NotificationLog identifier.',
              schema: {
                type: 'string',
                minLength: 1,
                maxLength: 64,
                pattern: '^[A-Za-z0-9_-]+$',
              },
            },
          ],
          responses: {
            '200': {
              description: 'Updated reminder notification with readAt timestamp.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ReminderItemResponse' },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/reminders/process-due': {
        post: {
          operationId: 'processDueReminders',
          summary:
            'Scan due reminders, deliver across channels with strict idempotency, and retry failed logs',
          description:
            'Triggered by apps/worker cron via X-Internal-Token or manually by ADMIN via Bearer token. Scans due H-1 orders, unpaid DP/invoices (ADMIN only), recipe shopping list (Order + Menu + RecipeItem), and weekly finance summary (ADMIN only). Guarantees zero duplicates using NotificationLog.idempotencyKey and retries only FAILED entries without duplicating SENT deliveries. Gracefully skips EMAIL channel when SMTP/SendGrid credentials are not configured.',
          tags: ['Reminders'],
          security: [{ InternalTokenAuth: [] }, { BearerAuth: [] }],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ProcessDueRemindersRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Summary of scanned, delivered, retried, failed, and skipped reminders.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ProcessDueRemindersResponse' },
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequestProblem' },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/internal/agent-tools/orders': {
        get: {
          operationId: 'agentToolGetOrders',
          summary: 'Internal read-only lookup for actual catering orders',
          description:
            'Parameterized read-only Prisma lookup for FastAPI Agentic RAG. Requires X-Internal-Token and X-Actor-Role (ADMIN or STAFF). Omits monetary fields for STAFF callers.',
          tags: ['Internal Agent Tools'],
          security: [{ InternalTokenAuth: [] }],
          parameters: [
            {
              name: 'X-Actor-Role',
              in: 'header',
              required: true,
              description: 'Verified caller role propagated by Express/AI service.',
              schema: { $ref: '#/components/schemas/UserRole' },
            },
            {
              name: 'X-Actor-Id',
              in: 'header',
              required: false,
              description: 'Optional caller user identifier for security audit logging.',
              schema: { type: 'string', maxLength: 64 },
            },
            {
              name: 'X-Actor-Audience',
              in: 'header',
              required: false,
              description:
                'Caller audience scope (INTERNAL or EXTERNAL). Defaults to INTERNAL for ADMIN/STAFF.',
              schema: { type: 'string', enum: ['INTERNAL', 'EXTERNAL'] },
            },
            {
              name: 'X-Customer-Id',
              in: 'header',
              required: false,
              description:
                'Server-verified customer ID required for EXTERNAL CUSTOMER order ownership scoping.',
              schema: { type: 'string', maxLength: 64 },
            },
            {
              name: 'X-Verified-Phone',
              in: 'header',
              required: false,
              description:
                'Server-verified customer phone number for EXTERNAL CUSTOMER order ownership scoping.',
              schema: { type: 'string', maxLength: 32 },
            },
            {
              name: 'q',
              in: 'query',
              required: false,
              description: 'Case-insensitive order number or customer name query.',
              schema: { type: 'string', minLength: 1, maxLength: 120 },
            },
            {
              name: 'startDate',
              in: 'query',
              required: false,
              description: 'Inclusive event start date (YYYY-MM-DD).',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'endDate',
              in: 'query',
              required: false,
              description: 'Inclusive event end date (YYYY-MM-DD).',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              description: 'Optional order status filter.',
              schema: { $ref: '#/components/schemas/OrderStatus' },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum rows returned (default 10, max 20).',
              schema: { type: 'integer', minimum: 1, maximum: 20, default: 10 },
            },
          ],
          responses: {
            '200': {
              description: 'Matching operational orders.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/AgentOrdersResponse' },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/internal/agent-tools/schedule': {
        get: {
          operationId: 'agentToolGetProductionSchedule',
          summary: 'Internal read-only lookup for catering production schedule',
          description:
            'Parameterized read-only Prisma lookup for production schedules ordered by event date and time. Requires X-Internal-Token and X-Actor-Role (ADMIN or STAFF). When both startDate and endDate are omitted, defaults to an active 7-day rolling window starting from today in WIB (Asia/Jakarta).',
          tags: ['Internal Agent Tools'],
          security: [{ InternalTokenAuth: [] }],
          parameters: [
            {
              name: 'X-Actor-Role',
              in: 'header',
              required: true,
              description: 'Verified caller role propagated by Express/AI service.',
              schema: { $ref: '#/components/schemas/UserRole' },
            },
            {
              name: 'X-Actor-Id',
              in: 'header',
              required: false,
              description: 'Optional caller user identifier for security audit logging.',
              schema: { type: 'string', maxLength: 64 },
            },
            {
              name: 'startDate',
              in: 'query',
              required: false,
              description:
                'Inclusive event start date (YYYY-MM-DD). Defaults to today (WIB) when both startDate and endDate are omitted.',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'endDate',
              in: 'query',
              required: false,
              description:
                'Inclusive event end date (YYYY-MM-DD). Defaults to today + 7 days (WIB) when both startDate and endDate are omitted.',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              description: 'Optional order status filter (defaults to excluding CANCELLED).',
              schema: { $ref: '#/components/schemas/OrderStatus' },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum rows returned (default 20, max 50).',
              schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
            },
          ],
          responses: {
            '200': {
              description: 'Matching production schedule entries.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/AgentScheduleResponse' },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/internal/agent-tools/invoices': {
        get: {
          operationId: 'agentToolGetInvoices',
          summary: 'Internal read-only lookup for invoice, DP, and payment status (ADMIN only)',
          description:
            'Parameterized read-only Prisma lookup for financial invoice, down-payment, paid amount, remaining balance, and settlement status. Strictly restricted to X-Actor-Role: ADMIN; STAFF requests are rejected with 403 Forbidden and recorded in the security audit log.',
          tags: ['Internal Agent Tools'],
          security: [{ InternalTokenAuth: [] }],
          parameters: [
            {
              name: 'X-Actor-Role',
              in: 'header',
              required: true,
              description: 'Verified caller role. Must be ADMIN; STAFF receives 403 Forbidden.',
              schema: { $ref: '#/components/schemas/UserRole' },
            },
            {
              name: 'X-Actor-Id',
              in: 'header',
              required: false,
              description: 'Optional caller user identifier for security audit logging.',
              schema: { type: 'string', maxLength: 64 },
            },
            {
              name: 'q',
              in: 'query',
              required: false,
              description:
                'Case-insensitive invoice number, order number, or customer name search query.',
              schema: { type: 'string', minLength: 1, maxLength: 120 },
            },
            {
              name: 'paymentStatus',
              in: 'query',
              required: false,
              description: 'Optional invoice payment status filter.',
              schema: { $ref: '#/components/schemas/PaymentStatus' },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum rows returned (default 10, max 20).',
              schema: { type: 'integer', minimum: 1, maximum: 20, default: 10 },
            },
          ],
          responses: {
            '200': {
              description: 'Matching invoice and payment status records.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/AgentInvoicesResponse' },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/internal/agent-tools/ingredients': {
        get: {
          operationId: 'agentToolCalculateIngredients',
          summary: 'Internal read-only ingredient calculator by menu name and portions',
          description:
            'Parameterized read-only lookup of active menus and recipe items, calculating aggregated base and shopping units for the requested number of portions. Accessible to both ADMIN and STAFF via X-Internal-Token and X-Actor-Role.',
          tags: ['Internal Agent Tools'],
          security: [{ InternalTokenAuth: [] }],
          parameters: [
            {
              name: 'X-Actor-Role',
              in: 'header',
              required: true,
              description: 'Verified caller role (ADMIN or STAFF).',
              schema: { $ref: '#/components/schemas/UserRole' },
            },
            {
              name: 'X-Actor-Id',
              in: 'header',
              required: false,
              description: 'Optional caller user identifier for security audit logging.',
              schema: { type: 'string', maxLength: 64 },
            },
            {
              name: 'menuQuery',
              in: 'query',
              required: true,
              description: 'Case-insensitive menu name search query (e.g. Ayam Goreng Lengkuas).',
              schema: { type: 'string', minLength: 1, maxLength: 120 },
            },
            {
              name: 'portions',
              in: 'query',
              required: true,
              description: 'Number of portions to calculate (1 to 100000).',
              schema: { type: 'integer', minimum: 1, maximum: 100000 },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum matching menus returned (default 3, max 5).',
              schema: { type: 'integer', minimum: 1, maximum: 5, default: 3 },
            },
          ],
          responses: {
            '200': {
              description: 'Ingredient requirement calculations for matching active menus.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/AgentIngredientsResponse' },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/internal/agent-tools/menus': {
        get: {
          operationId: 'agentToolGetMenuCatalog',
          summary: 'Internal read-only menu catalog lookup for AI V2 Knowledge/Transaction agents',
          description:
            'Parameterized read-only lookup of Catering Si Kembar menu catalog with authoritative server prices. Accessible to INTERNAL (ADMIN/STAFF) and EXTERNAL (CUSTOMER/GUEST; forced isActive=true).',
          tags: ['Internal Agent Tools'],
          security: [{ InternalTokenAuth: [] }],
          parameters: [
            {
              name: 'X-Actor-Role',
              in: 'header',
              required: true,
              description: 'Verified caller role (ADMIN, STAFF, CUSTOMER, or GUEST).',
              schema: { type: 'string', enum: ['ADMIN', 'STAFF', 'CUSTOMER', 'GUEST'] },
            },
            {
              name: 'X-Actor-Audience',
              in: 'header',
              required: false,
              description: 'Caller audience scope (INTERNAL or EXTERNAL).',
              schema: { type: 'string', enum: ['INTERNAL', 'EXTERNAL'] },
            },
            {
              name: 'q',
              in: 'query',
              required: false,
              description: 'Optional case-insensitive menu name, description, or category search.',
              schema: { type: 'string', minLength: 1, maxLength: 120 },
            },
            {
              name: 'category',
              in: 'query',
              required: false,
              description: 'Optional category filter (e.g. Nasi Box, Prasmanan, Snack Box).',
              schema: { type: 'string', minLength: 1, maxLength: 60 },
            },
            {
              name: 'isActive',
              in: 'query',
              required: false,
              description: 'Filter active menus (forced true for EXTERNAL callers).',
              schema: { type: 'string', enum: ['true', 'false'] },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum rows returned (default 10, max 30).',
              schema: { type: 'integer', minimum: 1, maximum: 30, default: 10 },
            },
          ],
          responses: {
            '200': {
              description: 'Matching menu catalog entries.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data', 'meta'],
                    properties: {
                      data: { type: 'array', items: { type: 'object' } },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/internal/agent-tools/order-estimate': {
        post: {
          operationId: 'agentToolCalculateOrderEstimate',
          summary: 'Deterministic read-only order total and 60% DP price estimator',
          description:
            'Computes authoritative server-side subtotals, totalAmount, and minDpAmount (default 60%) for requested menu items and portions without persisting or committing any order.',
          tags: ['Internal Agent Tools'],
          security: [{ InternalTokenAuth: [] }],
          parameters: [
            {
              name: 'X-Actor-Role',
              in: 'header',
              required: true,
              description: 'Verified caller role (ADMIN, STAFF, CUSTOMER, or GUEST).',
              schema: { type: 'string', enum: ['ADMIN', 'STAFF', 'CUSTOMER', 'GUEST'] },
            },
            {
              name: 'X-Actor-Audience',
              in: 'header',
              required: false,
              description: 'Caller audience scope (INTERNAL or EXTERNAL).',
              schema: { type: 'string', enum: ['INTERNAL', 'EXTERNAL'] },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['items'],
                  properties: {
                    items: {
                      type: 'array',
                      minItems: 1,
                      maxItems: 20,
                      items: {
                        type: 'object',
                        required: ['portions'],
                        properties: {
                          menuId: { type: 'string', maxLength: 64 },
                          menuQuery: { type: 'string', maxLength: 120 },
                          portions: { type: 'integer', minimum: 1, maximum: 100000 },
                        },
                      },
                    },
                    minDpPercentage: { type: 'integer', minimum: 1, maximum: 100, default: 60 },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Read-only deterministic order estimate.',
              headers: {
                'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
              },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data', 'meta'],
                    properties: {
                      data: { type: 'object' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/internal/agent-tools/complaints': {
        get: {
          operationId: 'agentToolListComplaints',
          summary: 'List complaint tickets scoped by caller role and ownership',
          description:
            'Returns complaint tickets for INTERNAL ADMIN/STAFF or ownership-verified EXTERNAL CUSTOMER callers.',
          tags: ['Internal Agent Tools'],
          security: [{ InternalTokenAuth: [] }],
          parameters: [
            {
              name: 'X-Actor-Role',
              in: 'header',
              required: true,
              schema: { type: 'string', enum: ['ADMIN', 'STAFF', 'CUSTOMER'] },
            },
            {
              name: 'X-Actor-Audience',
              in: 'header',
              required: false,
              schema: { type: 'string', enum: ['INTERNAL', 'EXTERNAL'] },
            },
            {
              name: 'ticketNumber',
              in: 'query',
              required: false,
              schema: { type: 'string', maxLength: 40 },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED'] },
            },
            {
              name: 'category',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['DELIVERY', 'FOOD_QUALITY', 'PAYMENT', 'GENERAL'] },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, maximum: 20, default: 10 },
            },
          ],
          responses: {
            '200': {
              description: 'Scoped complaint ticket list.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data', 'meta'],
                    properties: {
                      data: { type: 'array', items: { type: 'object' } },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
        post: {
          operationId: 'agentToolCreateComplaint',
          summary:
            'Idempotently create a ComplaintTicket and enqueue ADMIN escalation outbox notification',
          description:
            'Persists a complaint ticket after user confirmation using idempotencyKey deduplication, enqueues COMPLAINT_ESCALATION NotificationLog outbox entries for active ADMIN recipients (IN_APP and WHATSAPP when configured), and returns honest partial-success status if notification enqueue fails. Gated by AI_V2_COMPLAINT_WRITES_ENABLED.',
          tags: ['Internal Agent Tools'],
          security: [{ InternalTokenAuth: [] }],
          parameters: [
            {
              name: 'X-Actor-Role',
              in: 'header',
              required: true,
              schema: { type: 'string', enum: ['ADMIN', 'STAFF', 'CUSTOMER', 'GUEST'] },
            },
            {
              name: 'X-Actor-Audience',
              in: 'header',
              required: false,
              schema: { type: 'string', enum: ['INTERNAL', 'EXTERNAL'] },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['idempotencyKey', 'customerName', 'summary'],
                  properties: {
                    idempotencyKey: { type: 'string', minLength: 8, maxLength: 120 },
                    orderId: { type: 'string', maxLength: 64 },
                    orderNumber: { type: 'string', maxLength: 40 },
                    customerName: { type: 'string', maxLength: 120 },
                    customerPhone: { type: 'string', maxLength: 32 },
                    channel: {
                      type: 'string',
                      enum: ['WEB', 'WHATSAPP'],
                      default: 'WEB',
                    },
                    category: {
                      type: 'string',
                      enum: ['DELIVERY', 'FOOD_QUALITY', 'PAYMENT', 'GENERAL'],
                      default: 'GENERAL',
                    },
                    summary: { type: 'string', minLength: 5, maxLength: 1000 },
                    sentiment: { type: 'string', enum: ['POSITIVE', 'NEGATIVE'] },
                    needsAttention: { type: 'boolean', default: false },
                    isSynthetic: { type: 'boolean', default: false },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description:
                'Idempotent replay returned existing ComplaintTicket without duplicate creation.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data', 'meta'],
                    properties: {
                      data: { type: 'object' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                  },
                },
              },
            },
            '201': {
              description: 'New ComplaintTicket created and escalation outbox processed.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data', 'meta'],
                    properties: {
                      data: { type: 'object' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
            '503': { $ref: '#/components/responses/ServiceUnavailableProblem' },
          },
        },
      },
      '/api/v1/internal/agent-tools/kpi': {
        get: {
          operationId: 'agentToolGetBusinessKpi',
          summary: 'ADMIN-only deterministic business KPI summary reusing AnalyticsService',
          description:
            'Computes authoritative KPI figures and AI-06 InsightGenerateRequest using the exact AnalyticsService.getOverview() contract (primary data only by default, matching /analitik and PDF reports). Strictly restricted to INTERNAL ADMIN.',
          tags: ['Internal Agent Tools'],
          security: [{ InternalTokenAuth: [] }],
          parameters: [
            {
              name: 'X-Actor-Role',
              in: 'header',
              required: true,
              schema: { type: 'string', enum: ['ADMIN'] },
            },
            {
              name: 'X-Actor-Audience',
              in: 'header',
              required: false,
              schema: { type: 'string', enum: ['INTERNAL'] },
            },
            {
              name: 'dateFrom',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'dateTo',
              in: 'query',
              required: false,
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'includeSynthetic',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['true', 'false'], default: 'false' },
            },
          ],
          responses: {
            '200': {
              description: 'Deterministic business KPI overview and insight payload.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data', 'meta'],
                    properties: {
                      data: { type: 'object' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/integrations/whatsapp/webhook': {
        post: {
          operationId: 'receiveWhatsappWahaWebhook',
          summary: 'Receive inbound WhatsApp message webhook from WAHA',
          description:
            'Authenticates WAHA webhook requests via X-WAHA-Token, safely ignores unsupported non-message events (e.g. session.status) with HTTP 200, resolves @lid senders via WAHA Identity API, enforces strict staff whitelist & database RBAC role mapping, deduplicates by payload.id, forwards relevant messages to Agentic RAG (/api/v1/rag/chat), logs ChatLog (channel=WHATSAPP), and replies using the verified chat ID (@c.us or @lid) with graceful fallback.',
          tags: ['Integrations'],
          security: [{ WahaTokenAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['event'],
                  properties: {
                    event: { type: 'string', example: 'message' },
                    session: { type: 'string', example: 'default' },
                    payload: {
                      type: 'object',
                      properties: {
                        id: { type: 'string', example: 'true_6281200000001@c.us_ABC123' },
                        from: {
                          type: 'string',
                          description: 'Sender WhatsApp JID (@c.us or @lid).',
                          example: '6281200000001@c.us',
                        },
                        body: { type: 'string', example: 'Berapa minimal DP pesanan nasi box?' },
                        fromMe: { type: 'boolean', example: false },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description:
                'Webhook accepted and processed (replied, deduplicated, ignored, or rejected for non-whitelisted sender).',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data', 'meta'],
                    properties: {
                      data: { type: 'object' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
            '503': { $ref: '#/components/responses/ServiceUnavailableProblem' },
          },
        },
      },
      '/api/v1/integrations/whatsapp/status': {
        get: {
          operationId: 'getWhatsappWahaStatus',
          summary: 'Inspect WAHA session health, whitelist count, and fallback mode (ADMIN only)',
          description:
            'Checks live WAHA session status, configured staff whitelist size, and fallback posture. Returns 503 Service Unavailable (RFC 9457) when WAHA container or session is disconnected.',
          tags: ['Integrations'],
          security: [{ InternalTokenAuth: [] }],
          responses: {
            '200': {
              description: 'WAHA session is connected (WORKING).',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data', 'meta'],
                    properties: {
                      data: { type: 'object' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
            '503': { $ref: '#/components/responses/ServiceUnavailableProblem' },
          },
        },
      },
      '/api/openapi': {
        get: {
          operationId: 'getOpenApiSpecification',
          summary: 'Get raw OpenAPI 3.1.0 specification',
          description:
            'Protocol exception returning the raw OpenAPI 3.1.0 JSON document (not wrapped in { data, meta }) so Scalar and OpenAPI clients can consume the schema directly. Disabled by default in production; requires DocsBasicAuth when DOCS_ENABLED=true in production.',
          tags: ['Documentation'],
          security: [{ DocsBasicAuth: [] }],
          responses: {
            '200': {
              description: 'Raw OpenAPI 3.1.0 JSON document.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    description: 'OpenAPI 3.1.0 specification object.',
                  },
                },
              },
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '404': {
              $ref: '#/components/responses/NotFoundProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/docs': {
        get: {
          operationId: 'getScalarApiReference',
          summary: 'Render Scalar API Reference HTML',
          description:
            'Interactive HTML API documentation using the pinned Scalar classic bundle (https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.76.4) with agent, telemetry, auth persistence, remote proxy, and default fonts disabled. Requires internet access to load the pinned jsDelivr bundle. Disabled by default in production; requires DocsBasicAuth when DOCS_ENABLED=true in production.',
          tags: ['Documentation'],
          security: [{ DocsBasicAuth: [] }],
          responses: {
            '200': {
              description: 'HTML document loading the pinned Scalar API Reference.',
              headers: {
                'X-Request-Id': {
                  $ref: '#/components/headers/XRequestId',
                },
              },
              content: {
                'text/html': {
                  schema: {
                    type: 'string',
                  },
                },
              },
            },
            '401': {
              $ref: '#/components/responses/UnauthorizedProblem',
            },
            '404': {
              $ref: '#/components/responses/NotFoundProblem',
            },
            '405': {
              $ref: '#/components/responses/MethodNotAllowedProblem',
            },
            '500': {
              $ref: '#/components/responses/InternalServerErrorProblem',
            },
          },
        },
      },
      '/api/v1/finance/invoices': {
        get: {
          operationId: 'listFinanceInvoices',
          summary: 'List digital invoices (ADMIN only)',
          description:
            'Lists digital invoices with optional paymentStatus and issuedAt date range filters plus pagination. Requires ADMIN role.',
          tags: ['Finance'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'page',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, default: DEFAULT_PAGE },
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              schema: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, default: DEFAULT_LIMIT },
            },
            {
              name: 'paymentStatus',
              in: 'query',
              required: false,
              schema: { $ref: '#/components/schemas/PaymentStatus' },
            },
            {
              name: 'dateFrom',
              in: 'query',
              required: false,
              description: 'ISO 8601 date or datetime filter (inclusive start of issuedAt).',
              schema: { type: 'string', format: 'date-time' },
            },
            {
              name: 'dateTo',
              in: 'query',
              required: false,
              description: 'ISO 8601 date or datetime filter (inclusive end of issuedAt).',
              schema: { type: 'string', format: 'date-time' },
            },
          ],
          responses: {
            '200': {
              description: 'Paginated list of invoices.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ListInvoicesResponse' },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
        post: {
          operationId: 'createFinanceInvoice',
          summary: 'Issue digital invoice for a DRAFT order (idempotent 1:1, ADMIN only)',
          description:
            'Creates a digital invoice for an order in DRAFT status using official order totalAmount from DB. Idempotent 1:1 per orderId: returns 201 when newly created or 200 with existing invoice.',
          tags: ['Finance'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateInvoiceRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Existing invoice returned idempotently for this order.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/InvoiceDetailResponse' },
                },
              },
            },
            '201': {
              description: 'Invoice issued successfully.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/InvoiceDetailResponse' },
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequestProblem' },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '409': { $ref: '#/components/responses/ConflictProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/finance/invoices/{id}': {
        get: {
          operationId: 'getFinanceInvoiceById',
          summary:
            'Get invoice details, payment history, total DP, and remaining balance (ADMIN only)',
          tags: ['Finance'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { type: 'string', minLength: 1, maxLength: 128 },
            },
          ],
          responses: {
            '200': {
              description: 'Invoice details with order items and payment history.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/InvoiceDetailResponse' },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/finance/invoices/{id}/pdf': {
        get: {
          operationId: 'getFinanceInvoicePdf',
          summary: 'Download / print digital invoice PDF (ADMIN only)',
          description:
            'Generates a server-side PDF invoice document (application/pdf) containing catering identity, order menu items, totals, DP, remaining balance, and payment history.',
          tags: ['Finance'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { type: 'string', minLength: 1, maxLength: 128 },
            },
          ],
          responses: {
            '200': {
              description: 'Generated PDF invoice document.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/pdf': {
                  schema: { type: 'string', format: 'binary' },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/analytics/overview': {
        get: {
          operationId: 'getAnalyticsOverview',
          summary: 'KPI overview for the analytics dashboard (ADMIN only)',
          description:
            'Computes KPI #1-#7 exactly as defined in data/dictionary/kpi_definitions.md (DS-02, LOCKED): total orders, total portions, order-based revenue and cash collected, mean/median portions, top menus by order count and by portion volume, payment compliance and receivables, monthly trend, and 2-class sentiment kept separate for primary and synthetic feedback. Valid orders are CONFIRMED, IN_PREPARATION, READY, DELIVERED; synthetic orders are excluded by default.',
          tags: ['Analytics'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'dateFrom',
              in: 'query',
              required: false,
              description: 'Inclusive start of Order.eventDate (YYYY-MM-DD).',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'dateTo',
              in: 'query',
              required: false,
              description:
                'Inclusive end of Order.eventDate (YYYY-MM-DD). Must be on or after dateFrom.',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'includeSynthetic',
              in: 'query',
              required: false,
              description: 'Include is_synthetic = true orders. Default false (KPI contract §1.1).',
              schema: { type: 'string', enum: ['true', 'false'] },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              description:
                'Narrow valid orders to one status. DRAFT and CANCELLED are never counted.',
              schema: {
                type: 'string',
                enum: ['CONFIRMED', 'IN_PREPARATION', 'READY', 'DELIVERED'],
              },
            },
            {
              name: 'paymentStatus',
              in: 'query',
              required: false,
              description:
                'Narrow valid orders by invoice payment status (orders without invoice count as UNPAID).',
              schema: { type: 'string', enum: ['UNPAID', 'PARTIALLY_PAID', 'PAID'] },
            },
            {
              name: 'groupBy',
              in: 'query',
              required: false,
              description:
                'Trend bucket granularity: day (YYYY-MM-DD), week (Monday-start week key), or month (YYYY-MM). Defaults to month.',
              schema: { type: 'string', enum: ['day', 'week', 'month'] },
            },
          ],
          responses: {
            '200': {
              description: 'KPI overview.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { $ref: '#/components/schemas/AnalyticsOverviewDto' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                    required: ['data', 'meta'],
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/analytics/insights': {
        post: {
          operationId: 'generateAnalyticsInsight',
          summary: 'Generate the AI Business Insight narrative (ADMIN only)',
          description:
            'Computes the KPI overview for the filter, maps it to the AI-06 InsightMetricsInput contract, and calls FastAPI POST /api/v1/insight/generate. When the model times out or fails its numeric guardrail, AI-06 returns a deterministic narrative with is_fallback = true. An unreachable AI service yields 503/504 without affecting /analytics/overview.',
          tags: ['Analytics'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AnalyticsInsightRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Metrics sent to AI-06 and the generated insight.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { $ref: '#/components/schemas/AnalyticsInsightResultDto' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                    required: ['data', 'meta'],
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
            '502': { $ref: '#/components/responses/BadGatewayProblem' },
            '503': { $ref: '#/components/responses/ServiceUnavailableProblem' },
            '504': { $ref: '#/components/responses/GatewayTimeoutProblem' },
          },
        },
      },
      '/api/v1/analytics/report/pdf': {
        get: {
          operationId: 'getAnalyticsReportPdf',
          summary: 'Download the analytics + AI Business Insight PDF report (ADMIN only)',
          description:
            'Renders the KPI overview, top menus, payment and receivables, monthly trend, sentiment, and the AI Business Insight narrative as application/pdf. If the AI service is unavailable the report is still produced with a notice instead of the narrative. Set includeInsight=false to skip the AI call.',
          tags: ['Analytics'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'dateFrom',
              in: 'query',
              required: false,
              description: 'Inclusive start of Order.eventDate (YYYY-MM-DD).',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'dateTo',
              in: 'query',
              required: false,
              description:
                'Inclusive end of Order.eventDate (YYYY-MM-DD). Must be on or after dateFrom.',
              schema: { type: 'string', format: 'date' },
            },
            {
              name: 'includeSynthetic',
              in: 'query',
              required: false,
              description: 'Include is_synthetic = true orders. Default false (KPI contract §1.1).',
              schema: { type: 'string', enum: ['true', 'false'] },
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              description:
                'Narrow valid orders to one status. DRAFT and CANCELLED are never counted.',
              schema: {
                type: 'string',
                enum: ['CONFIRMED', 'IN_PREPARATION', 'READY', 'DELIVERED'],
              },
            },
            {
              name: 'paymentStatus',
              in: 'query',
              required: false,
              description:
                'Narrow valid orders by invoice payment status (orders without invoice count as UNPAID).',
              schema: { type: 'string', enum: ['UNPAID', 'PARTIALLY_PAID', 'PAID'] },
            },
            {
              name: 'groupBy',
              in: 'query',
              required: false,
              description:
                'Trend bucket granularity: day (YYYY-MM-DD), week (Monday-start week key), or month (YYYY-MM). Defaults to month.',
              schema: { type: 'string', enum: ['day', 'week', 'month'] },
            },
            {
              name: 'includeInsight',
              in: 'query',
              required: false,
              description: 'Default true.',
              schema: { type: 'string', enum: ['true', 'false'] },
            },
          ],
          responses: {
            '200': {
              description:
                'Generated PDF report (Content-Disposition: attachment; filename="laporan-analitik-<dateFrom>_sd_<dateTo>.pdf").',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/analytics/upload': {
        post: {
          operationId: 'uploadAnalyticsData',
          summary: 'Import a "rekap pesanan" .csv/.xlsx file (ADMIN only)',
          description:
            'Imports historical orders so they count in the KPI dashboard. One row per menu line of an order; order-level columns (tanggal_acara, jam_acara, nama_pelanggan, alamat, status_pesanan, jumlah_dibayar, tanggal_bayar, metode_bayar) repeat on every row of the same no_pesanan and must match. Required columns: no_pesanan, tanggal_acara (YYYY-MM-DD, DD/MM/YYYY, or an Excel date), nama_pelanggan, nama_menu (exact name of an existing menu, case-insensitive), porsi (integer > 0), status_pesanan (DRAFT, DIKONFIRMASI/CONFIRMED, DIPROSES/IN_PREPARATION, SIAP/READY, SELESAI/DELIVERED, BATAL/CANCELLED). Optional: jam_acara (default 12:00), alamat, harga_satuan (default Menu.price), jumlah_dibayar (default 0, at most the order total), tanggal_bayar (default tanggal_acara), metode_bayar (default IMPOR_DATA). CSV may use comma, semicolon, or tab and UTF-8 or Windows-1252; for .xlsx only the first sheet is read. Every created row gets isSynthetic from the form field. All or nothing: any invalid row, unknown column, unknown menu, or no_pesanan that already exists rejects the whole file with 422 and no data changes. Limits: 4 MB, 5000 rows.',
          tags: ['Analytics'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  properties: {
                    file: {
                      type: 'string',
                      format: 'binary',
                      description: '.csv or .xlsx, at most 4 MB.',
                    },
                    isSynthetic: {
                      type: 'string',
                      enum: ['true', 'false'],
                      default: 'false',
                      description: 'Mark every imported record as simulation data.',
                    },
                  },
                  required: ['file'],
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'File imported. Summary of the created records.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { $ref: '#/components/schemas/AnalyticsUploadResultDto' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                    required: ['data', 'meta'],
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '409': { $ref: '#/components/responses/ConflictProblem' },
            '422': {
              $ref: '#/components/responses/UnprocessableContentProblem',
            },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
      '/api/v1/analytics/forecast-ingredients': {
        get: {
          operationId: 'getAnalyticsForecastIngredients',
          summary: 'Ingredient estimate from weekly demand forecasting (ADMIN only)',
          description:
            'KPI #8: aggregates historical valid orders, calls FastAPI POST /api/v1/ml/forecast/demand, and multiplies predicted menu portions by standard menu recipes to estimate kitchen ingredient shopping needs.',
          tags: ['Analytics'],
          security: [{ BearerAuth: [] }],
          parameters: [
            {
              name: 'horizonDays',
              in: 'query',
              required: false,
              description:
                'Forecast horizon in days (1..30, mapped to 1..4 weekly buckets). Defaults to 7.',
              schema: { type: 'integer', minimum: 1, maximum: 30, default: 7 },
            },
            {
              name: 'includeSynthetic',
              in: 'query',
              required: false,
              description:
                'Include synthetic historical orders when building the 4+ week input series.',
              schema: { type: 'string', enum: ['true', 'false'], default: 'false' },
            },
          ],
          responses: {
            '200': {
              description: 'Weekly demand forecast and aggregated ingredient shopping estimate.',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data', 'meta'],
                    properties: {
                      data: { type: 'object' },
                      meta: { $ref: '#/components/schemas/ApiMeta' },
                    },
                  },
                },
              },
            },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '422': { $ref: '#/components/responses/ValidationProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
            '503': { $ref: '#/components/responses/ServiceUnavailableProblem' },
          },
        },
      },
      '/api/v1/finance/payments': {
        post: {
          operationId: 'recordFinancePayment',
          summary: 'Record DP or final payment and synchronize Invoice & Order status (ADMIN only)',
          description:
            'Records a manual DP of any amount (> 0 and <= remaining balance) or final payment, atomically updates Invoice (UNPAID -> PARTIALLY_PAID -> PAID), and confirms DRAFT orders once a payment is recorded.',
          tags: ['Finance'],
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreatePaymentRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Payment recorded and statuses synchronized.',
              headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/RecordPaymentResponse' },
                },
              },
            },
            '400': { $ref: '#/components/responses/BadRequestProblem' },
            '401': { $ref: '#/components/responses/UnauthorizedProblem' },
            '403': { $ref: '#/components/responses/ForbiddenProblem' },
            '404': { $ref: '#/components/responses/NotFoundProblem' },
            '405': { $ref: '#/components/responses/MethodNotAllowedProblem' },
            '409': { $ref: '#/components/responses/ConflictProblem' },
            '422': { $ref: '#/components/responses/UnprocessableContentProblem' },
            '500': { $ref: '#/components/responses/InternalServerErrorProblem' },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description:
            'Signed HS256 Bearer token issued by POST /api/v1/auth/login. Verified against signature, expiration, revocation store, and live database user status/role.',
        },
        InternalTokenAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Internal-Token',
          description:
            'Constant-time shared secret header protecting internal service-to-service calls between Express API, FastAPI AI Service, and Worker.',
        },
        DocsBasicAuth: {
          type: 'http',
          scheme: 'basic',
          description:
            'HTTP Basic authentication protecting /docs and /api/openapi when DOCS_ENABLED=true in production (NODE_ENV=production). Requires TLS termination at the reverse proxy. Public liveness GET /health does not require authentication.',
        },
        WahaTokenAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-WAHA-Token',
          description:
            'Shared secret header verifying inbound webhook calls from the internal WAHA container.',
        },
        BackendApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description:
            'Server-to-server API key sent by the Next.js BFF to Express /api/v1/* endpoints when BACKEND_API_KEY is configured.',
        },
      },
      headers: {
        XRequestId: {
          description: 'Canonical lowercase UUID correlating the request and response.',
          required: true,
          schema: {
            type: 'string',
            format: 'uuid',
            example: EXAMPLE_REQUEST_ID,
          },
        },
      },
      schemas: {
        MenuRecipeItemDto: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            ingredientId: { type: 'string' },
            name: { type: 'string', example: 'Beras Putih' },
            quantityPerPortion: { type: 'number', example: 150 },
            baseUnit: { type: 'string', example: 'gram' },
            shoppingUnit: { type: ['string', 'null'], example: 'kg' },
            conversionFactor: { type: ['integer', 'null'], example: 1000 },
            notes: { type: ['string', 'null'] },
          },
          required: [
            'id',
            'ingredientId',
            'name',
            'quantityPerPortion',
            'baseUnit',
            'shoppingUnit',
            'conversionFactor',
            'notes',
          ],
          additionalProperties: false,
        },
        MenuDto: {
          type: 'object',
          properties: {
            id: { type: 'string', example: 'menu-ayam-lengkuas' },
            name: { type: 'string', example: 'Nasi Box Ayam Goreng Lengkuas' },
            category: { type: 'string', example: 'Nasi Box' },
            price: { type: 'integer', minimum: 1, example: 25000 },
            description: { type: ['string', 'null'] },
            isActive: { type: 'boolean', example: true },
            hasRecipe: { type: 'boolean', example: true },
            recipeCount: { type: 'integer', minimum: 0, example: 5 },
            isConfirmedByPic: {
              type: 'boolean',
              example: true,
              description:
                'True only when the menu has a recipe and an ADMIN has marked it as verified by the PIC. Resets to false whenever the recipe is replaced.',
            },
            recipeItems: {
              type: 'array',
              items: { $ref: '#/components/schemas/MenuRecipeItemDto' },
            },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
          required: [
            'id',
            'name',
            'category',
            'price',
            'description',
            'isActive',
            'hasRecipe',
            'recipeCount',
            'isConfirmedByPic',
            'recipeItems',
            'createdAt',
            'updatedAt',
          ],
          additionalProperties: false,
        },
        CreateMenuRequest: {
          type: 'object',
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 150 },
            category: { type: 'string', minLength: 2, maxLength: 64 },
            price: { type: 'integer', minimum: 1, maximum: 100000000 },
            description: { type: ['string', 'null'], maxLength: 500 },
            isActive: { type: 'boolean' },
          },
          required: ['name', 'category', 'price'],
          additionalProperties: false,
        },
        UpdateMenuRequest: {
          type: 'object',
          minProperties: 1,
          properties: {
            name: { type: 'string', minLength: 2, maxLength: 150 },
            category: { type: 'string', minLength: 2, maxLength: 64 },
            price: { type: 'integer', minimum: 1, maximum: 100000000 },
            description: { type: ['string', 'null'], maxLength: 500 },
            isActive: { type: 'boolean' },
            isConfirmedByPic: {
              type: 'boolean',
              description:
                'Marks the current recipe as verified by the PIC. Setting true on a menu without a recipe returns 422.',
            },
          },
          additionalProperties: false,
        },
        UpsertRecipeItemRequest: {
          type: 'object',
          properties: {
            ingredientId: { type: 'string', minLength: 1, maxLength: 64 },
            name: { type: 'string', minLength: 1, maxLength: 120 },
            quantityPerPortion: { type: 'number', exclusiveMinimum: 0 },
            baseUnit: { type: 'string', minLength: 1, maxLength: 32 },
            shoppingUnit: { type: ['string', 'null'], maxLength: 32 },
            conversionFactor: { type: ['integer', 'null'], minimum: 1 },
            notes: { type: ['string', 'null'], maxLength: 300 },
          },
          required: ['name', 'quantityPerPortion', 'baseUnit'],
          additionalProperties: false,
        },
        UpsertMenuRecipeRequest: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: { $ref: '#/components/schemas/UpsertRecipeItemRequest' },
            },
          },
          required: ['items'],
          additionalProperties: false,
        },
        CalculateIngredientItemRequest: {
          type: 'object',
          properties: {
            menuId: { type: 'string', minLength: 1, maxLength: 64 },
            portion: { type: 'integer', minimum: 1, maximum: 100000 },
          },
          required: ['menuId', 'portion'],
          additionalProperties: false,
        },
        CalculateIngredientsRequest: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              minItems: 1,
              maxItems: 100,
              items: { $ref: '#/components/schemas/CalculateIngredientItemRequest' },
            },
          },
          required: ['items'],
          additionalProperties: false,
        },
        CalculatedIngredientDto: {
          type: 'object',
          properties: {
            ingredientId: { type: 'string' },
            name: { type: 'string', example: 'Beras Putih' },
            baseAmount: { type: 'number', example: 15000 },
            baseUnit: { type: 'string', example: 'gram' },
            displayAmount: { type: 'number', example: 15 },
            displayUnit: { type: 'string', example: 'kg' },
          },
          required: [
            'ingredientId',
            'name',
            'baseAmount',
            'baseUnit',
            'displayAmount',
            'displayUnit',
          ],
          additionalProperties: false,
        },
        MenuCalculationWarningDto: {
          type: 'object',
          properties: {
            menuId: { type: 'string' },
            menuName: { type: 'string' },
            message: { type: 'string' },
          },
          required: ['menuId', 'menuName', 'message'],
          additionalProperties: false,
        },
        CalculateIngredientsSummaryDto: {
          type: 'object',
          properties: {
            totalPortions: { type: 'integer', minimum: 0, example: 150 },
            uniqueIngredientsCount: { type: 'integer', minimum: 0, example: 2 },
          },
          required: ['totalPortions', 'uniqueIngredientsCount'],
          additionalProperties: false,
        },
        CalculateIngredientsResultDto: {
          type: 'object',
          properties: {
            ingredients: {
              type: 'array',
              items: { $ref: '#/components/schemas/CalculatedIngredientDto' },
            },
            warnings: {
              type: 'array',
              items: { $ref: '#/components/schemas/MenuCalculationWarningDto' },
            },
            summary: { $ref: '#/components/schemas/CalculateIngredientsSummaryDto' },
          },
          required: ['ingredients', 'warnings', 'summary'],
          additionalProperties: false,
        },
        AnalyticsTopMenuDto: {
          type: 'object',
          properties: {
            menuId: { type: 'string' },
            menuName: { type: 'string' },
            orderCount: { type: 'integer', minimum: 0 },
            portions: { type: 'integer', minimum: 0 },
            revenue: { type: 'integer', minimum: 0 },
          },
          required: ['menuId', 'menuName', 'orderCount', 'portions', 'revenue'],
        },
        AnalyticsSentimentGroupDto: {
          type: 'object',
          properties: {
            total: { type: 'integer', minimum: 0 },
            positive: { type: 'integer', minimum: 0 },
            negative: { type: 'integer', minimum: 0 },
            positiveRate: { type: ['number', 'null'] },
            negativeRate: { type: ['number', 'null'] },
          },
          required: ['total', 'positive', 'negative', 'positiveRate', 'negativeRate'],
        },
        AnalyticsOverviewDto: {
          type: 'object',
          description:
            'KPI #1-#7 per data/dictionary/kpi_definitions.md. Percentages have 2 decimals (sentiment 1).',
          properties: {
            filter: {
              type: 'object',
              properties: {
                dateFrom: { type: ['string', 'null'], format: 'date' },
                dateTo: { type: ['string', 'null'], format: 'date' },
                includeSynthetic: { type: 'boolean' },
                status: { type: ['string', 'null'] },
                paymentStatus: { type: ['string', 'null'] },
                groupBy: { type: 'string', enum: ['day', 'week', 'month'] },
              },
            },
            dataNotice: {
              type: 'object',
              properties: {
                includesSyntheticData: { type: 'boolean' },
                syntheticOrdersInPeriod: { type: 'integer' },
                ordersWithoutInvoice: { type: 'integer' },
                message: { type: 'string' },
              },
            },
            kpis: {
              type: 'object',
              properties: {
                totalOrders: { type: 'integer' },
                totalPortions: { type: 'integer' },
                revenue: {
                  type: 'object',
                  properties: {
                    orderBased: { type: 'integer' },
                    cashCollected: { type: 'integer' },
                  },
                },
                averagePortionsPerOrder: {
                  type: 'object',
                  properties: { mean: { type: 'number' }, median: { type: 'number' } },
                },
                topMenus: {
                  type: 'object',
                  properties: {
                    byOrderCount: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/AnalyticsTopMenuDto' },
                    },
                    byPortionVolume: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/AnalyticsTopMenuDto' },
                    },
                  },
                },
                payment: {
                  type: 'object',
                  properties: {
                    paidOrders: { type: 'integer' },
                    partiallyPaidOrders: { type: 'integer' },
                    unpaidOrders: { type: 'integer' },
                    paidOrderRate: { type: 'number' },
                    receivableOrderRate: { type: 'number' },
                    outstandingReceivables: { type: 'integer' },
                    collectionRate: { type: 'number' },
                    onTimeFinalPayment: {
                      type: 'object',
                      properties: {
                        onTime: { type: 'integer' },
                        withDueDate: { type: 'integer' },
                        rate: { type: ['number', 'null'] },
                      },
                    },
                  },
                },
                completedOrders: { type: 'integer' },
                cancelledWithPayment: {
                  type: 'object',
                  properties: { orders: { type: 'integer' }, amount: { type: 'integer' } },
                },
              },
            },
            trend: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  period: { type: 'string', example: '2026-12' },
                  orders: { type: 'integer' },
                  portions: { type: 'integer' },
                  revenue: { type: 'integer' },
                },
              },
            },
            sentiment: {
              type: 'object',
              properties: {
                primary: { $ref: '#/components/schemas/AnalyticsSentimentGroupDto' },
                synthetic: { $ref: '#/components/schemas/AnalyticsSentimentGroupDto' },
              },
            },
          },
          required: ['filter', 'dataNotice', 'kpis', 'trend', 'sentiment'],
        },
        AnalyticsUploadResultDto: {
          type: 'object',
          properties: {
            fileName: { type: 'string' },
            format: { type: 'string', enum: ['csv', 'xlsx'] },
            isSynthetic: { type: 'boolean' },
            rowsRead: { type: 'integer' },
            ordersCreated: { type: 'integer' },
            orderItemsCreated: { type: 'integer' },
            paymentsCreated: { type: 'integer' },
            totalPortions: { type: 'integer' },
            totalAmount: { type: 'integer', description: 'Rupiah.' },
            eventDateRange: {
              type: 'object',
              properties: {
                from: { type: 'string', format: 'date' },
                to: { type: 'string', format: 'date' },
              },
              required: ['from', 'to'],
            },
            orderNumbers: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'fileName',
            'format',
            'isSynthetic',
            'rowsRead',
            'ordersCreated',
            'orderItemsCreated',
            'paymentsCreated',
            'totalPortions',
            'totalAmount',
            'eventDateRange',
            'orderNumbers',
          ],
        },
        AnalyticsInsightRequest: {
          type: 'object',
          properties: {
            dateFrom: { type: 'string', format: 'date' },
            dateTo: { type: 'string', format: 'date' },
            includeSynthetic: { type: 'boolean' },
            status: { type: 'string', enum: ['CONFIRMED', 'IN_PREPARATION', 'READY', 'DELIVERED'] },
            paymentStatus: { type: 'string', enum: ['UNPAID', 'PARTIALLY_PAID', 'PAID'] },
          },
          additionalProperties: false,
        },
        AnalyticsInsightResultDto: {
          type: 'object',
          properties: {
            request: {
              type: 'object',
              description: 'Exact AI-06 InsightGenerateRequest built from the KPI overview.',
            },
            insight: {
              type: 'object',
              properties: {
                period: { type: 'string' },
                executive_summary: { type: 'string' },
                key_highlights: { type: 'array', items: { type: 'string' } },
                operational_recommendations: { type: 'array', items: { type: 'string' } },
                model_used: { type: 'string' },
                latency_ms: { type: 'number' },
                is_fallback: { type: 'boolean' },
              },
            },
          },
          required: ['request', 'insight'],
        },
        HealthData: {
          type: 'object',
          description: 'Liveness status payload for Smart Catering services.',
          properties: {
            status: {
              type: 'string',
              const: 'ok',
              example: 'ok',
            },
            service: {
              type: 'string',
              enum: ['api', 'worker', 'ai-service'],
              description: 'Logical service identifier.',
              example: 'api',
            },
          },
          required: ['status', 'service'],
          additionalProperties: false,
          example: {
            status: 'ok',
            service: 'api',
          },
        },
        PaginationMeta: {
          type: 'object',
          description: 'Standard pagination metadata attached to paginated collection responses.',
          properties: {
            page: {
              type: 'integer',
              minimum: 1,
              maximum: MAX_SAFE_PAGINATION_INT,
              description: '1-based page number.',
              example: DEFAULT_PAGE,
            },
            limit: {
              type: 'integer',
              minimum: 1,
              maximum: MAX_LIMIT,
              description: 'Maximum items per page (1..100).',
              example: DEFAULT_LIMIT,
            },
            total: {
              type: 'integer',
              minimum: 0,
              maximum: MAX_SAFE_PAGINATION_INT,
              description: 'Total matching records (0..9007199254740991).',
              example: 0,
            },
            totalPages: {
              type: 'integer',
              minimum: 0,
              maximum: MAX_SAFE_PAGINATION_INT,
              description: 'Total pages (0 when total is 0, otherwise ceil(total / limit)).',
              example: 0,
            },
          },
          required: ['page', 'limit', 'total', 'totalPages'],
          additionalProperties: false,
        },
        PaginationQuery: {
          type: 'object',
          description: 'Reusable query parameter schema for paginated endpoints.',
          properties: {
            page: {
              type: 'integer',
              minimum: 1,
              maximum: MAX_SAFE_PAGINATION_INT,
              default: DEFAULT_PAGE,
              description: '1-based page number (default 1).',
              example: DEFAULT_PAGE,
            },
            limit: {
              type: 'integer',
              minimum: 1,
              maximum: MAX_LIMIT,
              default: DEFAULT_LIMIT,
              description: 'Maximum items per page (default 20, max 100).',
              example: DEFAULT_LIMIT,
            },
          },
          additionalProperties: false,
        },
        ApiMeta: {
          type: 'object',
          description: 'Standard response metadata containing requestId and optional pagination.',
          properties: {
            requestId: {
              type: 'string',
              pattern: CANONICAL_UUID_REGEX.source,
              description:
                'Canonical lowercase RFC 9562 UUID (versions 1–8) correlating the request and X-Request-Id header.',
              example: EXAMPLE_REQUEST_ID,
            },
            pagination: {
              $ref: '#/components/schemas/PaginationMeta',
            },
          },
          required: ['requestId'],
          additionalProperties: false,
          example: {
            requestId: EXAMPLE_REQUEST_ID,
          },
        },
        HealthResponse: {
          type: 'object',
          description: 'Standard success envelope wrapping the API liveness payload.',
          properties: {
            data: {
              $ref: '#/components/schemas/HealthData',
            },
            meta: {
              $ref: '#/components/schemas/ApiMeta',
            },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
          example: {
            data: {
              status: 'ok',
              service: 'api',
            },
            meta: {
              requestId: EXAMPLE_REQUEST_ID,
            },
          },
        },
        ValidationIssue: {
          type: 'object',
          description: 'Normalized field-level validation issue entry.',
          properties: {
            path: {
              type: 'string',
              minLength: 1,
              description: 'Dot-delimited field path or "$" for root-level validation issues.',
              example: 'page',
            },
            code: {
              type: 'string',
              const: 'invalid_value',
              description: 'Normalized machine-readable validation issue code.',
              example: 'invalid_value',
            },
            message: {
              type: 'string',
              const: 'Invalid value',
              description: 'Sanitized public validation issue summary.',
              example: 'Invalid value',
            },
          },
          required: ['path', 'code', 'message'],
          additionalProperties: false,
        },
        ProblemDetails: {
          type: 'object',
          description: 'RFC 9457 Problem Details error response (application/problem+json).',
          properties: {
            type: {
              type: 'string',
              const: 'about:blank',
              description: 'RFC 9457 problem type URI.',
              example: 'about:blank',
            },
            title: {
              type: 'string',
              description: 'Standard HTTP status phrase ("Unprocessable Content" for 422).',
              example: 'Not Found',
            },
            status: {
              type: 'integer',
              minimum: 400,
              maximum: 599,
              description: 'HTTP status code.',
              example: 404,
            },
            detail: {
              type: 'string',
              description:
                'Safe public problem description without internal details or reflected input.',
              example: 'The requested resource was not found.',
            },
            instance: {
              type: 'string',
              description: 'Request URL pathname without query parameters.',
              example: '/health',
            },
            requestId: {
              type: 'string',
              pattern: CANONICAL_UUID_REGEX.source,
              example: EXAMPLE_REQUEST_ID,
            },
            errors: {
              type: 'array',
              items: {
                $ref: '#/components/schemas/ValidationIssue',
              },
              description:
                'Normalized field validation errors (present on 422 Unprocessable Content).',
            },
          },
          required: ['type', 'title', 'status', 'detail', 'instance', 'requestId'],
          additionalProperties: false,
        },
        UserRole: {
          type: 'string',
          enum: ['ADMIN', 'STAFF'],
          description: 'Internal RBAC role enforced on the backend.',
          example: 'ADMIN',
        },
        PublicUser: {
          type: 'object',
          description: 'Public user profile without sensitive passwordHash.',
          properties: {
            id: {
              type: 'string',
              example: 'usr_01',
            },
            username: {
              type: 'string',
              example: 'admin_catering',
            },
            name: {
              type: 'string',
              example: 'Pengelola Katering',
            },
            role: {
              $ref: '#/components/schemas/UserRole',
            },
            whatsappNumber: {
              type: ['string', 'null'],
              example: '+6281234567890',
            },
            isActive: {
              type: 'boolean',
              example: true,
            },
            createdAt: {
              type: 'string',
              format: 'date-time',
            },
            updatedAt: {
              type: 'string',
              format: 'date-time',
            },
          },
          required: [
            'id',
            'username',
            'name',
            'role',
            'whatsappNumber',
            'isActive',
            'createdAt',
            'updatedAt',
          ],
          additionalProperties: false,
        },
        LoginRequest: {
          type: 'object',
          description: 'Credentials submitted to POST /api/v1/auth/login.',
          properties: {
            username: {
              type: 'string',
              minLength: 1,
              maxLength: 64,
              example: 'admin_catering',
            },
            password: {
              type: 'string',
              format: 'password',
              minLength: 1,
              maxLength: 1024,
            },
          },
          required: ['username', 'password'],
          additionalProperties: false,
        },
        LoginData: {
          type: 'object',
          description: 'Issued Bearer session token and authenticated user profile.',
          properties: {
            token: {
              type: 'string',
              description: 'Signed HS256 JWT Bearer token.',
            },
            tokenType: {
              type: 'string',
              const: 'Bearer',
              example: 'Bearer',
            },
            expiresIn: {
              type: 'integer',
              minimum: 60,
              example: 28800,
            },
            expiresAt: {
              type: 'string',
              format: 'date-time',
            },
            user: {
              $ref: '#/components/schemas/PublicUser',
            },
          },
          required: ['token', 'tokenType', 'expiresIn', 'expiresAt', 'user'],
          additionalProperties: false,
        },
        LoginResponse: {
          type: 'object',
          properties: {
            data: {
              $ref: '#/components/schemas/LoginData',
            },
            meta: {
              $ref: '#/components/schemas/ApiMeta',
            },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        LogoutData: {
          type: 'object',
          properties: {
            loggedOut: {
              type: 'boolean',
              const: true,
              example: true,
            },
          },
          required: ['loggedOut'],
          additionalProperties: false,
        },
        LogoutResponse: {
          type: 'object',
          properties: {
            data: {
              $ref: '#/components/schemas/LogoutData',
            },
            meta: {
              $ref: '#/components/schemas/ApiMeta',
            },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        UserResponse: {
          type: 'object',
          properties: {
            data: {
              $ref: '#/components/schemas/PublicUser',
            },
            meta: {
              $ref: '#/components/schemas/ApiMeta',
            },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        CreateUserRequest: {
          type: 'object',
          description: 'Payload to create an internal staff or admin account.',
          properties: {
            username: {
              type: 'string',
              minLength: 3,
              maxLength: 64,
              pattern: '^[a-zA-Z0-9._-]+$',
              example: 'staf_dapur_2',
            },
            password: {
              type: 'string',
              format: 'password',
              minLength: 8,
              maxLength: 1024,
            },
            name: {
              type: 'string',
              minLength: 1,
              maxLength: 120,
              example: 'Staf Operasional 2',
            },
            role: {
              $ref: '#/components/schemas/UserRole',
            },
            whatsappNumber: {
              type: ['string', 'null'],
              pattern: '^\\+?[0-9]{8,20}$',
              example: '+6281298765432',
            },
            isActive: {
              type: 'boolean',
              default: true,
            },
          },
          required: ['username', 'password', 'name'],
          additionalProperties: false,
        },
        UpdateUserRequest: {
          type: 'object',
          description:
            'Partial payload to update an internal user account or manage internal WhatsApp allowlist linkage.',
          minProperties: 1,
          properties: {
            name: {
              type: 'string',
              minLength: 1,
              maxLength: 120,
              example: 'Staf Operasional 2',
            },
            role: {
              $ref: '#/components/schemas/UserRole',
            },
            whatsappNumber: {
              type: ['string', 'null'],
              pattern: '^\\+?[0-9]{8,20}$',
              description:
                'WhatsApp phone number (normalized to 628...) or null to unlink internal WhatsApp chatbot access.',
              example: '6281298765432',
            },
            isActive: {
              type: 'boolean',
              example: true,
            },
          },
          additionalProperties: false,
        },
        ListUsersResponse: {
          type: 'object',
          properties: {
            data: {
              type: 'array',
              items: {
                $ref: '#/components/schemas/PublicUser',
              },
            },
            meta: {
              $ref: '#/components/schemas/ApiMeta',
            },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        OrderStatus: {
          type: 'string',
          enum: ['DRAFT', 'CONFIRMED', 'IN_PREPARATION', 'READY', 'DELIVERED', 'CANCELLED'],
          description: 'Operational lifecycle status of a catering order.',
          example: 'DRAFT',
        },
        PaymentStatus: {
          type: 'string',
          enum: ['UNPAID', 'PARTIALLY_PAID', 'PAID'],
          description: 'Payment settlement status of an order invoice.',
          example: 'UNPAID',
        },
        IngredientRequirement: {
          type: 'object',
          description:
            'Aggregated raw ingredient requirement with base precision and converted shopping display unit.',
          properties: {
            ingredientId: {
              type: 'string',
              example: 'ing_01',
            },
            name: {
              type: 'string',
              example: 'Beras Putih',
            },
            baseAmount: {
              type: 'number',
              example: 15000,
            },
            baseUnit: {
              type: 'string',
              example: 'gram',
            },
            displayAmount: {
              type: 'number',
              example: 15,
            },
            displayUnit: {
              type: 'string',
              example: 'kg',
            },
          },
          required: [
            'ingredientId',
            'name',
            'baseAmount',
            'baseUnit',
            'displayAmount',
            'displayUnit',
          ],
          additionalProperties: false,
        },
        RecipeWarning: {
          type: 'object',
          description: 'Explicit warning emitted when an ordered menu has no standard recipe.',
          properties: {
            menuId: {
              type: ['string', 'null'],
              example: 'menu-kerupuk-udang',
            },
            menuName: {
              type: 'string',
              example: 'Kerupuk Udang Kaleng',
            },
            message: {
              type: 'string',
              example: 'Menu "Kerupuk Udang Kaleng" belum memiliki formulasi resep bahan baku.',
            },
          },
          required: ['menuId', 'menuName', 'message'],
          additionalProperties: false,
        },
        CatalogOrderItemInput: {
          type: 'object',
          description:
            'Catalog order line item. The authoritative unit price is always derived from the active Menu record in PostgreSQL; client-supplied prices are rejected.',
          properties: {
            menuId: {
              type: 'string',
              minLength: 1,
              maxLength: 64,
              pattern: '^[a-zA-Z0-9_-]+$',
              example: 'menu-ayam-lengkuas',
            },
            portion: {
              type: 'integer',
              minimum: 1,
              maximum: 100000,
              example: 100,
            },
            notes: {
              type: ['string', 'null'],
              maxLength: 500,
              example: 'Tidak pedas',
            },
          },
          required: ['menuId', 'portion'],
          additionalProperties: false,
        },
        ManualOrderItemInput: {
          type: 'object',
          description:
            'Manual order line item with a bespoke menu name and unit price. Only ADMIN may submit manual items; no recipe ingredients are calculated for them.',
          properties: {
            menuId: { type: 'null', example: null },
            menuName: {
              type: 'string',
              minLength: 1,
              maxLength: 120,
              example: 'Nasi Liwet Spesial',
            },
            unitPrice: {
              type: 'integer',
              minimum: 0,
              maximum: 2147483647,
              example: 35000,
            },
            portion: {
              type: 'integer',
              minimum: 1,
              maximum: 100000,
              example: 50,
            },
            notes: {
              type: ['string', 'null'],
              maxLength: 500,
              example: 'Tanpa daun bawang',
            },
          },
          required: ['menuName', 'unitPrice', 'portion'],
          additionalProperties: false,
        },
        OrderItemInput: {
          oneOf: [
            { $ref: '#/components/schemas/CatalogOrderItemInput' },
            { $ref: '#/components/schemas/ManualOrderItemInput' },
          ],
          description:
            'Order line item submitted by clients: either a catalog Menu reference (server-derived price) or, for ADMIN only, a manual item with explicit menuName and unitPrice.',
        },
        OrderItemAdmin: {
          type: 'object',
          description: 'Order line item projection for ADMIN including authoritative pricing.',
          properties: {
            id: { type: 'string', example: 'oi_01' },
            menuId: { type: ['string', 'null'], example: 'menu-ayam-lengkuas' },
            menuName: { type: 'string', example: 'Nasi Box Ayam Goreng Lengkuas' },
            unitPrice: { type: 'integer', minimum: 0, example: 25000 },
            portion: { type: 'integer', minimum: 1, example: 100 },
            subtotal: { type: 'integer', minimum: 0, example: 2500000 },
            notes: { type: ['string', 'null'], example: 'Tidak pedas' },
          },
          required: ['id', 'menuId', 'menuName', 'unitPrice', 'portion', 'subtotal', 'notes'],
          additionalProperties: false,
        },
        OrderItemStaff: {
          type: 'object',
          description: 'Operational order line item projection for STAFF without monetary figures.',
          properties: {
            id: { type: 'string', example: 'oi_01' },
            menuId: { type: ['string', 'null'], example: 'menu-ayam-lengkuas' },
            menuName: { type: 'string', example: 'Nasi Box Ayam Goreng Lengkuas' },
            portion: { type: 'integer', minimum: 1, example: 100 },
            notes: { type: ['string', 'null'], example: 'Tidak pedas' },
          },
          required: ['id', 'menuId', 'menuName', 'portion', 'notes'],
          additionalProperties: false,
        },
        OrderInvoiceAdmin: {
          type: 'object',
          description: 'Full invoice summary exposed to ADMIN.',
          properties: {
            id: { type: 'string', example: 'inv_01' },
            invoiceNumber: { type: 'string', example: 'INV-202612-A1B2' },
            totalAmount: { type: 'integer', minimum: 0, example: 2500000 },
            minDpPercentage: { type: 'number', example: 0.6 },
            minDpAmount: { type: 'integer', minimum: 0, example: 1500000 },
            paidAmount: { type: 'integer', minimum: 0, example: 0 },
            remainingBalance: { type: 'integer', minimum: 0, example: 2500000 },
            paymentStatus: { $ref: '#/components/schemas/PaymentStatus' },
            issuedAt: { type: 'string', format: 'date-time' },
            dueDate: { type: ['string', 'null'], format: 'date-time' },
          },
          required: [
            'id',
            'invoiceNumber',
            'totalAmount',
            'minDpPercentage',
            'minDpAmount',
            'paidAmount',
            'remainingBalance',
            'paymentStatus',
            'issuedAt',
            'dueDate',
          ],
          additionalProperties: false,
        },
        OrderInvoiceStaff: {
          type: 'object',
          description:
            'Redacted invoice reference exposed to STAFF containing status label without rupiah figures.',
          properties: {
            id: { type: 'string', example: 'inv_01' },
            invoiceNumber: { type: 'string', example: 'INV-202612-A1B2' },
            paymentStatus: { $ref: '#/components/schemas/PaymentStatus' },
          },
          required: ['id', 'invoiceNumber', 'paymentStatus'],
          additionalProperties: false,
        },
        OrderAdminSummary: {
          type: 'object',
          description: 'Order summary item returned to ADMIN on list endpoints.',
          properties: {
            id: { type: 'string', example: 'ord_01' },
            orderNumber: { type: 'string', example: 'ORD-202612-A1B2' },
            customerId: { type: ['string', 'null'], example: null },
            customerName: { type: 'string', example: 'Ibu Rahmawati' },
            customerPhone: { type: ['string', 'null'], example: '081234567890' },
            eventDate: { type: 'string', format: 'date-time' },
            eventTime: {
              type: 'string',
              pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
              example: '17:00',
            },
            deliveryAddress: { type: 'string', example: 'Jl. Melati No. 12, Jakarta' },
            notes: { type: ['string', 'null'], example: 'Nasi box jangan pedas' },
            status: { $ref: '#/components/schemas/OrderStatus' },
            totalAmount: { type: 'integer', minimum: 0, example: 2500000 },
            totalPortions: { type: 'integer', minimum: 0, example: 100 },
            itemCount: { type: 'integer', minimum: 0, example: 1 },
            invoice: {
              oneOf: [{ $ref: '#/components/schemas/OrderInvoiceAdmin' }, { type: 'null' }],
            },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
          required: [
            'id',
            'orderNumber',
            'customerId',
            'customerName',
            'customerPhone',
            'eventDate',
            'eventTime',
            'deliveryAddress',
            'notes',
            'status',
            'totalAmount',
            'totalPortions',
            'itemCount',
            'invoice',
            'createdAt',
            'updatedAt',
          ],
          additionalProperties: false,
        },
        OrderStaffSummary: {
          type: 'object',
          description: 'Order summary item returned to STAFF without monetary figures.',
          properties: {
            id: { type: 'string', example: 'ord_01' },
            orderNumber: { type: 'string', example: 'ORD-202612-A1B2' },
            customerId: { type: ['string', 'null'], example: null },
            customerName: { type: 'string', example: 'Ibu Rahmawati' },
            customerPhone: { type: ['string', 'null'], example: '081234567890' },
            eventDate: { type: 'string', format: 'date-time' },
            eventTime: {
              type: 'string',
              pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
              example: '17:00',
            },
            deliveryAddress: { type: 'string', example: 'Jl. Melati No. 12, Jakarta' },
            notes: { type: ['string', 'null'], example: 'Nasi box jangan pedas' },
            status: { $ref: '#/components/schemas/OrderStatus' },
            totalPortions: { type: 'integer', minimum: 0, example: 100 },
            itemCount: { type: 'integer', minimum: 0, example: 1 },
            invoice: {
              oneOf: [{ $ref: '#/components/schemas/OrderInvoiceStaff' }, { type: 'null' }],
            },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
          required: [
            'id',
            'orderNumber',
            'customerId',
            'customerName',
            'customerPhone',
            'eventDate',
            'eventTime',
            'deliveryAddress',
            'notes',
            'status',
            'totalPortions',
            'itemCount',
            'invoice',
            'createdAt',
            'updatedAt',
          ],
          additionalProperties: false,
        },
        OrderSummary: {
          oneOf: [
            { $ref: '#/components/schemas/OrderAdminSummary' },
            { $ref: '#/components/schemas/OrderStaffSummary' },
          ],
        },
        OrderAdminDetail: {
          type: 'object',
          description: 'Full order detail returned to ADMIN.',
          properties: {
            id: { type: 'string', example: 'ord_01' },
            orderNumber: { type: 'string', example: 'ORD-202612-A1B2' },
            customerId: { type: ['string', 'null'], example: null },
            customerName: { type: 'string', example: 'Ibu Rahmawati' },
            customerPhone: { type: ['string', 'null'], example: '081234567890' },
            eventDate: { type: 'string', format: 'date-time' },
            eventTime: {
              type: 'string',
              pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
              example: '17:00',
            },
            deliveryAddress: { type: 'string', example: 'Jl. Melati No. 12, Jakarta' },
            notes: { type: ['string', 'null'], example: 'Nasi box jangan pedas' },
            status: { $ref: '#/components/schemas/OrderStatus' },
            totalAmount: { type: 'integer', minimum: 0, example: 2500000 },
            totalPortions: { type: 'integer', minimum: 0, example: 100 },
            items: {
              type: 'array',
              items: { $ref: '#/components/schemas/OrderItemAdmin' },
            },
            invoice: {
              oneOf: [{ $ref: '#/components/schemas/OrderInvoiceAdmin' }, { type: 'null' }],
            },
            ingredients: {
              type: 'array',
              items: { $ref: '#/components/schemas/IngredientRequirement' },
            },
            recipeWarnings: {
              type: 'array',
              items: { $ref: '#/components/schemas/RecipeWarning' },
            },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
          required: [
            'id',
            'orderNumber',
            'customerId',
            'customerName',
            'customerPhone',
            'eventDate',
            'eventTime',
            'deliveryAddress',
            'notes',
            'status',
            'totalAmount',
            'totalPortions',
            'items',
            'invoice',
            'ingredients',
            'recipeWarnings',
            'createdAt',
            'updatedAt',
          ],
          additionalProperties: false,
        },
        OrderStaffDetail: {
          type: 'object',
          description: 'Operational order detail returned to STAFF without monetary figures.',
          properties: {
            id: { type: 'string', example: 'ord_01' },
            orderNumber: { type: 'string', example: 'ORD-202612-A1B2' },
            customerId: { type: ['string', 'null'], example: null },
            customerName: { type: 'string', example: 'Ibu Rahmawati' },
            customerPhone: { type: ['string', 'null'], example: '081234567890' },
            eventDate: { type: 'string', format: 'date-time' },
            eventTime: {
              type: 'string',
              pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
              example: '17:00',
            },
            deliveryAddress: { type: 'string', example: 'Jl. Melati No. 12, Jakarta' },
            notes: { type: ['string', 'null'], example: 'Nasi box jangan pedas' },
            status: { $ref: '#/components/schemas/OrderStatus' },
            totalPortions: { type: 'integer', minimum: 0, example: 100 },
            items: {
              type: 'array',
              items: { $ref: '#/components/schemas/OrderItemStaff' },
            },
            invoice: {
              oneOf: [{ $ref: '#/components/schemas/OrderInvoiceStaff' }, { type: 'null' }],
            },
            ingredients: {
              type: 'array',
              items: { $ref: '#/components/schemas/IngredientRequirement' },
            },
            recipeWarnings: {
              type: 'array',
              items: { $ref: '#/components/schemas/RecipeWarning' },
            },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
          required: [
            'id',
            'orderNumber',
            'customerId',
            'customerName',
            'customerPhone',
            'eventDate',
            'eventTime',
            'deliveryAddress',
            'notes',
            'status',
            'totalPortions',
            'items',
            'invoice',
            'ingredients',
            'recipeWarnings',
            'createdAt',
            'updatedAt',
          ],
          additionalProperties: false,
        },
        OrderDetail: {
          oneOf: [
            { $ref: '#/components/schemas/OrderAdminDetail' },
            { $ref: '#/components/schemas/OrderStaffDetail' },
          ],
        },
        OrderScheduleAdminItem: {
          type: 'object',
          description: 'Production schedule item projected for ADMIN.',
          properties: {
            id: { type: 'string', example: 'ord_01' },
            orderNumber: { type: 'string', example: 'ORD-202612-A1B2' },
            customerName: { type: 'string', example: 'Ibu Rahmawati' },
            customerPhone: { type: ['string', 'null'], example: '081234567890' },
            eventDate: { type: 'string', format: 'date-time' },
            eventTime: {
              type: 'string',
              pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
              example: '17:00',
            },
            deliveryAddress: { type: 'string', example: 'Jl. Melati No. 12, Jakarta' },
            notes: { type: ['string', 'null'], example: 'Nasi box jangan pedas' },
            status: { $ref: '#/components/schemas/OrderStatus' },
            totalAmount: { type: 'integer', minimum: 0, example: 2500000 },
            totalPortions: { type: 'integer', minimum: 0, example: 100 },
            items: {
              type: 'array',
              items: { $ref: '#/components/schemas/OrderItemAdmin' },
            },
            invoice: {
              oneOf: [{ $ref: '#/components/schemas/OrderInvoiceAdmin' }, { type: 'null' }],
            },
            ingredients: {
              type: 'array',
              items: { $ref: '#/components/schemas/IngredientRequirement' },
            },
            recipeWarnings: {
              type: 'array',
              items: { $ref: '#/components/schemas/RecipeWarning' },
            },
          },
          required: [
            'id',
            'orderNumber',
            'customerName',
            'customerPhone',
            'eventDate',
            'eventTime',
            'deliveryAddress',
            'notes',
            'status',
            'totalAmount',
            'totalPortions',
            'items',
            'invoice',
            'ingredients',
            'recipeWarnings',
          ],
          additionalProperties: false,
        },
        OrderScheduleStaffItem: {
          type: 'object',
          description: 'Production schedule item projected for STAFF without monetary figures.',
          properties: {
            id: { type: 'string', example: 'ord_01' },
            orderNumber: { type: 'string', example: 'ORD-202612-A1B2' },
            customerName: { type: 'string', example: 'Ibu Rahmawati' },
            customerPhone: { type: ['string', 'null'], example: '081234567890' },
            eventDate: { type: 'string', format: 'date-time' },
            eventTime: {
              type: 'string',
              pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
              example: '17:00',
            },
            deliveryAddress: { type: 'string', example: 'Jl. Melati No. 12, Jakarta' },
            notes: { type: ['string', 'null'], example: 'Nasi box jangan pedas' },
            status: { $ref: '#/components/schemas/OrderStatus' },
            totalPortions: { type: 'integer', minimum: 0, example: 100 },
            items: {
              type: 'array',
              items: { $ref: '#/components/schemas/OrderItemStaff' },
            },
            invoice: {
              oneOf: [{ $ref: '#/components/schemas/OrderInvoiceStaff' }, { type: 'null' }],
            },
            ingredients: {
              type: 'array',
              items: { $ref: '#/components/schemas/IngredientRequirement' },
            },
            recipeWarnings: {
              type: 'array',
              items: { $ref: '#/components/schemas/RecipeWarning' },
            },
          },
          required: [
            'id',
            'orderNumber',
            'customerName',
            'customerPhone',
            'eventDate',
            'eventTime',
            'deliveryAddress',
            'notes',
            'status',
            'totalPortions',
            'items',
            'invoice',
            'ingredients',
            'recipeWarnings',
          ],
          additionalProperties: false,
        },
        OrderScheduleItem: {
          oneOf: [
            { $ref: '#/components/schemas/OrderScheduleAdminItem' },
            { $ref: '#/components/schemas/OrderScheduleStaffItem' },
          ],
        },
        CreateOrderRequest: {
          type: 'object',
          description:
            'Payload to create a new catering order. Client-side pricing fields (unitPrice, subtotal, totalAmount) are forbidden.',
          properties: {
            customerId: {
              type: ['string', 'null'],
              minLength: 1,
              maxLength: 64,
              pattern: '^[a-zA-Z0-9_-]+$',
            },
            customerName: {
              type: 'string',
              minLength: 1,
              maxLength: 120,
              example: 'Ibu Rahmawati',
            },
            customerPhone: {
              type: ['string', 'null'],
              pattern: '^\\+?[0-9]{8,20}$',
              example: '081234567890',
            },
            eventDate: {
              type: 'string',
              format: 'date-time',
              example: '2026-12-15T10:00:00.000Z',
            },
            eventTime: {
              type: 'string',
              pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
              description:
                'Optional 24-hour WIB event time (HH:mm). Automatically derived from eventDate in Asia/Jakarta when omitted.',
              example: '17:00',
            },
            deliveryAddress: {
              type: 'string',
              minLength: 1,
              maxLength: 500,
              example: 'Jl. Melati No. 12, Jakarta',
            },
            notes: {
              type: ['string', 'null'],
              maxLength: 1000,
              example: 'Nasi box jangan pedas',
            },
            items: {
              type: 'array',
              minItems: 1,
              maxItems: 100,
              items: {
                $ref: '#/components/schemas/OrderItemInput',
              },
            },
          },
          required: ['customerName', 'eventDate', 'deliveryAddress', 'items'],
          additionalProperties: false,
        },
        UpdateOrderRequest: {
          type: 'object',
          description: 'Partial update payload for a DRAFT order without recorded payments.',
          minProperties: 1,
          properties: {
            customerId: {
              type: ['string', 'null'],
              minLength: 1,
              maxLength: 64,
              pattern: '^[a-zA-Z0-9_-]+$',
            },
            customerName: {
              type: 'string',
              minLength: 1,
              maxLength: 120,
            },
            customerPhone: {
              type: ['string', 'null'],
              pattern: '^\\+?[0-9]{8,20}$',
            },
            eventDate: {
              type: 'string',
              format: 'date-time',
            },
            eventTime: {
              type: 'string',
              pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
            },
            deliveryAddress: {
              type: 'string',
              minLength: 1,
              maxLength: 500,
            },
            notes: {
              type: ['string', 'null'],
              maxLength: 1000,
            },
            items: {
              type: 'array',
              minItems: 1,
              maxItems: 100,
              items: {
                $ref: '#/components/schemas/OrderItemInput',
              },
            },
          },
          additionalProperties: false,
        },
        UpdateOrderStatusRequest: {
          type: 'object',
          description: 'Payload to transition an order status along the operational state machine.',
          properties: {
            status: {
              $ref: '#/components/schemas/OrderStatus',
            },
            allowWithoutDp: {
              type: 'boolean',
              description:
                'ADMIN-only override flag to confirm a DRAFT order without any recorded DP when ORDERS_ALLOW_ADMIN_CONFIRM_WITHOUT_DP=true.',
            },
            reason: {
              type: 'string',
              minLength: 3,
              maxLength: 500,
              description:
                'Audit reason (mandatory when allowWithoutDp=true; optional when cancelling).',
            },
          },
          required: ['status'],
          additionalProperties: false,
        },
        OrderDetailResponse: {
          type: 'object',
          properties: {
            data: {
              $ref: '#/components/schemas/OrderDetail',
            },
            meta: {
              $ref: '#/components/schemas/ApiMeta',
            },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        ListOrdersResponse: {
          type: 'object',
          properties: {
            data: {
              type: 'array',
              items: {
                $ref: '#/components/schemas/OrderSummary',
              },
            },
            meta: {
              $ref: '#/components/schemas/ApiMeta',
            },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        OrderScheduleResponse: {
          type: 'object',
          properties: {
            data: {
              type: 'array',
              items: {
                $ref: '#/components/schemas/OrderScheduleItem',
              },
            },
            meta: {
              $ref: '#/components/schemas/ApiMeta',
            },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        ChatSourceItem: {
          type: 'object',
          properties: {
            source: { type: 'string', example: 'faq.md' },
            category: { type: 'string', example: 'faq' },
            version: { type: ['string', 'null'], example: '1.0' },
            validatedAt: { type: ['string', 'null'], example: '2026-11-24' },
            validationStatus: {
              type: ['string', 'null'],
              enum: ['verified', 'draft', null],
              example: 'verified',
            },
            chunkId: { type: ['string', 'null'], example: 'faq_order_01_c1' },
            referenceId: { type: ['string', 'null'], example: 'ORD-202611-0001' },
          },
          required: [
            'source',
            'category',
            'version',
            'validatedAt',
            'validationStatus',
            'chunkId',
            'referenceId',
          ],
          additionalProperties: false,
        },
        SendChatMessageRequest: {
          type: 'object',
          properties: {
            message: {
              type: 'string',
              minLength: 1,
              maxLength: 2000,
              example: 'Apa aturan minimal DP katering?',
            },
            sessionId: {
              type: 'string',
              minLength: 1,
              maxLength: 64,
              pattern: '^[A-Za-z0-9_-]+$',
              example: 'ses_01',
            },
          },
          required: ['message'],
          additionalProperties: false,
        },
        SendChatMessageData: {
          type: 'object',
          properties: {
            sessionId: { type: 'string', example: 'ses_01' },
            reply: { type: 'string' },
            isRelevant: { type: 'boolean' },
            toolsCalled: {
              type: 'array',
              items: { type: 'string' },
            },
            sources: {
              type: 'array',
              items: { $ref: '#/components/schemas/ChatSourceItem' },
            },
            isFallback: { type: 'boolean' },
            latencyMs: { type: 'integer', minimum: 0 },
            intent: { type: ['string', 'null'] },
            confidence: { type: ['number', 'null'] },
            agentId: { type: ['string', 'null'] },
            route: { type: ['string', 'null'] },
            status: { type: ['string', 'null'] },
            skillsUsed: { type: 'array', items: { type: 'string' } },
            needsClarification: { type: 'boolean' },
            pendingConfirmation: {
              oneOf: [
                { $ref: '#/components/schemas/ChatPendingConfirmationSummary' },
                { type: 'null' },
              ],
            },
          },
          required: [
            'sessionId',
            'reply',
            'isRelevant',
            'toolsCalled',
            'sources',
            'isFallback',
            'latencyMs',
          ],
          additionalProperties: false,
        },
        ChatPendingConfirmationSummary: {
          type: 'object',
          properties: {
            workflowType: { type: 'string', example: 'complaint_escalation' },
            category: { type: ['string', 'null'] },
            summary: { type: ['string', 'null'] },
            orderNumber: { type: ['string', 'null'] },
            expiresAt: { type: ['string', 'null'] },
          },
          required: ['workflowType'],
          additionalProperties: false,
        },
        SendExternalChatMessageRequest: {
          type: 'object',
          properties: {
            message: {
              type: 'string',
              minLength: 1,
              maxLength: 2000,
              example: 'Estimasi biaya 100 porsi nasi box berapa ya?',
            },
            sessionId: {
              type: 'string',
              minLength: 20,
              maxLength: 68,
              pattern: '^ext_[A-Za-z0-9_-]{16,64}$',
            },
            verification: {
              type: 'object',
              properties: {
                orderNumber: { type: 'string', minLength: 3, maxLength: 40 },
                phone: { type: 'string', minLength: 8, maxLength: 24 },
              },
              required: ['orderNumber', 'phone'],
              additionalProperties: false,
            },
          },
          required: ['message'],
          additionalProperties: false,
        },
        SendExternalChatMessageData: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            reply: { type: 'string' },
            status: { type: 'string' },
            needsClarification: { type: 'boolean' },
            pendingConfirmation: {
              oneOf: [
                { $ref: '#/components/schemas/ChatPendingConfirmationSummary' },
                { type: 'null' },
              ],
            },
            sources: {
              type: 'array',
              items: { $ref: '#/components/schemas/ChatSourceItem' },
            },
            isFallback: { type: 'boolean' },
            isCustomerVerified: { type: 'boolean' },
            verifiedOrderNumber: { type: ['string', 'null'] },
            verificationNote: { type: ['string', 'null'] },
          },
          required: [
            'sessionId',
            'reply',
            'status',
            'needsClarification',
            'pendingConfirmation',
            'sources',
            'isFallback',
            'isCustomerVerified',
            'verifiedOrderNumber',
          ],
          additionalProperties: false,
        },
        SendExternalChatMessageResponse: {
          type: 'object',
          properties: {
            data: { $ref: '#/components/schemas/SendExternalChatMessageData' },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        SendChatMessageResponse: {
          type: 'object',
          properties: {
            data: { $ref: '#/components/schemas/SendChatMessageData' },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        ChatSessionSummary: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: ['string', 'null'] },
            channel: { type: 'string', example: 'WEB' },
            messageCount: { type: 'integer', minimum: 0 },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
          required: ['id', 'title', 'channel', 'messageCount', 'createdAt', 'updatedAt'],
          additionalProperties: false,
        },
        ListChatSessionsResponse: {
          type: 'object',
          properties: {
            data: {
              type: 'array',
              items: { $ref: '#/components/schemas/ChatSessionSummary' },
            },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        ChatHistoryEntry: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            message: { type: 'string' },
            reply: { type: ['string', 'null'] },
            isRelevant: { type: ['boolean', 'null'] },
            toolsCalled: { type: 'array', items: { type: 'string' } },
            sources: { type: 'array', items: { $ref: '#/components/schemas/ChatSourceItem' } },
            isFallback: { type: 'boolean' },
            latencyMs: { type: ['integer', 'null'] },
            createdAt: { type: 'string', format: 'date-time' },
            intent: {
              type: ['string', 'null'],
              enum: [
                'product_inquiry',
                'transaction',
                'complaint',
                'business_operations',
                'other',
                'out_of_domain',
                null,
              ],
            },
            confidence: { type: ['number', 'null'] },
            agentId: {
              type: ['string', 'null'],
              enum: [
                'knowledge_agent',
                'transaction_agent',
                'complaint_agent',
                'operations_agent',
                null,
              ],
            },
            skillsUsed: { type: 'array', items: { type: 'string' } },
            pendingConfirmation: {
              oneOf: [
                { $ref: '#/components/schemas/ChatPendingConfirmationSummary' },
                { type: 'null' },
              ],
            },
          },
          required: [
            'id',
            'message',
            'reply',
            'isRelevant',
            'toolsCalled',
            'sources',
            'isFallback',
            'latencyMs',
            'createdAt',
          ],
          additionalProperties: false,
        },
        ListChatMessagesResponse: {
          type: 'object',
          properties: {
            data: {
              type: 'array',
              items: { $ref: '#/components/schemas/ChatHistoryEntry' },
            },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        AgentOrderItem: {
          type: 'object',
          properties: {
            menuName: { type: 'string' },
            portion: { type: 'integer', minimum: 1 },
            notes: { type: ['string', 'null'] },
            unitPrice: { type: 'integer', minimum: 0 },
            subtotal: { type: 'integer', minimum: 0 },
          },
          required: ['menuName', 'portion', 'notes'],
          additionalProperties: false,
        },
        AgentOrder: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            orderNumber: { type: 'string' },
            customerName: { type: 'string' },
            eventDate: { type: 'string', format: 'date' },
            eventTime: { type: 'string' },
            deliveryAddress: { type: 'string' },
            notes: { type: ['string', 'null'] },
            status: { $ref: '#/components/schemas/OrderStatus' },
            totalPortions: { type: 'integer', minimum: 0 },
            totalAmount: { type: 'integer', minimum: 0 },
            isSynthetic: { type: 'boolean' },
            items: { type: 'array', items: { $ref: '#/components/schemas/AgentOrderItem' } },
          },
          required: [
            'id',
            'orderNumber',
            'customerName',
            'eventDate',
            'eventTime',
            'deliveryAddress',
            'notes',
            'status',
            'totalPortions',
            'isSynthetic',
            'items',
          ],
          additionalProperties: false,
        },
        AgentOrdersResponse: {
          type: 'object',
          properties: {
            data: { type: 'array', items: { $ref: '#/components/schemas/AgentOrder' } },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        AgentScheduleItem: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            orderNumber: { type: 'string' },
            customerName: { type: 'string' },
            eventDate: { type: 'string', format: 'date' },
            eventTime: { type: 'string' },
            deliveryAddress: { type: 'string' },
            notes: { type: ['string', 'null'] },
            status: { $ref: '#/components/schemas/OrderStatus' },
            totalPortions: { type: 'integer', minimum: 0 },
            isSynthetic: { type: 'boolean' },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  menuName: { type: 'string' },
                  portion: { type: 'integer', minimum: 1 },
                  notes: { type: ['string', 'null'] },
                },
                required: ['menuName', 'portion', 'notes'],
                additionalProperties: false,
              },
            },
          },
          required: [
            'id',
            'orderNumber',
            'customerName',
            'eventDate',
            'eventTime',
            'deliveryAddress',
            'notes',
            'status',
            'totalPortions',
            'isSynthetic',
            'items',
          ],
          additionalProperties: false,
        },
        AgentScheduleResponse: {
          type: 'object',
          properties: {
            data: { type: 'array', items: { $ref: '#/components/schemas/AgentScheduleItem' } },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        AgentInvoicePayment: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            paymentType: { type: 'string', enum: ['DOWN_PAYMENT', 'FINAL_PAYMENT'] },
            amount: { type: 'integer', minimum: 0 },
            method: { type: 'string' },
            paidAt: { type: 'string', format: 'date-time' },
            notes: { type: ['string', 'null'] },
          },
          required: ['id', 'paymentType', 'amount', 'method', 'paidAt', 'notes'],
          additionalProperties: false,
        },
        AgentInvoice: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            invoiceNumber: { type: 'string' },
            orderId: { type: 'string' },
            orderNumber: { type: 'string' },
            customerName: { type: 'string' },
            eventDate: { type: 'string', format: 'date' },
            orderStatus: { $ref: '#/components/schemas/OrderStatus' },
            totalAmount: { type: 'integer', minimum: 0 },
            minDpPercentage: { type: 'number' },
            minDpAmount: { type: 'integer', minimum: 0 },
            paidAmount: { type: 'integer', minimum: 0 },
            remainingAmount: { type: 'integer', minimum: 0 },
            paymentStatus: { $ref: '#/components/schemas/PaymentStatus' },
            issuedAt: { type: 'string', format: 'date-time' },
            dueDate: { type: ['string', 'null'], format: 'date-time' },
            isSynthetic: { type: 'boolean' },
            payments: {
              type: 'array',
              items: { $ref: '#/components/schemas/AgentInvoicePayment' },
            },
          },
          required: [
            'id',
            'invoiceNumber',
            'orderId',
            'orderNumber',
            'customerName',
            'eventDate',
            'orderStatus',
            'totalAmount',
            'minDpPercentage',
            'minDpAmount',
            'paidAmount',
            'remainingAmount',
            'paymentStatus',
            'issuedAt',
            'dueDate',
            'isSynthetic',
            'payments',
          ],
          additionalProperties: false,
        },
        AgentInvoicesResponse: {
          type: 'object',
          properties: {
            data: { type: 'array', items: { $ref: '#/components/schemas/AgentInvoice' } },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        AgentIngredientCalculation: {
          type: 'object',
          properties: {
            menuId: { type: 'string' },
            menuName: { type: 'string' },
            category: { type: 'string' },
            portions: { type: 'integer', minimum: 1 },
            recipeConfirmedByPic: { type: 'boolean' },
            isSynthetic: { type: 'boolean' },
            ingredients: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  ingredientId: { type: 'string' },
                  name: { type: 'string' },
                  baseAmount: { type: 'number' },
                  baseUnit: { type: 'string' },
                  displayAmount: { type: 'number' },
                  displayUnit: { type: 'string' },
                },
                required: [
                  'ingredientId',
                  'name',
                  'baseAmount',
                  'baseUnit',
                  'displayAmount',
                  'displayUnit',
                ],
                additionalProperties: false,
              },
            },
            warnings: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  menuId: { type: 'string' },
                  menuName: { type: 'string' },
                  message: { type: 'string' },
                },
                required: ['menuId', 'menuName', 'message'],
                additionalProperties: false,
              },
            },
            summary: {
              type: 'object',
              properties: {
                totalPortions: { type: 'integer', minimum: 0 },
                uniqueIngredientsCount: { type: 'integer', minimum: 0 },
              },
              required: ['totalPortions', 'uniqueIngredientsCount'],
              additionalProperties: false,
            },
          },
          required: [
            'menuId',
            'menuName',
            'category',
            'portions',
            'recipeConfirmedByPic',
            'isSynthetic',
            'ingredients',
            'warnings',
            'summary',
          ],
          additionalProperties: false,
        },
        AgentIngredientsResponse: {
          type: 'object',
          properties: {
            data: {
              type: 'array',
              items: { $ref: '#/components/schemas/AgentIngredientCalculation' },
            },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        NotificationType: {
          type: 'string',
          enum: [
            'H_MINUS_1',
            'DP_REMINDER',
            'SHOPPING_LIST',
            'WEEKLY_FINANCE_SUMMARY',
            'COMPLAINT_ESCALATION',
            'GENERAL',
          ],
        },
        ScheduledReminderType: {
          type: 'string',
          enum: ['H_MINUS_1', 'DP_REMINDER', 'SHOPPING_LIST', 'WEEKLY_FINANCE_SUMMARY'],
        },
        NotificationChannel: {
          type: 'string',
          enum: ['IN_APP', 'WHATSAPP', 'EMAIL'],
        },
        NotificationStatus: {
          type: 'string',
          enum: ['PENDING', 'SENT', 'FAILED'],
        },
        ReminderLogItem: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            idempotencyKey: { type: 'string' },
            type: { $ref: '#/components/schemas/NotificationType' },
            channel: { $ref: '#/components/schemas/NotificationChannel' },
            recipient: { type: 'string' },
            title: { type: 'string' },
            message: { type: 'string' },
            status: { $ref: '#/components/schemas/NotificationStatus' },
            retryCount: { type: 'integer', minimum: 0 },
            lastError: { type: ['string', 'null'] },
            sentAt: { type: ['string', 'null'], format: 'date-time' },
            readAt: { type: ['string', 'null'], format: 'date-time' },
            isRead: { type: 'boolean' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
          required: [
            'id',
            'idempotencyKey',
            'type',
            'channel',
            'recipient',
            'title',
            'message',
            'status',
            'retryCount',
            'lastError',
            'sentAt',
            'readAt',
            'isRead',
            'createdAt',
            'updatedAt',
          ],
          additionalProperties: false,
        },
        ListRemindersResponse: {
          type: 'object',
          properties: {
            data: { type: 'array', items: { $ref: '#/components/schemas/ReminderLogItem' } },
            meta: { $ref: '#/components/schemas/PaginatedApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        ReminderItemResponse: {
          type: 'object',
          properties: {
            data: { $ref: '#/components/schemas/ReminderLogItem' },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        ProcessDueRemindersRequest: {
          type: 'object',
          properties: {
            referenceDate: {
              type: 'string',
              format: 'date',
              description: 'Optional WIB calendar date (YYYY-MM-DD) for deterministic processing.',
            },
            types: {
              type: 'array',
              minItems: 1,
              uniqueItems: true,
              items: { $ref: '#/components/schemas/ScheduledReminderType' },
            },
            channels: {
              type: 'array',
              minItems: 1,
              uniqueItems: true,
              items: { $ref: '#/components/schemas/NotificationChannel' },
            },
            retryFailedOnly: {
              type: 'boolean',
              description: 'When true, retries only existing FAILED NotificationLog entries.',
            },
            dryRun: {
              type: 'boolean',
              description: 'When true, calculates due counts without persisting or sending.',
            },
          },
          additionalProperties: false,
        },
        ProcessDueChannelCounts: {
          type: 'object',
          properties: {
            sent: { type: 'integer', minimum: 0 },
            retriedSent: { type: 'integer', minimum: 0 },
            failed: { type: 'integer', minimum: 0 },
            skippedAlreadySent: { type: 'integer', minimum: 0 },
            skippedMaxRetries: { type: 'integer', minimum: 0 },
            skippedUnconfigured: { type: 'integer', minimum: 0 },
          },
          required: [
            'sent',
            'retriedSent',
            'failed',
            'skippedAlreadySent',
            'skippedMaxRetries',
            'skippedUnconfigured',
          ],
          additionalProperties: false,
        },
        ProcessDueRemindersSummary: {
          type: 'object',
          properties: {
            referenceDate: { type: 'string', format: 'date' },
            dryRun: { type: 'boolean' },
            retryFailedOnly: { type: 'boolean' },
            emailConfigured: { type: 'boolean' },
            scanned: {
              type: 'object',
              properties: {
                hMinus1Orders: { type: 'integer', minimum: 0 },
                unpaidInvoices: { type: 'integer', minimum: 0 },
                shoppingListOrders: { type: 'integer', minimum: 0 },
                weeklyFinanceSummaries: { type: 'integer', minimum: 0 },
                retryableFailedLogs: { type: 'integer', minimum: 0 },
              },
              required: [
                'hMinus1Orders',
                'unpaidInvoices',
                'shoppingListOrders',
                'weeklyFinanceSummaries',
                'retryableFailedLogs',
              ],
              additionalProperties: false,
            },
            counts: {
              type: 'object',
              properties: {
                candidates: { type: 'integer', minimum: 0 },
                sent: { type: 'integer', minimum: 0 },
                retriedSent: { type: 'integer', minimum: 0 },
                failed: { type: 'integer', minimum: 0 },
                skippedAlreadySent: { type: 'integer', minimum: 0 },
                skippedMaxRetries: { type: 'integer', minimum: 0 },
                skippedUnconfigured: { type: 'integer', minimum: 0 },
              },
              required: [
                'candidates',
                'sent',
                'retriedSent',
                'failed',
                'skippedAlreadySent',
                'skippedMaxRetries',
                'skippedUnconfigured',
              ],
              additionalProperties: false,
            },
            byChannel: {
              type: 'object',
              properties: {
                IN_APP: { $ref: '#/components/schemas/ProcessDueChannelCounts' },
                WHATSAPP: { $ref: '#/components/schemas/ProcessDueChannelCounts' },
                EMAIL: { $ref: '#/components/schemas/ProcessDueChannelCounts' },
              },
              required: ['IN_APP', 'WHATSAPP', 'EMAIL'],
              additionalProperties: false,
            },
          },
          required: [
            'referenceDate',
            'dryRun',
            'retryFailedOnly',
            'emailConfigured',
            'scanned',
            'counts',
            'byChannel',
          ],
          additionalProperties: false,
        },
        ProcessDueRemindersResponse: {
          type: 'object',
          properties: {
            data: { $ref: '#/components/schemas/ProcessDueRemindersSummary' },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        PaymentType: {
          type: 'string',
          enum: ['DOWN_PAYMENT', 'FINAL_PAYMENT'],
        },
        InvoiceOrderItem: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            menuId: { type: ['string', 'null'] },
            menuName: { type: 'string' },
            unitPrice: { type: 'integer' },
            portion: { type: 'integer' },
            subtotal: { type: 'integer' },
            notes: { type: ['string', 'null'] },
          },
          required: ['id', 'menuId', 'menuName', 'unitPrice', 'portion', 'subtotal', 'notes'],
          additionalProperties: false,
        },
        PaymentRecord: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            invoiceId: { type: 'string' },
            paymentType: { $ref: '#/components/schemas/PaymentType' },
            amount: { type: 'integer' },
            method: { type: 'string', example: 'TRANSFER_BCA' },
            paidAt: { type: 'string', format: 'date-time' },
            notes: { type: ['string', 'null'] },
            receiptUrl: { type: ['string', 'null'] },
            createdAt: { type: 'string', format: 'date-time' },
          },
          required: [
            'id',
            'invoiceId',
            'paymentType',
            'amount',
            'method',
            'paidAt',
            'notes',
            'receiptUrl',
            'createdAt',
          ],
          additionalProperties: false,
        },
        InvoiceSummary: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            invoiceNumber: { type: 'string', example: 'INV-202612-0001' },
            orderId: { type: 'string' },
            orderNumber: { type: 'string', example: 'ORD-202612-0001' },
            orderStatus: { $ref: '#/components/schemas/OrderStatus' },
            customerName: { type: 'string' },
            customerPhone: { type: ['string', 'null'] },
            eventDate: { type: 'string', format: 'date-time' },
            eventTime: { type: 'string' },
            totalAmount: { type: 'integer' },
            minDpPercentage: { type: 'number', example: 0.6 },
            minDpAmount: { type: 'integer' },
            paidAmount: { type: 'integer' },
            totalDpPaid: { type: 'integer' },
            remainingBalance: { type: 'integer' },
            paymentStatus: { $ref: '#/components/schemas/PaymentStatus' },
            issuedAt: { type: 'string', format: 'date-time' },
            dueDate: { type: ['string', 'null'], format: 'date-time' },
            dpPaidAt: { type: ['string', 'null'], format: 'date-time' },
            paidOffAt: { type: ['string', 'null'], format: 'date-time' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
          required: [
            'id',
            'invoiceNumber',
            'orderId',
            'orderNumber',
            'orderStatus',
            'customerName',
            'customerPhone',
            'eventDate',
            'eventTime',
            'totalAmount',
            'minDpPercentage',
            'minDpAmount',
            'paidAmount',
            'totalDpPaid',
            'remainingBalance',
            'paymentStatus',
            'issuedAt',
            'dueDate',
            'dpPaidAt',
            'paidOffAt',
            'createdAt',
            'updatedAt',
          ],
          additionalProperties: false,
        },
        InvoiceDetail: {
          allOf: [
            { $ref: '#/components/schemas/InvoiceSummary' },
            {
              type: 'object',
              properties: {
                deliveryAddress: { type: 'string' },
                orderNotes: { type: ['string', 'null'] },
                items: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/InvoiceOrderItem' },
                },
                payments: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/PaymentRecord' },
                },
              },
              required: ['deliveryAddress', 'orderNotes', 'items', 'payments'],
            },
          ],
        },
        ListInvoicesResponse: {
          type: 'object',
          properties: {
            data: {
              type: 'array',
              items: { $ref: '#/components/schemas/InvoiceSummary' },
            },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        InvoiceDetailResponse: {
          type: 'object',
          properties: {
            data: { $ref: '#/components/schemas/InvoiceDetail' },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
        CreateInvoiceRequest: {
          type: 'object',
          properties: {
            orderId: { type: 'string', minLength: 1, maxLength: 128 },
            minDpPercentage: { type: 'number', exclusiveMinimum: 0, maximum: 1, example: 0.6 },
            dueDate: { type: ['string', 'null'], format: 'date-time' },
          },
          required: ['orderId'],
          additionalProperties: false,
        },
        CreatePaymentRequest: {
          type: 'object',
          properties: {
            invoiceId: { type: 'string', minLength: 1, maxLength: 128 },
            paymentType: { $ref: '#/components/schemas/PaymentType' },
            amount: { type: 'integer', minimum: 1, example: 1500000 },
            method: { type: 'string', minLength: 1, maxLength: 64, example: 'TRANSFER_BCA' },
            paidAt: { type: 'string', format: 'date-time' },
            notes: { type: ['string', 'null'], maxLength: 500 },
            receiptUrl: { type: ['string', 'null'], format: 'uri', maxLength: 500 },
            allowBelowMinDp: {
              type: 'boolean',
              deprecated: true,
              description: 'Accepted for older clients and ignored.',
            },
            overrideReason: {
              type: 'string',
              maxLength: 500,
              deprecated: true,
              description: 'Accepted for older clients and ignored.',
            },
          },
          required: ['invoiceId', 'paymentType', 'amount', 'method'],
          additionalProperties: false,
        },
        RecordPaymentResult: {
          type: 'object',
          properties: {
            paymentId: { type: 'string', example: 'pay_01' },
            invoiceId: { type: 'string', example: 'inv_01' },
            orderId: { type: 'string', example: 'ord_01' },
            orderStatus: { $ref: '#/components/schemas/OrderStatus' },
            paymentType: { $ref: '#/components/schemas/PaymentType' },
            amountPaid: { type: 'integer', example: 1500000 },
            totalPaid: { type: 'integer', example: 1500000 },
            remainingBalance: { type: 'integer', example: 1000000 },
            invoiceStatus: { $ref: '#/components/schemas/PaymentStatus' },
            dpPaidAt: { type: ['string', 'null'], format: 'date-time' },
            paidOffAt: { type: ['string', 'null'], format: 'date-time' },
            warning: { type: 'string' },
          },
          required: [
            'paymentId',
            'invoiceId',
            'orderId',
            'orderStatus',
            'paymentType',
            'amountPaid',
            'totalPaid',
            'remainingBalance',
            'invoiceStatus',
            'dpPaidAt',
            'paidOffAt',
          ],
          additionalProperties: false,
        },
        RecordPaymentResponse: {
          type: 'object',
          properties: {
            data: { $ref: '#/components/schemas/RecordPaymentResult' },
            meta: { $ref: '#/components/schemas/ApiMeta' },
          },
          required: ['data', 'meta'],
          additionalProperties: false,
        },
      },
      responses: {
        BadRequestProblem: {
          description: '400 Bad Request (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': {
              $ref: '#/components/headers/XRequestId',
            },
          },
          content: {
            'application/problem+json': {
              schema: {
                $ref: '#/components/schemas/ProblemDetails',
              },
              example: {
                type: 'about:blank',
                title: 'Bad Request',
                status: 400,
                detail: 'The request body contains malformed JSON.',
                instance: '/health',
                requestId: EXAMPLE_REQUEST_ID,
              },
            },
          },
        },
        UnauthorizedProblem: {
          description: '401 Unauthorized (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': {
              $ref: '#/components/headers/XRequestId',
            },
          },
          content: {
            'application/problem+json': {
              schema: {
                $ref: '#/components/schemas/ProblemDetails',
              },
              example: {
                type: 'about:blank',
                title: 'Unauthorized',
                status: 401,
                detail:
                  'Valid HTTP Basic authentication credentials are required to access API documentation.',
                instance: '/docs',
                requestId: EXAMPLE_REQUEST_ID,
              },
            },
          },
        },
        ForbiddenProblem: {
          description: '403 Forbidden (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': {
              $ref: '#/components/headers/XRequestId',
            },
          },
          content: {
            'application/problem+json': {
              schema: {
                $ref: '#/components/schemas/ProblemDetails',
              },
              example: {
                type: 'about:blank',
                title: 'Forbidden',
                status: 403,
                detail: 'You do not have permission to access this resource.',
                instance: '/health',
                requestId: EXAMPLE_REQUEST_ID,
              },
            },
          },
        },
        NotFoundProblem: {
          description: '404 Not Found (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': {
              $ref: '#/components/headers/XRequestId',
            },
          },
          content: {
            'application/problem+json': {
              schema: {
                $ref: '#/components/schemas/ProblemDetails',
              },
              example: {
                type: 'about:blank',
                title: 'Not Found',
                status: 404,
                detail: 'The requested resource was not found.',
                instance: '/health',
                requestId: EXAMPLE_REQUEST_ID,
              },
            },
          },
        },
        MethodNotAllowedProblem: {
          description: '405 Method Not Allowed (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': {
              $ref: '#/components/headers/XRequestId',
            },
          },
          content: {
            'application/problem+json': {
              schema: {
                $ref: '#/components/schemas/ProblemDetails',
              },
              example: {
                type: 'about:blank',
                title: 'Method Not Allowed',
                status: 405,
                detail: 'The HTTP method is not allowed for this resource.',
                instance: '/health',
                requestId: EXAMPLE_REQUEST_ID,
              },
            },
          },
        },
        ConflictProblem: {
          description: '409 Conflict (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': {
              $ref: '#/components/headers/XRequestId',
            },
          },
          content: {
            'application/problem+json': {
              schema: {
                $ref: '#/components/schemas/ProblemDetails',
              },
              example: {
                type: 'about:blank',
                title: 'Conflict',
                status: 409,
                detail: 'A user with this username already exists.',
                instance: '/api/v1/auth/users',
                requestId: EXAMPLE_REQUEST_ID,
              },
            },
          },
        },
        UnprocessableContentProblem: {
          description: '422 Unprocessable Content (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': {
              $ref: '#/components/headers/XRequestId',
            },
          },
          content: {
            'application/problem+json': {
              schema: {
                $ref: '#/components/schemas/ProblemDetails',
              },
              example: {
                type: 'about:blank',
                title: 'Unprocessable Content',
                status: 422,
                detail: 'Request validation failed.',
                instance: '/health',
                requestId: EXAMPLE_REQUEST_ID,
                errors: [{ path: 'page', code: 'invalid_value', message: 'Invalid value' }],
              },
            },
          },
        },
        InternalServerErrorProblem: {
          description: '500 Internal Server Error (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': {
              $ref: '#/components/headers/XRequestId',
            },
          },
          content: {
            'application/problem+json': {
              schema: {
                $ref: '#/components/schemas/ProblemDetails',
              },
              example: {
                type: 'about:blank',
                title: 'Internal Server Error',
                status: 500,
                detail: 'An unexpected error occurred.',
                instance: '/health',
                requestId: EXAMPLE_REQUEST_ID,
              },
            },
          },
        },
        TooManyRequestsProblem: {
          description: '429 Too Many Requests (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
          },
          content: {
            'application/problem+json': {
              schema: { $ref: '#/components/schemas/ProblemDetails' },
              example: {
                type: 'about:blank',
                title: 'Too Many Requests',
                status: 429,
                detail: 'Too many requests or upstream quota exceeded. Please try again shortly.',
                instance: '/api/v1/chat/messages',
                requestId: EXAMPLE_REQUEST_ID,
              },
            },
          },
        },
        BadGatewayProblem: {
          description: '502 Bad Gateway (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
          },
          content: {
            'application/problem+json': {
              schema: { $ref: '#/components/schemas/ProblemDetails' },
              example: {
                type: 'about:blank',
                title: 'Bad Gateway',
                status: 502,
                detail: 'AI service returned an unexpected upstream response.',
                instance: '/api/v1/chat/messages',
                requestId: EXAMPLE_REQUEST_ID,
              },
            },
          },
        },
        ServiceUnavailableProblem: {
          description: '503 Service Unavailable (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': {
              $ref: '#/components/headers/XRequestId',
            },
          },
          content: {
            'application/problem+json': {
              schema: {
                $ref: '#/components/schemas/ProblemDetails',
              },
              example: {
                type: 'about:blank',
                title: 'Service Unavailable',
                status: 503,
                detail: 'Upstream service or integration is currently unavailable.',
                instance: '/api/v1/chat/messages',
                requestId: EXAMPLE_REQUEST_ID,
              },
            },
          },
        },
        GatewayTimeoutProblem: {
          description: '504 Gateway Timeout (RFC 9457 Problem Details)',
          headers: {
            'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
          },
          content: {
            'application/problem+json': {
              schema: { $ref: '#/components/schemas/ProblemDetails' },
              example: {
                type: 'about:blank',
                title: 'Gateway Timeout',
                status: 504,
                detail: 'AI service request timed out.',
                instance: '/api/v1/chat/messages',
                requestId: EXAMPLE_REQUEST_ID,
              },
            },
          },
        },
      },
    },
  };
}

export function buildScalarConfiguration(): Record<string, unknown> {
  return {
    url: '/api/openapi',
    cdn: SCALAR_CDN_URL,
    bundle: false,
    pageTitle: 'Smart Catering API Reference',
    agent: {
      disabled: true,
      hideAddApi: true,
    },
    mcp: {
      disabled: true,
    },
    telemetry: false,
    persistAuth: false,
    proxyUrl: '',
    withDefaultFonts: false,
    showDeveloperTools: 'never',
    hideClientButton: true,
  };
}

export function renderScalarDocsHtml(config = buildScalarConfiguration()): string {
  const jsonConfig = JSON.stringify(config);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Smart Catering API Reference</title>
  </head>
  <body>
    <div id="app"></div>
    <script src="${SCALAR_CDN_URL}"></script>
    <script>
      Scalar.createApiReference('#app', ${jsonConfig});
    </script>
  </body>
</html>`;
}
