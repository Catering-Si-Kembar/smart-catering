import Joi from 'joi';
import { paginationQueryKeys } from '../../lib/pagination-schema.js';

export const MAX_CHAT_MESSAGE_LENGTH = 2000;

const NON_BLANK_PATTERN = /\S/;
const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

export type SendChatMessageInput = Readonly<{
  message: string;
  sessionId?: string | undefined;
}>;

export const sendChatMessageBodySchema: Joi.Schema<SendChatMessageInput> =
  Joi.object<SendChatMessageInput>({
    message: Joi.string().min(1).max(MAX_CHAT_MESSAGE_LENGTH).pattern(NON_BLANK_PATTERN).required(),
    sessionId: Joi.string().min(1).max(64).pattern(ID_PATTERN).optional(),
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
