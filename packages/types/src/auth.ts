export type UserRole = 'ADMIN' | 'STAFF';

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

export type LoginRequest = Readonly<{
  username: string;
  password: string;
}>;

export type BffAuthSession = Readonly<{
  tokenType: 'Bearer';
  expiresIn: number;
  expiresAt: string;
  user: PublicUser;
}>;

export type LogoutData = Readonly<{
  loggedOut: boolean;
}>;

export type CreateUserRequest = Readonly<{
  username: string;
  password: string;
  name: string;
  role?: UserRole;
  whatsappNumber?: string | null;
  isActive?: boolean;
}>;

export type UpdateUserRequest = Readonly<{
  name?: string;
  role?: UserRole;
  whatsappNumber?: string | null;
  isActive?: boolean;
}>;

export type ListUsersQuery = Readonly<{
  page?: number;
  limit?: number;
  role?: UserRole;
  isActive?: boolean;
  hasWhatsapp?: boolean;
  search?: string;
}>;
