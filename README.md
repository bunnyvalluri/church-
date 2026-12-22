<div align="center">

# 🏛️ Kingdom of Christ Ministries
### Enterprise Digital Platform & Ministry Operating System

<br/>

<a href="https://kcmchurch.vercel.app">
  <img src="docs/assets/hero-banner.png" alt="Kingdom of Christ Ministries Banner" width="100%" style="border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,0.15);" />
</a>

<br/><br/>

[![Live Production](https://img.shields.io/badge/Production-Live-success?style=flat-square&logo=vercel&logoColor=white)](https://kcmchurch.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js-14_App_Router-black?style=flat-square&logo=next.js&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.4_Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon_Serverless-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://neon.tech/)
[![Prisma](https://img.shields.io/badge/Prisma-5.12_ORM-2D3748?style=flat-square&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-3.4_Modern_UI-38B2AC?style=flat-square&logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![Razorpay](https://img.shields.io/badge/Razorpay-Verified_Giving-0C2340?style=flat-square&logo=razorpay&logoColor=white)](https://razorpay.com/)
[![PWA](https://img.shields.io/badge/PWA-Offline_Sync-5A0FC8?style=flat-square&logo=pwa&logoColor=white)](https://web.dev/progressive-web-apps/)
[![i18n](https://img.shields.io/badge/i18n-EN_%7C_TE_%7C_HI-10B981?style=flat-square)](docs/frontend/I18N.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)

<br/>

**An enterprise-grade, high-availability digital ecosystem engineered for Kingdom of Christ Ministries (Hyderabad, India).**  
Powering real-time church operations, online stewardship, offline-first congregation engagement, trilingual localization, and multi-campus ministry management.

[**Explore Live Application ↗**](https://kcmchurch.vercel.app) • [**Architecture Specs**](docs/architecture/ARCHITECTURE.md) • [**API Inventory**](docs/api/API-INVENTORY.md) • [**Disaster Recovery Runbooks**](docs/reliability/runbooks/)

</div>

---

## 📑 Table of Contents

- [Overview](#-overview)
- [Core Platform Capabilities](#-core-platform-capabilities)
- [Application Pages & Routes](#-application-pages--routes)
- [System Architecture](#-system-architecture)
- [Repository Structure](#-repository-structure)
- [Technology Matrix](#-technology-matrix)
- [Getting Started & Local Setup](#-getting-started--local-setup)
- [Quality Assurance & Verification](#-quality-assurance--verification)
- [Platform Security & Reliability](#-platform-security--reliability)
- [Containerization & Deployment](#-containerization--deployment)
- [Ministry Campuses & Contact](#-ministry-campuses--contact)
- [License](#-license)

---

## 🌟 Overview

The **Kingdom of Christ Ministries Platform** is an all-in-one digital operating system built to connect congregations, streamline worship broadcasts, automate tax-exempt financial stewardship, and coordinate community outreach programs across multiple campus locations.

- **Lightning-Fast Performance**: Built on Next.js 14 App Router with React Server Components, streaming SSR, and Edge Middleware optimization.
- **Pure White Modern Design**: Accessible, high-contrast, mobile-first design system with zero layout shifts and instant touch feedback.
- **Resilient Offline Architecture**: Progressive Web App (PWA) with persistent IndexedDB queue for offline prayers, notes, and event check-ins.
- **Trilingual Parity**: 100% dictionary synchronization across English (`en`), Telugu (`te`), and Hindi (`hi`).

---

## ⚡ Core Platform Capabilities

#### 🌐 Trilingual Localization Engine (EN | TE | HI)
- **Synchronized Dictionaries**: 100% parity across English, Telugu, and Hindi across 2,200+ verified keys.
- **Automated Verification**: Monorepo static CI audits prevent missing-key fallbacks.
- **Fluid UX**: Dynamic locale switching without hydration layout shifts.

#### 💳 Verified Financial Stewardship & 80G Receipts
- **Tamper-Proof Ingress**: Razorpay payment orders generated strictly within backend server actions.
- **Webhook HMAC Verification**: Cryptographic payload validation and SHA-256 event deduplication.
- **Instant Tax Certificates**: Cryptographically verifiable 80G receipts with dynamic PDF rendering.

#### 📱 Offline-First Progressive Web Application
- **Resilient Mutation Queue**: Offline actions (prayers, event registrations) buffered locally in IndexedDB (`kcm-offline-db`).
- **Auto-Replay Engine**: Background sync reconciles queued items upon network recovery.
- **Cross-Platform**: Installable on iOS, Android, and Desktop with full offline caching.

#### 🎥 Ministry Media & Knowledge Engine
- **Broadcast Hub**: Integrated YouTube live streams, sermon video library, and categorization.
- **AI Theological Assistant**: Context-aware biblical knowledge engine with input sanitization and rate limits.
- **Asset Pipeline**: Cloudinary CDN delivery with automated WebP/AVIF transformations.

#### 🩺 Automated Health Engine & Observability
- **Automated Health Engine & Observability**: 40+ automated health checks monitoring database pools, Redis latency, and API contracts.
- **Self-Healing Runbooks**: Automated scripts for deployment verification and recovery.

---

## 📄 Application Pages & Routes

The platform comprises **147** Next.js App Router pages (`frontend/app/`), architected across **7 role-based and functional portals**:

| Portal / Section | Pages | Primary Audience & Purpose |
| :--- | :---: | :--- |
| **1. Public & General** | 32 | Congregation & visitors — worship info, sermons, events, giving, prayer, and campuses |
| **2. Auth & Portal Routing** | 10 | Unified login, registration, password recovery, and role-based portal redirection |
| **3. Admin Portal** | 43 | System administrators — finance, attendance, CMS, RBAC, notifications, and system health |
| **4. Pastor Portal** | 41 | Pastors & ministry leaders — sermons, prayer/member requests, groups, NGO, and reports |
| **5. Member Portal** | 9 | Registered members — personal giving, event RSVPs, prayer requests, and profile |
| **6. Event Manager Portal** | 4 | Event coordinators — event operations, reporting, and archive management |
| **7. NGO Portal** | 7 | Community outreach — NGO projects, volunteer coordination, media, and donations |

> Expand any section below to inspect the complete route inventory:

<details>
<summary><strong>1. Public & General Pages (32 pages)</strong></summary>

- `/`
- `/about`
- `/about/beliefs`
- `/about/leadership`
- `/about/locations`
- `/about/ministries`
- `/about/mission`
- `/about/pastor-message`
- `/about/story`
- `/contact`
- `/donations`
- `/events`
- `/gallery`
- `/get-involved`
- `/get-involved/membership`
- `/get-involved/serve`
- `/get-involved/small-groups`
- `/get-involved/volunteer`
- `/give/receipt/[donationId]`
- `/locations`
- `/locations/[slug]`
- `/membership`
- `/memberships/visits`
- `/offline`
- `/prayer`
- `/privacy`
- `/resources`
- `/resources/bible-study`
- `/resources/media`
- `/select-language`
- `/sermons`
- `/terms`

</details>

<details>
<summary><strong>2. Authentication & Portal Routing (10 pages)</strong></summary>

- `/login`
- `/register`
- `/forgot-password`
- `/portal-select`
- `/dashboard`
- `/church-member`
- `/field-volunteer`
- `/pastor-portal`
- `/event-management`
- `/admin/login`

</details>

<details>
<summary><strong>3. Admin Portal (43 pages)</strong></summary>

- `/admin`
- `/admin/dashboard`
- `/admin/agents`
- `/admin/antigravity-workflow`
- `/admin/attendance`
- `/admin/attendance/events`
- `/admin/attendance/records`
- `/admin/attendance/reports`
- `/admin/content`
- `/admin/content/announcements`
- `/admin/content/events`
- `/admin/content/media`
- `/admin/content/pages`
- `/admin/content/sermons`
- `/admin/donations`
- `/admin/finance`
- `/admin/finance/accounts`
- `/admin/finance/donations`
- `/admin/finance/pledges`
- `/admin/finance/transactions`
- `/admin/firecrawl-intelligence`
- `/admin/giving`
- `/admin/health/routes`
- `/admin/members`
- `/admin/members/family-management`
- `/admin/members/groups`
- `/admin/members/member`
- `/admin/members/prayer-requests`
- `/admin/ngo`
- `/admin/ngo/media`
- `/admin/ngo/projects`
- `/admin/ngo/volunteers`
- `/admin/notifications/email`
- `/admin/notifications/sms`
- `/admin/notifications/sms/test`
- `/admin/openclaw-orchestrator`
- `/admin/settings`
- `/admin/settings/general`
- `/admin/settings/permissions`
- `/admin/settings/roles`
- `/admin/settings/security`
- `/admin/settings/users`
- `/admin/support/reports`
- `/admin/system-health`

</details>

<details>
<summary><strong>4. Pastor Portal (41 pages)</strong></summary>

- `/pastor`
- `/pastor/login`
- `/pastor/dashboard`
- `/pastor/announcements`
- `/pastor/calendar`
- `/pastor/events`
- `/pastor/members`
- `/pastor/profile`
- `/pastor/sermons`
- `/pastor/openclaw-orchestrator`
- `/pastor/[...slug]`
- `/pastor/main/dashboard`
- `/pastor/main/bible-study-groups`
- `/pastor/main/church-settings`
- `/pastor/main/donations`
- `/pastor/main/events`
- `/pastor/main/member-requests`
- `/pastor/main/messages`
- `/pastor/main/ngo-media`
- `/pastor/main/ngo-projects`
- `/pastor/main/ngo-volunteers`
- `/pastor/main/openclaw-orchestrator`
- `/pastor/main/prayer-requests`
- `/pastor/main/profile`
- `/pastor/main/sermons`
- `/pastor/main/small-groups`
- `/pastor/main/volunteers`
- `/pastor/main/[...slug]`
- `/pastor/media/documents`
- `/pastor/media/gallery`
- `/pastor/media/videos`
- `/pastor/ministry/bible-study-groups`
- `/pastor/ministry/small-groups`
- `/pastor/ministry/volunteers`
- `/pastor/ngo/media`
- `/pastor/ngo/projects`
- `/pastor/ngo/volunteers`
- `/pastor/reports/attendance`
- `/pastor/reports/finance`
- `/pastor/reports/growth`
- `/pastor/reports/members`
- `/pastor/settings/general`
- `/pastor/settings/notifications`
- `/pastor/settings/preferences`
- `/pastor/settings/security`

</details>

<details>
<summary><strong>5. Member Portal (9 pages)</strong></summary>

- `/member`
- `/member/donations`
- `/member/events`
- `/member/give`
- `/member/prayers`
- `/member/profile`
- `/member/report`
- `/member/sermons`
- `/member/volunteer`

</details>

<details>
<summary><strong>6. Event Manager Portal (4 pages)</strong></summary>

- `/event-manager`
- `/event-manager/login`
- `/event-manager/report`
- `/event-manager/trash`

</details>

<details>
<summary><strong>7. NGO Portal (7 pages)</strong></summary>

- `/ngo`
- `/ngo/donations`
- `/ngo/gallery`
- `/ngo/projects`
- `/ngo/projects/[id]`
- `/ngo/videos`
- `/ngo/volunteers`

</details>

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    subgraph Clients[" 📱 Client Tier "]
        PWA["PWA Mobile & Desktop Web"]
        OfflineStore[("Local IndexedDB Queue")]
        PWA <--> OfflineStore
    end

    subgraph Perimeter[" 🛡️ Edge Security & Routing "]
        EdgeMiddleware["Next.js Edge Middleware<br/>• Session Integrity Verification<br/>• Rate Limiting & Origin Defense"]
    end

    subgraph Compute[" ⚡ Core Application Layer "]
        NextCore["Next.js 14 Server Engine<br/>• React Server Components (RSC)<br/>• 189 API Route Handlers<br/>• Trilingual Localization Pipeline"]
        AuxService["Node.js Auxiliary Workers<br/>• BullMQ Job Schedulers<br/>• Real-time WebSocket Dispatches"]
    end

    subgraph Data[" 🗄️ Persistence & Caching "]
        Postgres[("Neon PostgreSQL<br/>(42 Relational Models + PITR)")]
        RedisStore[("Upstash Redis<br/>(Distributed Cache & Rate Limits)")]
    end

    subgraph Integrations[" 🌐 Cloud & Payment Services "]
        RazorpayGateway["Razorpay Ingress<br/>(UPI Intent, Webhook HMAC)"]
        CloudinaryCDN["Cloudinary Media CDN<br/>(WebP/AVIF & 80G PDF Generation)"]
        AIEngine["AI Theological Engine"]
    end

    Clients -->|HTTPS Requests| Perimeter
    Perimeter --> NextCore
    NextCore -->|Prisma Connection Pool| Postgres
    NextCore -->|Redis Client| RedisStore
    NextCore --> RazorpayGateway
    NextCore --> CloudinaryCDN
    NextCore --> AIEngine
    AuxService --> NextCore
```

---

## 📂 Repository Structure

```
K.C.M-Portal/
├── frontend/                 # Next.js 14 App Router Monorepo Package
│   ├── app/                  # Application routes, server components & API handlers
│   ├── components/           # Modern UI components, modals, and design tokens
│   ├── hooks/                # Custom React hooks (useAuth, useSync, useI18n, useOnlineStatus)
│   ├── lib/                  # Shared core libraries (Prisma, Razorpay, Email, AI Engine)
│   ├── prisma/               # PostgreSQL relational schema (42 models) & seeds
│   └── tests/                # Automated Playwright E2E and visual tests
├── backend/                  # Node.js Auxiliary Services & Workers
│   ├── src/                  # Background BullMQ queues & cron workers
│   └── server.js             # Real-time WebSocket dispatcher
├── health/                   # Centralized Health & Diagnostics Engine
│   ├── core/                 # Health check registry and orchestrator
│   ├── database/             # 13 relational database integrity checks
│   ├── backend/              # 12 API endpoint and webhook verification checks
│   └── frontend/             # 15 responsive, accessibility and PWA checks
├── docs/                     # Technical Documentation & Operational Guides
│   ├── architecture/         # System diagrams & Architecture Decision Records (ADRs)
│   ├── api/                  # API inventory and endpoint contracts
│   ├── database/             # Schema documentation & PITR guidelines
│   └── reliability/          # High-availability runbooks and failure recovery guides
├── docker/                   # Multi-stage production-hardened Dockerfiles
├── k8s/                      # Kubernetes manifests (Deployments, Services, PDB, NetworkPolicies)
└── package.json              # Monorepo workspaces and root scripts
```

---

## 🛠️ Technology Matrix

- **Application Framework**: [Next.js 14](https://nextjs.org/) App Router (React Server Components, Streaming SSR, Edge Middleware)
- **Programming Language**: [TypeScript 5.4](https://www.typescriptlang.org/) (Strict monorepo type contracts & compile-time safety)
- **Styling System**: [Tailwind CSS 3.4](https://tailwindcss.com/) (Accessible, pure white mobile-first design tokens)
- **Database Layer**: [Neon PostgreSQL v16](https://neon.tech/) (Serverless relational database with connection pooling & PITR)
- **ORM & Migrations**: [Prisma 5.12](https://www.prisma.io/) (Type-safe query building, relational modeling & migrations)
- **Cache & Task Queues**: [Upstash Redis](https://upstash.com/) & [BullMQ](https://bullmq.io/) (Sliding window rate limits & background job scheduling)
- **Payment Ingress**: [Razorpay](https://razorpay.com/) (UPI Intent, Netbanking, Cards & automated 80G tax receipting)
- **Media & Delivery**: [Cloudinary](https://cloudinary.com/) (Dynamic WebP/AVIF transformations & PDF generation)
- **Testing & Quality**: [Playwright](https://playwright.dev/) & [Jest](https://jestjs.io/) (Cross-browser automated E2E and unit test suites)
- **DevOps & Cloud**: [Docker](https://www.docker.com/) & [Kubernetes](https://kubernetes.io/) (Multi-stage non-root container images & manifests)

---

## 🚀 Getting Started & Local Setup

### Prerequisites
- **Node.js**: `v20.x` or higher (LTS recommended)
- **npm**: `v10.x` or higher
- **PostgreSQL**: PostgreSQL 15+ instance or a free [Neon](https://neon.tech) database

### 1. Clone & Install
```bash
git clone https://github.com/bunnyvalluri/church-.git
cd church-
npm install
```

### 2. Environment Configuration
Copy the template configuration files into your local environment:
```bash
cp frontend/.env.example frontend/.env.local
cp backend/.env.example backend/.env
```

Configure essential parameters in `frontend/.env.local`:
```env
# Database Connection (Neon / PostgreSQL)
DATABASE_URL="postgresql://<USER>:<PASSWORD>@<HOST>:5432/<DB_NAME>?sslmode=require"

# Cryptographic Session Secret
SESSION_SECRET="<generate-a-secure-64-character-hex-string>"

# Public Keys & Client Config
NEXT_PUBLIC_GOOGLE_CLIENT_ID="<your-google-client-id>"
NEXT_PUBLIC_RAZORPAY_KEY_ID="rzp_test_<your-key-id>"
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME="<your-cloud-name>"

# Private Backend Integration Secrets
RAZORPAY_KEY_SECRET="<your-razorpay-key-secret>"
RAZORPAY_WEBHOOK_SECRET="<your-webhook-secret>"
```

### 3. Database Initialization
```bash
# Generate Prisma Client bindings
npm run postinstall

# Synchronize schema definitions with database
npm run db:push

# (Optional) Seed sample data
npm run db:seed
```

### 4. Start Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) to view the application.

---

## 🧪 Quality Assurance & Verification

The project includes an extensive suite of automated checks, static analysis tools, and health monitors:

```bash
# 1. Typecheck the entire monorepo
npm run typecheck

# 2. Verify 100% trilingual translation sync (EN, TE, HI)
npm run i18n:check -w frontend

# 3. Execute End-to-End browser test suite
npm run test:e2e

# 4. Run Centralized Health & Self-Healing Audit
npm run agent:audit

# 5. Compile production build
npm run build
```

---

## 🛡️ Platform Security & Reliability

- **Perimeter Edge Verification**: Cryptographic session tokens verified at the Edge Middleware layer via Web Crypto HMAC-SHA256 using secure, `HttpOnly`, `SameSite=Lax` cookies.
- **CSRF & Origin Enforcement**: State-mutating API routes validate incoming origin and referer headers against trusted domain allowlists.
- **Continuous PITR Backups**: Neon PostgreSQL maintains continuous 7-day WAL archiving with Recovery Point Objective (RPO) < 15 minutes.
- **Operational Runbooks**: 11 detailed production runbooks located in [`docs/reliability/runbooks/`](docs/reliability/runbooks/) covering disaster recovery, cache resets, and database failovers.

---

## 🐳 Containerization & Deployment

Production container images are constructed using multi-stage `node:22-alpine` Dockerfiles with unprivileged non-root execution contexts (`UID 1001`):

```bash
# Build and run production containers locally
npm run docker:prod

# Stop production containers
npm run docker:prod:down

# Apply Kubernetes cluster manifests
npm run k8s:apply
```

---

## 📍 Ministry Campuses & Contact

**Kingdom of Christ Ministries (KCM Church)**  
- 🌐 **Official Portal**: [https://kcmchurch.vercel.app](https://kcmchurch.vercel.app)  
- 📧 **General Inquiries**: [kingofchristministries23@gmail.com](mailto:kingofchristministries23@gmail.com)  
- 📱 **Phone Contact**: +91 96409 43777  
- 📍 **Main Campus**: 15-201, Vivekananda Nagar, Srinivas Nagar, Jeedimetla, Hyderabad – 500055, Telangana, India  
- 📍 **Affiliated Campuses**: Shapur Nagar • Subhash Nagar • Bahadurpally  

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).  
Copyright © 2026 Kingdom of Christ Ministries.
