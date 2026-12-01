# For Her Fashion Backend

Backend dùng NestJS và TypeScript, tổ chức theo hướng Modular Monolith. Prisma quản lý schema và migration MySQL. Repository có khung JWT, Swagger/OpenAPI contract và cấu hình Docker cho phát triển local.

## Yêu cầu

- Node.js 24.x và npm 11.x.
- Docker Desktop hoặc Docker Engine với Docker Compose.

## Cấu hình và chạy local

### 1. Tạo file môi trường

Chỉ sao chép mẫu khi chưa có `.env`:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Trên macOS/Linux:

```bash
test -f .env || cp .env.example .env
```

Mở `.env` và đặt `MYSQL_PASSWORD`. Dùng cùng giá trị đó trong `DATABASE_URL`. Mẫu mặc định kết nối database local qua `localhost:3307`; `.env` không được commit lên Git.

### 2. Khởi động MySQL và tạo các bảng

```bash
docker compose up -d mysql
npm ci
npm run prisma:validate
npm run prisma:generate
npm run prisma:migrate:deploy
```

Docker Compose tự tạo database `for_her_fashion_dev` trên MySQL 8. Cổng host là `3307`, cổng trong container là `3306`. Migration đã commit tạo các bảng theo schema thống nhất tại `prisma/schema.prisma`; không cần tạo database hoặc bảng thủ công trong MySQL Workbench.

Sau đó chạy API:

```bash
npm run start:dev
```

### 3. Kết nối bằng MySQL Workbench (tùy chọn)

Tạo connection với host `127.0.0.1`, port `3307`, user `app_user`, password lấy từ `MYSQL_PASSWORD` trong `.env`, và schema mặc định `for_her_fashion_dev`. Workbench chỉ dùng để xem hoặc thao tác database local.

## API và tài liệu

- Swagger UI: `http://localhost:3000/docs`
- OpenAPI contract: [`docs/for-her-fashion-openapi.yaml`](docs/for-her-fashion-openapi.yaml)

Swagger UI phục vụ contract API đã thống nhất (`docs/for-her-fashion-openapi.yaml`, 102 path của 14 module). M01 và Shared đã được triển khai thật; các path còn lại là đặc tả cho module tương ứng và sẽ trả 404 cho tới khi module đó được merge.

## Gửi email xác thực qua SMTP

Hosting cung cấp `smtp.example.com:587` với STARTTLS. `.env.example` có các biến SMTP minh họa; điền mật khẩu hộp thư vào `SMTP_PASSWORD` trong `.env`. Cấu hình từ chối chứng chỉ TLS không hợp lệ và không có tùy chọn tắt kiểm tra chứng chỉ.

Luồng tạo tài khoản nội bộ gửi liên kết tới `${FRONTEND_URL}/set-password#token=...` (mặc định `http://localhost:3001`). Frontend đọc token từ URL fragment rồi gửi `POST /api/v1/auth/internal-accounts/accept-invitation` với token, mật khẩu và xác nhận mật khẩu. Liên kết có hạn 24 giờ; quản trị viên có thể gửi lại qua API resend trong Swagger.

Kiểm tra DNS, kết nối, STARTTLS, chứng chỉ và xác thực trước khi thử đăng ký:

```bash
npm run smtp:verify
```
## Prisma schema và migration

`prisma/schema.prisma` là schema thống nhất của nhóm. Khi schema thay đổi, tạo migration mới trên database phát triển:

```bash
npm run prisma:migrate:dev -- --name <ten-migration>
npm run prisma:generate
```

```bash
npx prisma migrate reset
```

## Kiểm tra

```bash
npm run prisma:validate
npm run prisma:generate
npm run lint -- --no-fix
npm run build
npm test -- --runInBand
npm run test:e2e
```


## Kiến trúc M01 & hạ tầng dùng chung

```
src/
├─ common/
│  ├─ config/        Joi schema fail-fast cho biến môi trường
│  ├─ decorators/    @Public(), @Roles(), @CurrentUser(), @IdempotencyKey()
│  ├─ errors/        ErrorCode/ErrorMessage + validationExceptionFactory
│  ├─ filters/       AllExceptionsFilter → { error, traceId }
│  ├─ guards/        JwtAuthGuard (global), RolesGuard (global)
│  ├─ interceptors/  TransformResponseInterceptor → { data, traceId }
│  ├─ services/      FileUploadService (magic byte), IdempotencyService
│  └─ swagger/       Tag M01..M14 + Shared, scheme BearerAuth
├─ modules/auth/     AuthController, MeController, AdminAuthController, AdminAccountsController
└─ modules/uploads/  UploadsController (tag Shared)
```

Quy ước bắt buộc khi thêm module mới:

- Controller trả dữ liệu thô; envelope `{ data, traceId }` do interceptor lo.
- Ném lỗi qua `apiErrorPayload(code, message, details)` để client nhận đúng `error.code`.
- Route mặc định cần JWT; chỉ thêm `@Public()` cho endpoint thật sự công khai.
- API tài nguyên thuộc người dùng phải lấy owner ID từ `@CurrentUser()` và đưa điều kiện owner vào truy vấn đọc/cập nhật/xóa; không tin `userId`/`ownerId` do request gửi. Truy cập chéo tài khoản chỉ được mở qua endpoint có role policy rõ ràng.
- Thao tác ghi của module khác dùng `IdempotencyService.execute(...)` với header `Idempotency-Key`.

Test kiểm tra contract OpenAPI được parse và có version/path hợp lệ. Tích hợp MoMo/KiotViet chưa có; test các tích hợp này bằng mock và không dùng credentials thật.

## GitHub Actions CI

CI chạy khi tạo/cập nhật Pull Request vào `main` và khi push lên `main`. Workflow dùng Node.js 24, `npm ci`, MySQL 8 tạm, validate/generate Prisma, áp dụng migration trên database CI sạch, lint chỉ kiểm tra (`--no-fix`), build, unit test và HTTP E2E. E2E stub Prisma nên không gọi database; bước migration riêng xác minh schema/migration trên MySQL CI. CI dùng `DATABASE_URL` riêng, không đọc `.env` local.

Trong GitHub, mở **Checks** ở PR hoặc commit rồi chọn **Details** để xem log. Khi `Application checks` thành công, các bước kiểm tra ứng dụng trong workflow đã chạy qua.
