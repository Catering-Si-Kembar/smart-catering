# Modul `auth`

Batas modul untuk autentikasi, manajemen sesi, dan kontrol akses peran (role-based access control) pada API Smart Catering.

**Status FS-03:** Diimplementasikan di `apps/api/src/modules/auth/` dan dipasang di `/api/v1/auth` (`POST /login`, `POST /logout`, `GET /me`, `POST /users`, `GET /users`), lengkap dengan middleware RBAC (`ADMIN` / `STAFF`), validasi Joi, dan proteksi internal `X-Internal-Token`.
