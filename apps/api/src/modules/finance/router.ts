import { Router, type RequestHandler } from 'express';
import { createMethodNotAllowedError } from '../../lib/errors.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { REQUEST_ID_HEADER, resolveRequestContext } from '../../lib/request-context.js';
import { sendCreated, sendPaginated, sendSuccess } from '../../lib/responses.js';
import {
  getValidatedBody,
  getValidatedParams,
  getValidatedQuery,
  validateBody,
  validateParams,
  validateQueryMiddleware,
} from '../../lib/validation.js';
import { createRequireAuth, requireAdmin, type AuthService } from '../auth/index.js';
import {
  createInvoiceBodySchema,
  createPaymentBodySchema,
  invoiceIdParamsSchema,
  listInvoicesQuerySchema,
  type InvoiceIdParamsInput,
  type ListInvoicesQueryInput,
} from './schemas.js';
import type { FinanceService } from './service.js';
import type { CreateInvoiceInput, CreatePaymentInput } from './types.js';

function parseDateFilter(raw: string | undefined, endOfDay: boolean): Date | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);
  }
  return new Date(raw);
}

export function createFinanceRouter(
  financeService: FinanceService,
  authService: AuthService,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const requireAdminRole = requireAdmin();

  const handleListInvoices: RequestHandler = async (req, res) => {
    const pagination = parsePaginationQuery(req);
    const query = getValidatedQuery<ListInvoicesQueryInput>(req);
    const result = await financeService.listInvoices(pagination, {
      paymentStatus: query.paymentStatus,
      dateFrom: parseDateFilter(query.dateFrom, false),
      dateTo: parseDateFilter(query.dateTo, true),
    });
    sendPaginated(res, result.items, result.pagination);
  };

  const handleGetInvoiceById: RequestHandler = async (req, res) => {
    const params = getValidatedParams<InvoiceIdParamsInput>(req);
    const invoice = await financeService.getInvoiceById(params.id);
    sendSuccess(res, invoice);
  };

  const handleGetInvoicePdf: RequestHandler = async (req, res) => {
    const params = getValidatedParams<InvoiceIdParamsInput>(req);
    const pdf = await financeService.generateInvoicePdf(params.id);
    const context = resolveRequestContext(req);

    res.status(200);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${pdf.filename}"`);
    res.setHeader('Content-Length', String(pdf.buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(REQUEST_ID_HEADER, context.requestId);

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    res.send(pdf.buffer);
  };

  router
    .route('/invoices')
    .get(
      requireAuth,
      requireAdminRole,
      validateQueryMiddleware(listInvoicesQuerySchema),
      handleListInvoices,
    )
    .head(
      requireAuth,
      requireAdminRole,
      validateQueryMiddleware(listInvoicesQuerySchema),
      handleListInvoices,
    )
    .post(
      requireAuth,
      requireAdminRole,
      validateBody(createInvoiceBodySchema),
      async (req, res) => {
        const payload = getValidatedBody<CreateInvoiceInput>(req);
        const result = await financeService.createInvoice(payload);
        if (result.created) {
          sendCreated(res, result.invoice, {
            location: `/api/v1/finance/invoices/${result.invoice.id}`,
          });
          return;
        }
        sendSuccess(res, result.invoice);
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD', 'POST']));
    });

  router
    .route('/invoices/:id')
    .get(requireAuth, requireAdminRole, validateParams(invoiceIdParamsSchema), handleGetInvoiceById)
    .head(
      requireAuth,
      requireAdminRole,
      validateParams(invoiceIdParamsSchema),
      handleGetInvoiceById,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD']));
    });

  router
    .route('/invoices/:id/pdf')
    .get(requireAuth, requireAdminRole, validateParams(invoiceIdParamsSchema), handleGetInvoicePdf)
    .head(requireAuth, requireAdminRole, validateParams(invoiceIdParamsSchema), handleGetInvoicePdf)
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD']));
    });

  router
    .route('/payments')
    .post(
      requireAuth,
      requireAdminRole,
      validateBody(createPaymentBodySchema),
      async (req, res) => {
        const payload = getValidatedBody<CreatePaymentInput>(req);
        const result = await financeService.recordPayment(payload);
        sendCreated(res, result);
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['POST']));
    });

  return router;
}
