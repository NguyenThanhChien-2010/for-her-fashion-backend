# For Her Fashion

Monorepo của hệ thống For Her Fashion, gồm backend NestJS, khu vực frontend và tài liệu dùng chung.

## Cấu trúc

```text
.
├── .github/workflows/  GitHub Actions dùng chung
├── backend/            NestJS API, Prisma, test và script backend
├── frontend/           Khu vực dành cho mã frontend
├── docs/               Tài liệu và OpenAPI contract dùng chung
└── docker-compose.yml  Hạ tầng phát triển local
```

## Chạy backend local

Khởi động MySQL từ repository root:

```bash
docker compose up -d mysql
```

Sau đó chạy backend:

```bash
cd backend
npm ci
npm run prisma:generate
npm run prisma:migrate:deploy
npm run start:dev
```

Swagger UI: `http://localhost:3000/docs`.

Xem hướng dẫn chi tiết tại [backend/README.md](backend/README.md).

## Chạy toàn bộ bằng Docker Compose

Tạo `backend/.env` từ `backend/.env.example`, sau đó chạy tại repository root:

```bash
docker compose up --build
```

Không commit `backend/.env` hoặc thông tin bí mật lên Git.
