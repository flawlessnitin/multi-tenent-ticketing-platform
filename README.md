# 🎟️ Multi-Tenant Ticketing Platform

A modern, production-oriented event ticketing platform built with **Next.js**, **Prisma**, and **PostgreSQL**.

The goal of this project is to build a scalable ticketing system that supports multiple organizers, secure authentication, online payments, QR-based ticket validation, and a clean multi-tenant architecture.

> **Status:** 🚧 Active Development

---

## Features

### Authentication

- Credentials Authentication
- OAuth Providers (Google, GitHub)
- Auth.js + Prisma Adapter
- Role-Based Authorization
- Session Management

### Event Management

- Create and manage events
- Ticket types
- Capacity management
- Sales windows
- Event publishing workflow

### Ticketing

- QR Code Tickets
- Ticket ownership
- Check-in validation
- Ticket lifecycle management

### Payments

- Razorpay integration
- Payment tracking
- Order management
- Payment verification

### Future Scope

- Email verification
- Password reset
- WebAuthn / Passkeys
- Coupons & Discounts
- Analytics Dashboard
- Organizer Dashboard
- Waitlist
- Refund Management

---

## Tech Stack

### Frontend

- Next.js 16
- React 19
- TypeScript
- Tailwind CSS

### Backend

- Fastify 5
- DB-backed sessions (argon2)
- Prisma ORM
- PostgreSQL
- Redis

### Infrastructure

- Docker
- Docker Compose
- pnpm workspaces

---

## Database

The project currently contains models for:

- User
- Account
- Session
- VerificationToken
- Authenticator
- Event
- TicketType
- Order
- OrderItem
- Ticket
- Payment

---

## Getting Started

### Clone

```bash
git clone <repository-url>
cd multi-tenent-ticketing-platform
```

### Install

```bash
pnpm install
```

### Environment

```bash
cp .env.example .env
```

Then fill in `DATABASE_URL` and generate a `SESSION_SECRET`:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

### Start Infrastructure

```bash
docker compose up -d
```

### Generate the Prisma client, migrate, seed

```bash
pnpm db:generate
pnpm db:migrate
pnpm db:seed
```

### Start both dev servers

```bash
pnpm dev
```

Next on http://localhost:3000, Fastify on http://localhost:4000.

### Other commands

```bash
pnpm build                        # build every package
pnpm typecheck                    # REQUIRED - next build does not typecheck
pnpm lint                         # oxlint across the workspace
pnpm --filter @ticketing/api dev  # one package only
```

### Verify auth end to end

```bash
node scripts/verify-auth.mjs
```

---

## Project Structure

```
apps/
  web/        Next.js 16 frontend            :3000
  api/        Fastify backend                :4000
packages/
  common/     shared zod contracts and DTOs
  db/         Prisma schema, migrations, client
  config/     shared tsconfig and lint bases
```

`apps/web` talks to `apps/api` over HTTP and has no database access.

---

## Development Roadmap

- [x] Project setup
- [x] Docker infrastructure
- [x] Prisma schema
- [x] Database migrations
- [x] Seed data
- [x] Environment validation

### In Progress

- [ ] Authentication
- [ ] Login
- [ ] Registration
- [ ] Protected routes

### Upcoming

- [ ] Event CRUD
- [ ] Ticket purchasing
- [ ] Razorpay integration
- [ ] QR generation
- [ ] Ticket check-in
- [ ] Organizer dashboard
- [ ] Customer dashboard

---

## Design Goals

- Production-ready architecture
- Clean project structure
- Strong type safety
- Scalable database design
- Multi-tenant friendly
- Security-first implementation

---

## License

MIT
