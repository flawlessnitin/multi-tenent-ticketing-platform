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

- Next.js Route Handlers
- Auth.js
- Prisma ORM
- PostgreSQL
- Redis

### Infrastructure

- Docker
- Docker Compose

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

Create a `.env` file.

```env
DATABASE_URL=

AUTH_SECRET=

AUTH_URL=http://localhost:3000
```

### Start Infrastructure

```bash
docker compose up -d
```

### Run Migrations

```bash
pnpm prisma migrate dev
```

### Seed Database

```bash
pnpm tsx prisma/seed.ts
```

### Start Development Server

```bash
pnpm dev
```

---

## Project Structure

```
app/
lib/
modules/
prisma/
public/
```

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
