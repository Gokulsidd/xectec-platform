# DocumentWorkspace (DFX) — System Architecture Documentation

> **Document Scope**: System-wide application architecture, cross-cutting engineering patterns, integration topology, runtime lifecycle, deployment model, and architectural governance for **DocumentWorkspace (`dfx` v0.2.6)**.  
> **Note on Module Documentation**: This document intentionally focuses on **project-level architecture**. It includes a concise module landscape map for system context; detailed per-module specifications will be maintained in separate dedicated documents.

---

## Table of Contents

1. [Executive Summary & Architectural Vision](#1-executive-summary--architectural-vision)
2. [System Context & High-Level Architecture](#2-system-context--high-level-architecture)
3. [Technology Stack & Platform Foundation](#3-technology-stack--platform-foundation)
4. [Application Shell, Routing & Rendering Architecture](#4-application-shell-routing--rendering-architecture)
5. [Application Bootstrap & Initialization Lifecycle](#5-application-bootstrap--initialization-lifecycle)
6. [Authentication & Cross-Window (Iframe) Architecture](#6-authentication--cross-window-iframe-architecture)
7. [State Management Architecture](#7-state-management-architecture)
8. [API Integration & Service Gateway Layer](#8-api-integration--service-gateway-layer)
9. [Runtime Configuration & Internationalization (i18n)](#9-runtime-configuration--internationalization-i18n)
10. [UI Design System & Component Layering](#10-ui-design-system--component-layering)
11. [Observability & Performance Diagnostics](#11-observability--performance-diagnostics)
12. [Build, Packaging & IIS Deployment Architecture](#12-build-packaging--iis-deployment-architecture)
13. [High-Level Module Landscape](#13-high-level-module-landscape)
14. [Architectural Audit, Technical Debt & Evolution Roadmap](#14-architectural-audit-technical-debt--evolution-roadmap)

---

## 1. Executive Summary & Architectural Vision

**DocumentWorkspace (`dfx`)** is an enterprise Document Management System (DMS) frontend platform built on **Next.js 16 (App Router)** and **React 19**. Rather than operating solely as a monolithic standalone web portal, the application is engineered as a **dual-mode enterprise workspace and embeddable micro-view host**:

1. **Full Workspace Mode**: Serves as an integrated DMS workspace (`/`, `/front-office`) with a configurable top header, multi-panel tab orchestration, document search, folder trees, client management, metadata editing, and preview panes.
2. **Embedded / Standalone Micro-View Mode**: Exposes over two dozen focused feature routes (e.g., `/metadata`, `/versions`, `/document-share`, `/move-documents`, `/publicFolders`, `/task-details`, `/security-groups`, `/registration-admin`) that can run chromelessly inside parent host applications (such as EWS/Corient portals or Outlook add-in panes) via `<iframe>` integration and `window.postMessage` protocols.

### Core Architectural Principles

| Principle | Architectural Realization |
| :--- | :--- |
| **Zero-Rebuild Environment Portability** | All service endpoints, feature flags, form schemas, auth providers, and branding are loaded dynamically at runtime from `public/config.json`. The same build artifact can be deployed across IIS virtual directories and customer environments. |
| **Pluggable Identity Strategy** | Authentication is decoupled behind a Strategy Pattern (`AuthProvider` + `registry.js`), allowing runtime switching among Windows/IIS Integrated Auth, Microsoft Entra ID (MSAL), Google OAuth (GIS), Iframe Token Injection, and Local Dev Mock Auth. |
| **Decoupled Backend Federation** | A centralized client-side API facade (`src/services/api.js`) fans out to **11 distinct backend microservice clusters** with per-service base URL resolution, credential/CORS policies, and unified auth/telemetry interceptors. |
| **Domain-Isolated Client State** | Application state is partitioned across a shared workspace store (`useStore`), a dedicated security store (`useAuthStore`), and **27 domain-scoped Zustand stores**, preventing cross-feature coupling. |
| **IIS-Native Multi-Slot Deployment** | Packaged with Next.js `output: "standalone"` and an IISNode-patched server entrypoint driven by `NEXT_PUBLIC_BASE_PATH_URL` so multiple slots (e.g., `/DocumentWorkspace`, `/DocumentWorkspacePF`) share one codebase. |

---

## 2. System Context & High-Level Architecture

DocumentWorkspace sits at the presentation and client-orchestration tier of a broader enterprise DMS ecosystem (Laserfiche / OneDrive / Exchange Public Folders / EWS). It contains almost no server-side business logic—acting as a rich client-side SPA delivered by a lightweight Next.js/IISNode host—with one targeted Next.js Route Handler (`/api/labels`) for local localization file writes.

```mermaid
flowchart TB
    subgraph Clients["Client Contexts"]
        Browser["Standalone Enterprise Browser"]
        HostPortal["Parent Host Portal (EWS / Corient)<br/>via iframe + postMessage"]
    end

    subgraph Edge["Windows Server / IIS Reverse Proxy"]
        IIS["IIS + URL Rewrite (web.config)<br/>Virtual Directory: basePath"]
        IISNode["iisnode Runtime<br/>Patched standalone server.js"]
    end

    subgraph NextApp["DocumentWorkspace (Next.js 16 App Router)"]
        Shell["Root Layout Shell<br/>AppInitializer • AuthGuard • LayoutWrapper • PerfInstrumenter"]
        Workspace["Workspace Routes<br/>/ • /front-office"]
        MicroViews["Standalone / Iframe Micro-Views<br/>26+ Feature & Admin Routes"]
        LocalAPI["Next.js Route Handler<br/>POST /api/labels"]
        StaticAssets["Public Runtime Assets<br/>config.json • DW.labels.{lang}.json • /assets/*"]
        State["Zustand State Layer<br/>useAuthStore • useStore • 27 Domain Stores"]
        AuthLayer["Auth Strategy Layer<br/>Windows • Entra ID • Google • Iframe • None"]
        APIGateway["Client API Facade (src/services/api.js)<br/>13 Axios Factories + Auth/Perf Interceptors"]
    end

    subgraph IdP["Identity Providers"]
        IISAuth["IIS Kerberos / NTLM"]
        Entra["Microsoft Entra ID (MSAL v5)"]
        GoogleIdP["Google Identity Services"]
    end

    subgraph Backends["Federated Enterprise Backend Services (11 Domains)"]
        DFXCore["dfxApi — DMS/WebAPI<br/>(Users, Docs, Uploads, Tags, Versions, Fields)"]
        DFXUI["dfxUiApi — DFX_NEXT_API<br/>(Dashboard Tabs, Front Office Folders/Lookups)"]
        Client360["client360Api — DMS/Client360<br/>(Client Lists, Folder Trees, Collections)"]
        FrontOffice["frontOfficeApi — FrontOfficeAPI<br/>(Template Client/DocType Lookups)"]
        ODServices["odServicesApi — ODServices<br/>(OneDrive Client & Folder CRUD)"]
        ThaiServices["thaiServicesApi — ThaiServices/WebAPI<br/>(Document Sharing)"]
        XTServices["xtServicesApi — XT.OneDriveServices<br/>(Security Groups, Users, Teams, Licensing, Companies)"]
        PEF["pefApi — PublicFolderSync / PublicEmailFolderAPI<br/>(Public Email Folders, Sync, Tasks, Outlook Mail)"]
        SearchWrap["searchWrapperApi — dfxsearch.wrapper<br/>(Remote Localization Dictionary)"]
        EWSReg["ewsRegistrationApi — EWS.RegistrationAPI<br/>(Customer Onboarding & Admin)"]
        ExtEmbeds["External Iframe / AI Endpoints<br/>(Preview, Compare, EWS Search, XTChat AI)"]
    end

    Browser --> IIS
    HostPortal <-->|postMessage Auth & Sync| Shell
    HostPortal --> IIS
    IIS --> IISNode --> NextApp

    Shell --> Workspace
    Shell --> MicroViews
    Shell --> StaticAssets
    Workspace --> State
    MicroViews --> State
    MicroViews --> LocalAPI
    State --> APIGateway
    Shell --> AuthLayer
    AuthLayer --> IISAuth
    AuthLayer --> Entra
    AuthLayer --> GoogleIdP

    APIGateway --> DFXCore
    APIGateway --> DFXUI
    APIGateway --> Client360
    APIGateway --> FrontOffice
    APIGateway --> ODServices
    APIGateway --> ThaiServices
    APIGateway --> XTServices
    APIGateway --> PEF
    APIGateway --> SearchWrap
    APIGateway --> EWSReg
    Workspace -.->|Embedded Iframes| ExtEmbeds
    MicroViews -.->|Embedded Iframes| ExtEmbeds
```

### Architectural Layer Breakdown

```mermaid
flowchart LR
    L1["1. Presentation Layer<br/>src/app/* & src/components/*<br/>Routes, Layouts, UI Primitives, Feature Views"]
    L2["2. State & Orchestration Layer<br/>src/store/* & src/hooks/*<br/>29 Zustand Stores, Auth/Label/Iframe Hooks"]
    L3["3. Cross-Cutting Infrastructure<br/>src/auth/* & src/lib/*<br/>Auth Providers, Config/Date/Iframe/Perf Utils"]
    L4["4. Service Integration Layer<br/>src/services/api.js & src/app/api/*<br/>Axios Factories, Interceptors, Local Labels API"]

    L1 --> L2
    L2 --> L3
    L2 --> L4
    L4 --> L3
```

---

## 3. Technology Stack & Platform Foundation

| Layer / Concern | Technology | Version | Architectural Role |
| :--- | :--- | :--- | :--- |
| **Framework** | Next.js (App Router, Turbopack enabled) | `16.1.6` | File-based routing, standalone Node packaging, static asset prefixing, API route handler |
| **UI Runtime** | React / React DOM | `19.2.4` | Client-side component rendering, lazy code splitting (`React.lazy` + `Suspense`) |
| **Language** | JavaScript (ES Modules / JSX) | ES2022+ | Path alias `@/*` → `./src/*` via `jsconfig.json` (no TypeScript compilation layer) |
| **State Management** | Zustand (`devtools`, `persist`) | `5.0.3` | Modular domain stores + global workspace/auth stores |
| **HTTP Client** | Axios | `1.8.4` | Multi-backend HTTP transport with request/response auth and telemetry interceptors |
| **Styling Engine** | Tailwind CSS v4 + `@tailwindcss/postcss` | `4.x` | Utility-first styling, OKLCH design tokens, CSS container queries, `tailwindcss-animate` |
| **UI Component Primitives** | Radix UI + shadcn/ui (`new-york` style) | `1.x`–`2.x` | Accessible dialogs, sheets, popovers, selects, tabs, tooltips, context menus (`src/components/ui/`) |
| **Data Grids** | `@tanstack/react-table` | `8.21.3` | Headless sorting, filtering, pagination, and column visibility for enterprise tables |
| **Rich Text & Command UI** | TipTap v3 (`@tiptap/*`) & `cmdk` | `3.31.4` / `1.1.1` | Rich-text editing (Tasks/Email), slash-command prompts, searchable comboboxes |
| **Layout & Motion** | `react-resizable-panels`, `framer-motion` | `2.1.7` / `12.5.0` | Resizable workspace panes and micro-interaction transitions |
| **Authentication SDK** | `@azure/msal-browser`, Google GIS (CDN) | `5.6.3` | Microsoft Entra ID OAuth 2.0/OIDC (`PublicClientApplication`) and Google OAuth token flow |
| **Icons & Feedback** | `lucide-react`, `react-icons`, `sonner` | `0.477` / `5.7` / `2.0.1` | Iconography and non-blocking toast notifications |
| **Date & Utility** | `date-fns`, `lodash`, `clsx`, `tailwind-merge`, `cva` | `4.1` / `4.17` | Date formatting, deep utilities, and deterministic Tailwind class merging |
| **Hosting Runtime** | Node.js HTTP (`standalone` / `server.js`) + IISNode | IIS / Windows | Reverse-proxied Windows enterprise hosting (`web.config`) |

> **Note**: `express` (`^5.1.0`) is listed in `package.json` and `jquery.min.js` exists in the repository root, though neither is actively imported by the Next.js runtime (`server.js` uses Node's native `http` module).

---

## 4. Application Shell, Routing & Rendering Architecture

### 4.1 Root Layout Composition (`src/app/layout.js`)

Every route in the application is wrapped by a single root shell (`RootLayout`) that enforces a full-viewport (`h-full overflow-hidden`), light-mode-only (`className="light"`) desktop-style canvas using Google's `Open_Sans` font:

```mermaid
flowchart TD
    HTML["html (lang=en, light) / body (Open Sans, h-full, overflow-hidden)"]
    PI["PerformanceInstrumenter<br/>(Mount & UI-ready telemetry)"]
    S["Suspense"]
    AI["AppInitializer<br/>(Config, Labels, Auth Bootstrap, Workspace Hydration)"]
    AG["AuthGuard<br/>(Loading Gate, OAuth Error/Retry, Route Bypass)"]
    LW["LayoutWrapper<br/>(Chrome Switcher: Workspace Shell vs. Chromeless Child Route)"]
    HDR["Header (4 Modes: primary | secondary | iframe | none)"]
    MAIN["Route Page Children"]
    TOAST["Toaster (Sonner global notifications)"]

    HTML --> PI
    HTML --> S --> AI
    HTML --> AG --> LW
    LW -->|Workspace Route| HDR
    LW --> MAIN
    HTML --> TOAST
```

### 4.2 Rendering Strategy (App Router as Client-First SPA Shell)

Although built on the Next.js App Router, DocumentWorkspace operates predominantly as a **Client-Side Rendered (CSR) Single-Page Application**:

- **Root Layout** is a Server Component shell that immediately delegates bootstrap, auth, layout switching, and state to `"use client"` boundary components.
- **Feature Routes** are thin page entrypoints (typically 9–30 lines) that wrap client-side feature containers (often inside `<Suspense>` to safely read `useSearchParams()`).
- **No Server-Side Data Fetching**: Because backend APIs rely on browser-managed IIS Windows Authentication cookies (`withCredentials: true`) or client-side OAuth Bearer tokens (MSAL / parent `postMessage`), all backend data fetching executes in the browser.
- **Single Server Route Handler**: `src/app/api/labels/route.js` provides a `POST` endpoint for writing edited localization dictionaries (`en` / `th`) directly to `public/DW.labels.<lang>.json`. Server Actions body limit is raised to `50mb` in `next.config.mjs`.

### 4.3 Dual-Mode Chrome & Header Architecture

`LayoutWrapper.jsx` and `Header.jsx` dynamically adapt the application shell based on the active route and URL query parameters:

1. **Workspace Shell Mode** (default, e.g., `/`, `/front-office`):
   - Renders a fixed top `<header>` above a `flex-1 min-h-0 overflow-hidden` `<main>` pane.
   - `Header.jsx` supports **4 runtime visual modes** controlled via `?headerMode=`:
     - `primary`: Branded logo, selected document/multi-doc title + copyable ID pill, tab selector dropdown (`TabsDropdown`), classification notification bell (`NotificationDropdown`), and user avatar menu with sign-out.
     - `secondary` *(default)*: Compact header displaying document/workspace name without the logo image.
     - `iframe`: Minimal pill bar showing selected document name/ID copy actions and tab selector, stripped of user profile controls for parent-hosted embedding.
     - `none`: Header suppressed completely.
2. **Standalone / Child Micro-View Mode**:
   - Routes matched against `WORKSPACE_EXCLUDED_ROUTES` bypass the workspace header and outer padding, rendering a full-bleed white `<main className="h-full w-full overflow-hidden bg-white">` container suited for modal dialogs, drawers, or iframes.
   - `Header.jsx` also maintains a secondary `noHeaderPages` suppression list.

### 4.4 Core Workspace Pane Composition (`TabsContainer`)

On the root route (`/`), `TabsContainer.jsx` implements a horizontal multi-pane workspace:
- Anchored on the left by `DocumentSearchTab`.
- Dynamically renders user-selected right-hand workspace panes (`Metadata`, `Preview`, `Chat`, `ClientUpload`, `UploadDocuments`, `Client Metadata`, `AddNewClient`, plus auto-injected `Collection` tab during active client-folder uploads) sorted by `seq` from the backend dashboard configuration.
- Heavy tabs (`ChatDocumentTab`, `MetaDataTab`, `PreviewTab`, `ClientFolderUploadTab`) are code-split via `React.lazy()`.

---

## 5. Application Bootstrap & Initialization Lifecycle

`AppInitializer.jsx` orchestrates the deterministic startup sequence on mount and route change. It supports **three distinct initialization pathways** depending on URL query flags (`?isiframeauth=true`, `?iframeEnabled=true`, or standard load).

```mermaid
sequenceDiagram
    autonumber
    participant Browser as Browser / RootLayout
    participant Init as AppInitializer
    participant Config as fetchConfigs()
    participant AuthStore as useAuthStore
    participant Parent as Parent Host Window
    participant Store as useStore
    participant Backend as DFX Backend APIs

    Browser->>Init: Mount (reads pathname, ?id, ?iframeEnabled, ?isiframeauth)
    Init->>Config: fetchConfigs("appinitializer")
    Note over Config: Promise-deduplicated singleton<br/>GET {basePath}/config.json
    Config-->>Store: setConfigs(configData)
    Config-->>Init: configs

    Init->>Browser: GET {basePath}/{appName}.labels.{langCode}.json
    Browser-->>Store: setLabels(labelsData)

    alt Path A: Async Iframe Auth (?isiframeauth=true)
        Init->>AuthStore: setIsIframeAuth(true), setIsLoading(false)
        Note over Browser: UI renders immediately without blocking spinner
        Init->>Backend: fetchUser() [async background]
        Backend-->>AuthStore: setSession(), setUser(), setAuthenticated(true)
        Backend-->>Store: setUser()
        opt Not a child route
            Init->>Store: fetchTabsListForDashboard() & getWorkspaceCollections()
        end
    else Path B: PostMessage Iframe Auth (?iframeEnabled=true)
        Init->>AuthStore: subscribe(isAuthenticated -> true)
        Init->>Parent: postMessage({ type: "iframe-ready" }, "*")
        Parent-->>Init: postMessage({ type: "authentication", accessToken, provider, ... })
        Note over Init: Handled by useIframeAuth hook
        Init->>AuthStore: injectIframeToken(payload)
        AuthStore->>Backend: fetchUser() [with Bearer token]
        Backend-->>AuthStore: session, isAuthenticated=true
        AuthStore-->>Store: subscriber syncs user + triggers dashboard tabs & collections
    else Path C: Standard Auth (Normal Mode)
        Init->>AuthStore: initializeAuth(configs.auth)
        AuthStore->>Backend: Provider init (IIS / MSAL / Google / Mock) + fetchUser()
        AuthStore-->>Store: sync session/user & subscribe for updates
        opt Not a child route
            Init->>Store: fetchTabsListForDashboard() & getWorkspaceCollections()
        end
    end
```

### Key Bootstrap Guarantees
- **Config Deduplication**: `fetchConfigs()` in `src/lib/constants.js` caches both the resolved `configs` object (in `useStore`) and the in-flight `configsPromise`, preventing duplicate `/config.json` network requests when multiple components mount concurrently.
- **React Strict Mode Concurrency Guard**: `useAuthStore.initializeAuth()` checks an `isInitializing` mutex flag to prevent duplicate MSAL redirects (`interaction_in_progress`) under React 19 Strict Mode double-invocations.
- **Dashboard Context Binding**: URL parameter `?id=<dashboardId>` is captured into `useStore.dashboardId` to drive dynamic dashboard tab discovery (`GetDashboardPageByID`).

---

## 6. Authentication & Cross-Window (Iframe) Architecture

### 6.1 Pluggable Auth Strategy Pattern (`src/auth/`)

Authentication is abstracted behind an extensible Strategy Pattern so deployments can switch identity mechanisms purely through `public/config.json` (`auth.provider`) without code changes:

- **Contract (`src/auth/AuthProvider.js`)**: Defines the abstract lifecycle interface: `initialize(config)`, `login()`, `logout()`, `getToken()`, `getUser()`, `getSession()`, `isAuthenticated()`, `requiresRedirect()`, and `handleRedirectCallback()`.
- **Registry (`src/auth/registry.js`)**: Maps string keys to provider classes via a `Map` and exposes `createProvider(name)`, `registerProvider(name, cls)`, and `getRegisteredProviders()`.
- **Facade Hook (`src/hooks/useAuth.js`)**: Exposes a stable component API (`user`, `isAuthenticated`, `isLoading`, `error`, `token`, `providerName`, `login`, `logout`, `refreshToken`) backed by `useAuthStore`.

| Provider Key | Class | Mechanism | Token Handling | Redirect Required | Session Hydration |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `windows` *(default)* | `WindowsAuthProvider` | IIS Integrated Auth (Kerberos/NTLM) | `null` (handled via browser cookies + `withCredentials: true`) | No | Calls `fetchUser()` (`App/UserDataOnly`) on init (skipped on child routes) |
| `azure-ad` | `AzureADAuthProvider` | Microsoft Entra ID via dynamically imported `@azure/msal-browser` (`PublicClientApplication`) | OAuth Bearer token cached in `localStorage`; silent renewal via `acquireTokenSilent` with redirect fallback; auto-recovers stuck `interaction_in_progress` state | Yes | Post-redirect `fetchUser()` in `useAuthStore` |
| `google` | `GoogleAuthProvider` | Google Identity Services (GIS) loaded from `accounts.google.com/gsi/client` | OAuth access token + profile stored in `localStorage`; revoked on logout | Yes (popup) | Google UserInfo + backend `fetchUser()` |
| `iframe` | `IframeAuthProvider` | Passive host-driven token injection via `postMessage` | In-memory `#accessToken` injected by parent window | No | `fetchUser()` triggered after token injection |
| `none` | `NoAuthProvider` | Local dev / test mock identity (`DEV\MockUser`) | Static `'dev-token-mock'` | No | Synthetic mock session with sample templates & repo |

### 6.2 Route Protection (`AuthGuard.jsx` & `/login`)

- `AuthGuard.jsx` wraps `<LayoutWrapper>` inside `RootLayout`:
  - **Bypass List**: Routes matching `authExcludedRoutes` (e.g., `/metadata`, `/dynamic-fields`, `/file-rename`, `/email-preview`, `/document-share`, `/publicFolders`, `/registration-admin`, `/task-details`) skip the blocking auth gate and manage their own data/session loading.
  - **Loading Gate**: Displays a full-screen spinner overlay while `isLoading === true` (suppressed in `?isiframeauth=true` mode).
  - **Failure Recovery**: Displays an error dialog with a **Try Again** trigger (`login()`) for redirect-based OAuth providers.
- `/login` (`src/app/login/page.js`) acts purely as an **auto-redirect trampoline** for OAuth flows—never rendering a username/password form.

### 6.3 Cross-Window Iframe Communication Protocols

DocumentWorkspace participates in **bidirectional** iframe messaging:

1. **Inbound (Parent Portal → DocumentWorkspace) — Auth Handshake (`src/hooks/useIframeAuth.js`)**:
   - Child emits `{ type: "iframe-ready" }` to `window.parent`.
   - Parent responds with:
     ```json
     {
       "type": "authentication",
       "provider": "azure-ad",
       "authenticated": true,
       "accessToken": "<bearer_token>",
       "expiresOn": "<ISO_UTC_DATE>"
     }
     ```
   - `useIframeAuth` validates message structure and calls `useAuthStore.getState().injectIframeToken()`, which commits the token before calling `fetchUser()` so the Axios interceptor immediately attaches `Authorization: Bearer <token>`.

2. **Outbound (DocumentWorkspace → Embedded Child Iframes) — Workspace Sync (`src/lib/iframeMessenger.js`)**:
   - DocumentWorkspace itself embeds external DMS preview, search, and document-compare iframes.
   - `postMessageToIframe()` sends standardized synchronization commands:
     - `CLIENT_FOLDER_UPLOAD_REFRESH_MESSAGE` (`{ message: "refreshsearch" }`) to refresh embedded search grids after uploads.
     - `createFolderChangeMessage(displayFolderName, selectedUrl, selectedClientId)` to synchronize folder/client selection across embedded EWS/Front Office views.

---

## 7. State Management Architecture

DocumentWorkspace uses **Zustand 5** as its sole client state container, avoiding React Context pyramids and Redux boilerplate. The state layer consists of **29 stores** organized into three clear tiers:

```mermaid
flowchart TB
    subgraph Tier1["Tier 1: Core Platform Stores (2)"]
        AuthS["useAuthStore.js<br/>Identity, Provider, Token, Session, Auth Lifecycle"]
        CoreS["useStore.js<br/>Configs, Labels, Active Tabs, Selected Docs,<br/>Folder Tree, Collections, Uploads, Notifications"]
    end

    subgraph Tier2["Tier 2: Shared Workflow Stores (4)"]
        MetaS["useMetadataStore.js"]
        TplMapS["useTemplateMappingStore.js"]
        ClientMgmtS["useClientManagementStore.js"]
        FolderMgmtS["useFolderManagementStore.js"]
    end

    subgraph Tier3["Tier 3: Feature-Scoped Domain Stores (23)"]
        Dom1["Workspace & Docs:<br/>useFrontOfficeStore • usePreviewDocumentStore • useMoveDocumentsStore<br/>useDocumentShareStore • useDocumentVersionsStore • useDfxVersionsStore<br/>useRelationshipLinksStore • useColumnProfileStore"]
        Dom2["Schema & Config:<br/>useDynamicFieldsStore • useMetadataFieldsStore • useTemplatesStore<br/>useExternalTablesStore • useLabelStore"]
        Dom3["Enterprise Admin:<br/>useSecurityGroupsStore • useTeamsStore • useUserMaintenanceStore<br/>useUserInformationStore • useAllCompaniesStore • useTokenGeneratorStore<br/>useRegistrationAdminStore"]
        Dom4["Email & Tasks:<br/>usePublicFoldersStore • useEmailConversationStore • useTaskDetailsStore"]
    end

    Tier1 <--> Tier2
    Tier1 --> Tier3
    Tier2 --> Tier3
```

### State Design Patterns & Characteristics
- **Direct Imperative Access Across Layers**: Non-React infrastructure (`src/services/api.js`, `src/lib/constants.js`) reads configuration and auth tokens synchronously via `useStore.getState()` and `useAuthStore.getState()`, eliminating prop-drilling of credentials or config objects.
- **Store-Owned Async Orchestration**: Stores encapsulate API calls, optimistic/loading flags, error states, and `sonner` toast feedback—keeping React components focused on presentation and user intent.
- **Middleware Usage**:
  - `devtools` is enabled on 13 stores (including `useStore`, `useAuthStore`, `useMetadataStore`, `useTemplateMappingStore`, `useSecurityGroupsStore`, `useRegistrationAdminStore`, etc.) for Redux DevTools inspection.
  - `persist` is configured **only** on `useStore.js` (`name: "zustand-storage"`), with `partialize: () => ({})` (currently persisting no keys to `localStorage`) and a defensive `merge` handler that strips accidental function keys. All runtime application state is therefore **ephemeral in memory** per browser session, except OAuth tokens persisted by MSAL/Google providers.
- **Dirty-State Navigation Guard**: `useStore` coordinates a cross-component unsaved-changes protocol (`hasUnsavedManageChanges`, `saveManageChangesFn`, `discardManageChangesFn`, `promptUnsavedManageNavigation`) so folder navigation pauses and prompts before losing edits.

---

## 8. API Integration & Service Gateway Layer

All backend communication is funneled through **`src/services/api.js`** (4,206 LOC, **108 exported API functions** organized into 17 functional sections).

### 8.1 Multi-Backend Federation & Axios Factory Architecture

Because the enterprise backend is decomposed across multiple IIS applications and hosts, `src/services/api.js` maintains **13 Axios instance factories** mapped to **11 logical service domains** in `public/config.json`:

| Service Domain (`configs.services.*`) | Axios Factory | `withCredentials` | Primary Responsibility |
| :--- | :--- | :---: | :--- |
| `dfxApi` | `getApiInstance()` | `true` | Core DMS WebAPI: users, documents, uploads, tags, versions, dynamic fields, relationships, column profiles |
| `dfxUiApi` | `getApi2Instance()` | `true` | Dashboard page tabs, Front Office tabs/folders/lookups/templates |
| `client360Api` | `getApi3Instance()`, `getFullClientFolderDataApiInstance()`, `getClientsListApiInstance()` | `true` | Client folder trees, paginated client lists, workspace collections, folder templates |
| `frontOfficeApi` | `getFrontOfficeApiInstance()` | `true` | Front Office template client lists and field options |
| `odServicesApi` | `getODServicesInstance()` | `true` | OneDrive client & folder CRUD (`Create`, `Edit`, `Delete`, `UpsertClient`) |
| `thaiServicesApi` | `getApiThaiInstance()` | `true` | Document sharing lists and permission updates |
| `xtServicesApi` | `getApiXTODInstance()`, `getSecurityGroupsInstance()`, `getTeamsInstance()` | `false` (`true` for Groups) | User maintenance, companies, packages, license tokens, security groups, teams |
| `pefApi` | `getPEFApiInstance()`, `getPEFSyncApiInstance()`, `getApiPEFInstance()` | `true` | Public Email Folders CRUD, background sync triggers, task upsert, Outlook email search/reply/preview |
| `searchWrapperApi` | `getApi4Instance()` | `true` | Remote multi-language dictionary fetch/update |
| `ewsRegistrationApi` | `getEWSRegistrationApiInstance()` | `true` | Customer onboarding registrations list, detail, and approval updates |
| `dynamicFields` | *(via `dfxApi` / `dfxUiApi`)* | `true` | Standalone dynamic field definitions & lookups |

> **CORS Credential Partitioning**: Services returning wildcard CORS (`Access-Control-Allow-Origin: *`, notably `XT.OneDriveServices` license/teams endpoints) explicitly configure `withCredentials: false` so browsers do not reject cross-origin requests.

### 8.2 Dual-Schema Config Resolution

To preserve backwards compatibility while migrating from flat legacy config files to structured service blocks, `src/services/api.js` resolves every URL and endpoint through three cascading helpers:
1. `getServiceBaseUrl(serviceKey, flatKey, fallback)` → `configs.services[serviceKey].baseUrl` → `baseUrls[flatKey]` → `configs[flatKey]` → `fallback`
2. `getServiceFullUrl(serviceKey, flatKey, fallback)` → `configs.services[serviceKey].fullUrls[flatKey]` → `configs[flatKey]` → `fallback`
3. `getServiceEndpoint(serviceKey, categoryKey, endpointKey, fallback)` → `configs.services[serviceKey].endpoints[categoryKey][endpointKey]` → `endpoints[endpointKey]` → `configs[flatKey]` → `fallback`

### 8.3 Unified Request / Response Interceptor Pipeline (`attachAuthInterceptor`)

```mermaid
flowchart LR
    Req["Outgoing Axios Request"] --> Skip{"config.skipAuth?"}
    Skip -->|Yes| Send["Dispatch HTTP Request"]
    Skip -->|No| Win{"providerName === 'windows'?"}
    Win -->|Yes| Send
    Win -->|No| HasAuth{"provider or token present?"}
    HasAuth -->|No & authRequired| Wait["waitForAuthToken()<br/>Poll up to 15s (300ms interval)"]
    HasAuth -->|No & !authRequired| Send
    Wait --> Attach["Refresh via provider.getToken()<br/>Set Authorization: Bearer &lt;token&gt;"]
    HasAuth -->|Yes| PerfStart["Stamp _perfStartTime"] --> Attach
    Attach --> Send
    Send --> Res["Response / Error Interceptor"]
    Res --> Telemetry["recordApiCall(url, start, end, status, failed)"]
    Telemetry --> Return["Resolve / Reject to Store"]
```

---

## 9. Runtime Configuration & Internationalization (i18n)

### 9.1 Configuration Engine (`public/config.json`)

`public/config.json` (~1,150 lines) serves as a **declarative control plane** for the entire deployment. Beyond the `services` registry, it governs:
- **Feature Flags**: `UI_FEATURES`, `DOCUMENT_SEARCH_TAB_FEATURES`, `SECURITY_GROUPS_FEATURES`, `USER_MAINTENANCE_FEATURES`, `EMAIL_HISTORY_ACTIONS`.
- **Schema-Driven Form & Workflow Engines**:
  - `manage_client` & `manage_folders`: Field-level visibility, editability, required rules, and permissions toggles per add/edit mode.
  - `public_folders`: Multi-tenant definitions, folder types (`public folder` vs. `shared inbox`), and icon theming.
  - `MOVE_DOCUMENT_FEATURE`: Declarative API endpoints and fallback JSON path selectors (`MAPPINGS`) to adapt to heterogeneous backend response shapes.
  - `registration_admin`: Subscription plan tiers, quotas, account type rules, and email notification templates.
  - `metadata`: Normalized via `src/lib/metadata-config.js` (`getMetadataConfig`) supporting prompt-based editing, multi-doc selection caps, date formats (`uiDisplayFormat`, `apiInputFormat`, `savePayloadFormat`), and field exclusions.
- **External Embeds & Limits**: Preview/compare/AI chat URLs, upload file size limits (`MAX_FILES_SIZE`, `client_upload_max_file_size`), repository name (`NEXT_PUBLIC_REPOSITORY_NAME`), and auth configuration.

### 9.2 Internationalization (i18n) & Live Label Management

- **Runtime Dictionary Loading**: During startup, `AppInitializer` reads `APPLICATION_NAME_FOR_LANGUAGE_FILE` (`DW`) and `LANGUAGE_CODE` (`en` / `th`) from `config.json` and fetches `{basePath}/DW.labels.{lang}.json` into `useStore.labels`.
- **Consumption (`src/hooks/useLabels.js`)**: Components read localized strings via `labels.get('section.key', fallback)`, `labels.getSection('section')`, and `labels.getWithReplacement('path', { count })` (for `{placeholder}` interpolation).
- **Live Editing & Dual Persistence**: The `/manage-labels` utility allows administrators to edit translations in-app and persist changes locally via `POST /api/labels` (which validates `lang ∈ {'en', 'th'}` and writes to `public/DW.labels.<lang>.json`) and/or remotely via `searchWrapperApi` (`Language/UpdateLanguage`).

---

## 10. UI Design System & Component Layering

Components under `src/components/` follow a strict **4-tier composition hierarchy**:

| Tier | Location | Examples | Responsibility |
| :--- | :--- | :--- | :--- |
| **1. Design System Primitives** | `src/components/ui/` (30 files) | `button`, `dialog`, `sheet`, `select`, `tabs`, `table`, `command`, `popover`, `tooltip`, `confirm-dialog`, `sonner` | Accessible, unopinionated Radix UI / shadcn (`new-york`) primitives styled via `cva` and `cn()` (`src/lib/utils.js`) |
| **2. Cross-Cutting Shared Composites** | `src/components/shared/` & top-level `src/components/` | `CommonSidePanel`, `TemplateMapping`, `SlashCommandBar`, `searchableSelect`, `unsaved-changes-dialog`, `file-dropper`, `tagsInput`, `ai-prompt-box`, `loader` | Reusable enterprise patterns shared across multiple modules (slide-over drawers, dynamic template field mappers, slash-command prompt bars, drag-and-drop file ingestion) |
| **3. Application Shell & Guards** | `src/components/` | `AppInitializer`, `AuthGuard`, `LayoutWrapper`, `header`, `PerformanceInstrumenter` | Global lifecycle, authentication gating, chrome rendering, and telemetry |
| **4. Domain Feature Modules** | `src/components/<module>/` (27 directories) | `tabs/`, `metadata/`, `frontOffice/`, `versions/`, `security-groups/`, `public-folders/`, `task-details/`, `registration-admin/`, etc. | Feature-specific views, dialogs, tables, and orchestration bound to their corresponding domain Zustand store |

### Styling & Responsive Architecture (`src/app/globals.css`)
- **Theme Tokens**: Uses Tailwind CSS v4 `@theme inline` mapped to semantic **OKLCH** CSS variables (`--background`, `--foreground`, `--primary`, `--destructive`, `--sidebar-*`, `--chart-*`). Dark mode is explicitly disabled to preserve uniform enterprise visual parity with parent EWS/Corient portals.
- **Container-Query Driven Iframe Adaptation**: Defines named CSS containers (`.metadata-cq-root` / `metadata-panel` and `.metadata-cq-inline`) with `@container metadata-panel (max-height: 520px)` compaction rules so embedded panels adapt gracefully to short split-pane viewports (e.g., 768p hosts) independent of window width.
- **Scoped Rich-Content Isolation**: Encapsulates `.email-html-body` (sanitized HTML emails rendered without iframes) and `.tiptap-editor .ProseMirror` prose rules to prevent style bleed into the rest of the workspace.

---

## 11. Observability & Performance Diagnostics

DocumentWorkspace includes a lightweight, built-in client performance telemetry subsystem (`src/lib/perfDiagnostics.js` + `src/components/PerformanceInstrumenter.jsx`), enabled by default unless `NEXT_PUBLIC_ENABLE_PERF_LOGS="false"`:

- **Lifecycle Checkpoints**: Measures `jsStart` → `rootLayoutMounted` → `firstClientComponentMounted` → `DOMContentLoaded` → `authStart` → `authResolved` → `uiFullyRendered` → `windowLoad`.
- **Browser Paint & Resource Observers**: Subscribes to `PerformanceObserver` for `paint` (`first-paint`, `first-contentful-paint`) and `resource` (capturing duration, TTFB, and transfer size for static chunks and XHR/fetch assets).
- **Network Instrumentation**:
  - Wraps `window.fetch` at module load to capture early bootstrap calls (`config.json`, `DW.labels.*.json`).
  - Hooks into Axios response/error interceptors via `recordApiCall()` to log status, duration, and failure flags.
- **Consolidated Startup Summary**: Emits a structured `[APP-PERF] ===== INITIAL LOAD SUMMARY =====` block once UI hydration completes (`!isLoadingAuth`) or `window.load` fires.

---

## 12. Build, Packaging & IIS Deployment Architecture

The project targets **Windows Server + IIS (via `iisnode`)** supporting multiple side-by-side deployment slots from a single codebase.

```mermaid
flowchart LR
    Env[".env<br/>NEXT_PUBLIC_BASE_PATH_URL<br/>(default: /DocumentWorkspace)"]
    Build["npm run build<br/>1. next build (output: standalone)<br/>2. Post-build IIS PORT patch"]
    Artifact[".next/standalone/<br/>Self-contained Node server + deps"]
    WebCfg["web.config<br/>IIS URL Rewrite -> server.js<br/>Handler: iisnode"]
    Runtime["IIS Virtual Directory<br/>https://host/{basePath}/..."]

    Env --> Build --> Artifact --> Runtime
    WebCfg --> Runtime
```

### Deployment Mechanics
1. **Single Source of Truth for Virtual Path (`next.config.mjs`)**:
   - `const basePath = process.env.NEXT_PUBLIC_BASE_PATH_URL || "/DocumentWorkspace";`
   - Automatically configures `basePath`, `assetPrefix: "${basePath}/"`, `trailingSlash: true` (for predictable IIS directory routing), and a rewrite mapping `/_next/:path*` → `${basePath}/_next/:path*`.
2. **Standalone Build + IIS Named-Pipe Patch (`package.json`)**:
   - `next.config.mjs` sets `output: "standalone"` to produce a minimal traced Node server bundle.
   - Because IISNode injects `process.env.PORT` as a **Windows named pipe** (e.g., `\\.\pipe\...`) rather than an integer port, the `build` script runs an inline Node post-processor that patches `.next/standalone/server.js` so non-numeric `PORT` values are preserved instead of coerced to `NaN` via `parseInt`.
3. **IIS Routing (`web.config` & `server.js`)**:
   - `web.config` registers the `iisnode` handler on `server.js` and rewrites all incoming requests (`/*`) to `server.js`.
   - `server.js` also provides a fallback custom Node HTTP server entrypoint wrapping `next({ dev: false })`.
4. **Runtime Asset Resolution**:
   - All client-side fetches to `/config.json`, `/DW.labels.<lang>.json`, and `/assets/*` prefix `process.env.NEXT_PUBLIC_BASE_PATH_URL` so static assets resolve accurately under any IIS virtual directory.

---

## 13. High-Level Module Landscape

> *This table maps the system's functional domains at an architectural altitude. Individual module internals, component trees, store schemas, and API contracts will be documented in separate per-module `.md` files.*

| Architectural Domain | Module / Capability | Route(s) | Primary Store(s) | Brief Architectural Role |
| :--- | :--- | :--- | :--- | :--- |
| **Core Workspace & Intake** | Document Workspace Shell | `/` | `useStore`, `useFrontOfficeStore` | Primary multi-pane workspace (search, preview, metadata, uploads, collections, AI chat) |
| | Front Office Workspace | `/front-office` | `useFrontOfficeStore`, `useStore` | Law/Front Office folder-driven document intake, upload, and preview workflow |
| **Document Operations** | Document Preview | `/PreviewDocument` | `usePreviewDocumentStore` | Standalone document viewer & download micro-view |
| | Document Metadata Editor | `/metadata` | `useMetadataStore`, `useTemplateMappingStore` | Single/multi-document metadata inspection, template editing, and prompt-driven updates |
| | File Rename | `/file-rename` | `useStore` | Standalone document rename utility micro-view |
| | Move Documents | `/move-documents` | `useMoveDocumentsStore` | Schema-driven cross-client/cross-folder document relocation workflow |
| | Document Sharing | `/document-share` | `useDocumentShareStore` | Share permission management against ThaiServices WebAPI |
| | Document Versioning | `/versions`, `/dfx-versions` | `useDocumentVersionsStore`, `useDfxVersionsStore` | Version history, upload/revert/delete, comment editing, metadata & visual document comparison |
| | Relationship Links | `/links` | `useRelationshipLinksStore` | Folder/document relationship linking and link commenting |
| | Column Profile | `/column-profile` | `useColumnProfileStore` | User-specific DMS grid column visibility configuration |
| **Schema & Data Governance** | Dynamic Fields | `/dynamic-fields` | `useDynamicFieldsStore` | Dynamic field definitions, validation rules, and lookup management |
| | Metadata Fields | `/metadata-fields` | `useMetadataFieldsStore` | Metadata field administration and configuration |
| | Document Templates | `/templates` | `useTemplatesStore`, `useTemplateMappingStore` | Template catalog and field-mapping configuration |
| | External Tables | `/external-tables` | `useExternalTablesStore` | External lookup table configuration and management |
| **Client & Folder Admin** | Client & Folder Management | *(Embedded in Workspace)* | `useClientManagementStore`, `useFolderManagementStore` | Schema-driven OneDrive client onboarding and folder hierarchy CRUD with permissions |
| **Email, Tasks & Public Folders** | Public Email Folders (PEF) | `/publicFolders` | `usePublicFoldersStore` | Exchange Public Folder & Shared Inbox sync administration (table/tile views, sync trigger) |
| | Email Preview | `/email-preview` | `useStore` | Sanitized HTML email and attachment preview micro-view |
| | Email Conversation | `/email-conversation` | `useEmailConversationStore` | Threaded Outlook email history inspection and actions |
| | Task Details | `/task-details` | `useTaskDetailsStore` | Email-linked task management with TipTap rich-text replies, CC recipients, history, and AI chat |
| **Identity, Security & Licensing** | Authentication / Login | `/login` | `useAuthStore` | OAuth auto-redirect handler (Entra ID / Google) |
| | Security Groups | `/security-groups` | `useSecurityGroupsStore` | Security group CRUD, membership assignment, and feature-gated permissions |
| | Teams Management | `/teams` | `useTeamsStore` | Company-scoped team creation and user membership management |
| | User Maintenance | `/user-maintenance` | `useUserMaintenanceStore` | Enterprise user provisioning, status toggling, and group/company assignment |
| | User Information | `/user-information` | `useUserInformationStore` | Read-only/profile view of authenticated user details and group memberships |
| | All Companies & Licensing | `/all-companies` | `useAllCompaniesStore` | Company inventory and license application dialog |
| | License Token Generator | `/token-generator` | `useTokenGeneratorStore` | Package-based license activation token generation and inventory |
| | EWS Registration Admin | `/registration-admin`, `/registration-admin/[id]` | `useRegistrationAdminStore` | Multi-tier customer self-registration review, approval/rejection workflow, and notifications |
| **Platform Utilities** | Localization Editor | `/manage-labels`, `/api/labels` | `useLabelStore` | In-app `en`/`th` label dictionary editor with local filesystem and remote API sync |

---

## 14. Architectural Audit, Technical Debt & Evolution Roadmap

Direct codebase inspection surfaced several concrete architectural defects, security risks, and scalability bottlenecks that should be addressed systematically.

### 14.1 Critical & High-Priority Findings

| ID | Severity | Finding & Evidence | Architectural Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **ARCH-01** | **Critical** | **Missing `setIframeMode` action in `useAuthStore.js`**: `AppInitializer.jsx` (L24, L112) selects and invokes `setIframeMode(true)` when `?iframeEnabled=true`, but `useAuthStore.js` declares `isIframeMode: false` without defining `setIframeMode`. | Calling `?iframeEnabled=true` throws `TypeError: setIframeMode is not a function`, breaking the postMessage iframe auth flow before `iframe-ready` is dispatched. | Implement `setIframeMode: (value) => set({ isIframeMode: value })` in `useAuthStore.js`. |
| **ARCH-02** | **High** | **Fragmented Route Exclusion Lists (6 Copies)**: Child/standalone/auth-bypass route lists are independently hardcoded in `src/lib/constants.js` (`WORKSPACE_EXCLUDED_ROUTES`, `AUTH_EXCLUDED_ROUTES`), `AppInitializer.jsx`, `AuthGuard.jsx`, `useAuthStore.js`, `WindowsAuthProvider.js`, and `header.jsx` (`noHeaderPages`)—with different routes in each list. | Adding or securing a route causes silent regressions (unexpected header chrome, unwanted `fetchUser()` calls, or missing auth enforcement). | Consolidate into a single declarative **Route Manifest** (`src/lib/routeManifest.js`) specifying `{ chrome, skipAuthGuard, skipWorkspaceHydration, skipWindowsInit }` per route prefix. |
| **ARCH-03** | **High** | **Cross-Window & API Security Gaps**:<br>1. `useIframeAuth.js` accepts `postMessage` authentication tokens from **any** `event.origin` without allowlist validation, and `AppInitializer.jsx` / `iframeMessenger.js` post with targetOrigin `"*"`.<br>2. `POST /api/labels` (`src/app/api/labels/route.js`) performs unauthenticated `fs.writeFileSync()` to `public/DW.labels.<lang>.json` with no auth check or schema validation (and may fail or lose edits across IIS standalone redeployments/multi-node farms). | Potential token injection / origin spoofing in iframe mode; unauthorized file tampering on `/api/labels`; non-ephemeral filesystem coupling in production. | Enforce an `allowedParentOrigins` allowlist in `config.json` for `postMessage`; guard or restrict `POST /api/labels` to authorized admin roles (or route writes exclusively through `searchWrapperApi`). |
| **ARCH-04** | **Medium** | **Per-Request Axios Instantiation (`src/services/api.js`)**: Every API call constructs a brand-new `axios.create(...)` instance and re-attaches request/response interceptors. | Unnecessary GC pressure and repeated interceptor allocation on chatty views; no shared connection/interceptor lifecycle. | Introduce a **Memoized Axios Client Pool** keyed by `(serviceKey, baseURL, withCredentials)` that invalidates only when `configs` changes. |
| **ARCH-05** | **Medium** | **Monolithic Core Modules & Client Bundle Bloat**:<br>• `src/lib/constants.js` is **15,693 lines** (largely inline mock datasets bundled into production client JS).<br>• `src/services/api.js` is **4,206 lines** (108 functions in one file).<br>• `src/store/useStore.js` is **1,624 lines** (contains a live bug at L76: `setDefaultUploadTab: (tab) => set({ defaultUploadTab: url })`). | Inflated initial JS bundle size, poor tree-shaking, high merge-conflict surface, and reduced maintainability. | Extract mock data into dev-only lazy fixtures; split `src/services/api.js` into per-domain modules (`src/services/<domain>.api.js`) behind a shared `httpClient.js` barrel; slice `useStore.js` into focused domain slices and fix L76. |
| **ARCH-06** | **Low** | **Repository Hygiene & Quality Tooling**:<br>• Stray duplicate files with leading spaces: `src/app/metadata-fields/ page.jsx` and `src/components/metadata-fields/ metadata-fields-page.jsx`.<br>• Unused `express` dependency & root `jquery.min.js`.<br>• Duplicate `"/versions/"` entry in `header.jsx` `noHeaderPages`.<br>• No TypeScript and no automated test runner (unit/integration/E2E) in `package.json`. | Risk of Next.js build/routing anomalies on case/space-sensitive CI environments; manual regression overhead on multi-module releases. | Remove stray leading-space files and dead artifacts; introduce JSDoc/TypeScript gradual typing for `api.js` & `store/` contracts; add Vitest/Playwright smoke coverage for bootstrap and auth flows. |

### 14.2 Prioritized Evolution Roadmap

```mermaid
flowchart LR
    P0["Phase 0: Stabilization (Immediate)<br/>• Fix missing setIframeMode()<br/>• Fix setDefaultUploadTab() typo<br/>• Remove stray space-prefixed files<br/>• Add postMessage origin allowlist<br/>• Lock down /api/labels"]
    P1["Phase 1: Structural Consolidation<br/>• Unify Route Manifest (replace 6 exclusion lists)<br/>• Pool & memoize Axios instances<br/>• Strip 15k-LOC mock fixtures from prod bundle<br/>• Split api.js into domain service modules"]
    P2["Phase 2: Platform Hardening<br/>• Decompose useStore.js god-store<br/>• Formalize config.json schema + defaults merger<br/>• Add TypeScript / JSDoc contracts<br/>• Establish CI lint + E2E auth/route smoke suite"]

    P0 --> P1 --> P2
```
