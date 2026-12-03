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
        'REST API v1 contract for @smart-catering/api. Provides public liveness (/health, /api/v1/health), authentication and RBAC user management (/api/v1/auth/*), Joi request validation, X-Internal-Token service protection, reusable RFC 9457 Problem Details error components, pagination metadata schemas, and environment-gated OpenAPI 3.1.0 / Scalar documentation.',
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
        name: 'Finance',
        description:
          'ADMIN-only financial management: digital invoices, 60% DP validation, final payments, transactional order confirmation, and server-side PDF invoice generation (FS-06).',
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
      '/api/v1/integrations/whatsapp/webhook': {
        post: {
          operationId: 'receiveWhatsappWahaWebhook',
          summary: 'Receive inbound WhatsApp message webhook from WAHA',
          description:
            'Authenticates WAHA webhook requests via X-WAHA-Token, enforces strict staff whitelist & RBAC role mapping, deduplicates by payload.id, forwards relevant messages to Agentic RAG (/api/v1/rag/chat), logs ChatLog (channel=WHATSAPP), and replies via WAHA with graceful fallback.',
          tags: ['Integrations'],
          security: [{ WahaTokenAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['event', 'payload'],
                  properties: {
                    event: { type: 'string', example: 'message' },
                    session: { type: 'string', example: 'default' },
                    payload: {
                      type: 'object',
                      required: ['id', 'from'],
                      properties: {
                        id: { type: 'string', example: 'true_6281200000001@c.us_ABC123' },
                        from: { type: 'string', example: '6281200000001@c.us' },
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
      '/api/v1/finance/payments': {
        post: {
          operationId: 'recordFinancePayment',
          summary: 'Record DP or final payment and synchronize Invoice & Order status (ADMIN only)',
          description:
            'Records a manual DP (default min 60% configurable) or final payment, atomically updates Invoice (UNPAID -> PARTIALLY_PAID -> PAID), and confirms DRAFT orders when DP is satisfied.',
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
        },
        PaymentStatus: {
          type: 'string',
          enum: ['UNPAID', 'PARTIALLY_PAID', 'PAID'],
        },
        PaymentType: {
          type: 'string',
          enum: ['DOWN_PAYMENT', 'FINAL_PAYMENT'],
        },
        InvoiceOrderItem: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            menuId: { type: 'string' },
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
            allowBelowMinDp: { type: 'boolean' },
            overrideReason: { type: 'string', minLength: 3, maxLength: 500 },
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
            dpOverrideApplied: { type: 'boolean' },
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
                detail:
                  'WhatsApp WAHA session is currently disconnected or unreachable. Fallback In-App and Email channels remain active.',
                instance: '/api/v1/integrations/whatsapp/status',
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
