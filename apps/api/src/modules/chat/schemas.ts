import Joi from 'joi';
import { paginationQueryKeys } from '../../lib/pagination-schema.js';

export const MAX_CHAT_MESSAGE_LENGTH = 2000;

const NON_BLANK_PATTERN = /\S/;
const ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const EXTERNAL_SESSION_ID_PATTERN = /^ext_[A-Za-z0-9_-]{16,64}$/;
const ORDER_NUMBER_PATTERN = /^[A-Za-z0-9_-]{3,40}$/;
const PHONE_PATTERN = /^[0-9+\-\s()]{8,24}$/;

export type SendChatMessageInput = Readonly<{
  message: string;
  sessionId?: string | undefined;
}>;

export const sendChatMessageBodySchema: Joi.Schema<SendChatMessageInput> =
  Joi.object<SendChatMessageInput>({
    message: Joi.string().min(1).max(MAX_CHAT_MESSAGE_LENGTH).pattern(NON_BLANK_PATTERN).required(),
    sessionId: Joi.string().min(1).max(64).pattern(ID_PATTERN).optional(),
  }).strict();

export type ExternalVerificationInput = Readonly<{
  orderNumber: string;
  phone: string;
}>;

export type SendExternalChatMessageInput = Readonly<{
  message: string;
  sessionId?: string | undefined;
  verification?: ExternalVerificationInput | undefined;
}>;

export const sendExternalChatMessageBodySchema: Joi.Schema<SendExternalChatMessageInput> =
  Joi.object<SendExternalChatMessageInput>({
    message: Joi.string().min(1).max(MAX_CHAT_MESSAGE_LENGTH).pattern(NON_BLANK_PATTERN).required(),
    sessionId: Joi.string().min(20).max(68).pattern(EXTERNAL_SESSION_ID_PATTERN).optional(),
    verification: Joi.object<ExternalVerificationInput>({
      orderNumber: Joi.string().trim().pattern(ORDER_NUMBER_PATTERN).required(),
      phone: Joi.string().trim().pattern(PHONE_PATTERN).required(),
    })
      .strict()
      .optional(),
  }).strict();

export type ChatSessionParams = Readonly<{ sessionId: string }>;

export const chatSessionParamsSchema: Joi.Schema<ChatSessionParams> = Joi.object<ChatSessionParams>(
  {
    sessionId: Joi.string().min(1).max(64).pattern(ID_PATTERN).required(),
  },
).strict();

export type ChatPaginationQueryInput = Readonly<{
  page?: string | undefined;
  limit?: string | undefined;
}>;

export const chatPaginationQuerySchema: Joi.Schema<ChatPaginationQueryInput> =
  Joi.object<ChatPaginationQueryInput>({
    ...paginationQueryKeys,
  }).strict();
