export type UserRole = 'ADMIN' | 'STAFF';

export const USER_ROLES: readonly UserRole[] = Object.freeze(['ADMIN', 'STAFF']);

export type PublicUser = Readonly<{
  id: string;
  username: string;
  name: string;
  role: UserRole;
  whatsappNumber: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}>;

export type UserRecord = Readonly<{
  id: string;
  username: string;
  passwordHash: string;
  name: string;
  role: UserRole;
  whatsappNumber: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

export type AuthTokenPayload = Readonly<{
  sub: string;
  username: string;
  role: UserRole;
  jti: string;
  iat: number;
  exp: number;
}>;

export type AuthSession = Readonly<{
  token: string;
  tokenType: 'Bearer';
  expiresIn: number;
  expiresAt: string;
  user: PublicUser;
}>;

export type LoginInput = Readonly<{
  username: string;
  password: string;
}>;

export type CreateUserInput = Readonly<{
  username: string;
  password: string;
  name: string;
  role?: UserRole | undefined;
  whatsappNumber?: string | null | undefined;
  isActive?: boolean | undefined;
}>;

export type CreateUserRecordInput = Readonly<{
  username: string;
  passwordHash: string;
  name: string;
  role: UserRole;
  whatsappNumber: string | null;
  isActive: boolean;
}>;

export type UpdateUserInput = Readonly<{
  name?: string | undefined;
  role?: UserRole | undefined;
  whatsappNumber?: string | null | undefined;
  isActive?: boolean | undefined;
}>;

export type UpdateUserRecordInput = Readonly<{
  name?: string | undefined;
  role?: UserRole | undefined;
  whatsappNumber?: string | null | undefined;
  isActive?: boolean | undefined;
}>;

export type ListUsersFilters = Readonly<{
  role?: UserRole | undefined;
  isActive?: boolean | undefined;
  hasWhatsapp?: boolean | undefined;
  search?: string | undefined;
}>;

export type ListUsersRepoQuery = Readonly<{
  offset: number;
  limit: number;
  role?: UserRole | undefined;
  isActive?: boolean | undefined;
  hasWhatsapp?: boolean | undefined;
  search?: string | undefined;
}>;

export interface AuthRepository {
  findByUsername(username: string): Promise<UserRecord | null>;
  findById(id: string): Promise<UserRecord | null>;
  findByWhatsappVariants(
    variants: readonly string[],
    excludeUserId?: string,
  ): Promise<UserRecord | null>;
  countActiveAdmins(): Promise<number>;
  createUser(input: CreateUserRecordInput): Promise<UserRecord>;
  updateUser(id: string, input: UpdateUserRecordInput): Promise<UserRecord | null>;
  listUsers(
    query: ListUsersRepoQuery,
  ): Promise<Readonly<{ items: readonly UserRecord[]; total: number }>>;
}

export interface TokenRevocationStore {
  revoke(jti: string, expiresAtMs: number): void;
  isRevoked(jti: string): boolean;
}

export type AuthContext = Readonly<{
  user: PublicUser;
  token: AuthTokenPayload;
}>;
