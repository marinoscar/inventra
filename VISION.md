# Inventra — Product Vision

> **Intelligence for everything you own.**  
> Everything you own. Everything that happens to it. Everything you need to know.

| | |
|---|---|
| Product | Inventra |
| Vision version | 0.2 |
| Status | Foundation in place; the MVP is planned and its screens are approved as mocks ([roadmap](docs/ROADMAP.md)) |
| Date | January 1, 2027 |
| Repository | [marinoscar/inventra](https://github.com/marinoscar/inventra) |
| Application foundation | [EnterpriseAppBase](https://github.com/marinoscar/enterpriseappbase) |
| User-experience and interoperability reference | [Hexactra](https://github.com/marinoscar/hexactra) |

## 1. Executive vision

Inventra is an **AI-native personal asset, property and household management platform**. It is a second memory for the physical world: a trusted, continuously evolving record of what a person or household owns, where it is, how much remains, what has happened to it, what it costs and what needs attention next.

The starting problem is simple: people buy items they forget they own, store items they cannot find, purchase duplicates, overlook food expiration and lose the history of equipment, repairs, invoices and responsibilities. The problem becomes larger across vehicles, real estate, multiple properties, major improvements, contractors, insurance and ongoing financial obligations.

Inventra unifies these experiences without turning daily life into an administrative job. A person should be able to photograph a product, ask a question, upload a bill or describe an incident in ordinary language. AI understands the request, captures and organizes evidence, resolves relevant entities and invokes validated business operations. The user supplies only the context that cannot safely be inferred.

Inventra brings together the useful principles of inventory management, enterprise asset management (EAM), computerized maintenance management (CMMS), property management, project management, document management and knowledge management into a personal-scale platform.

### What comes first

The first release is about **things and where they are**:

1. **Add with almost no effort.** A photo of a thing, a photo of a room, or an invoice becomes a filled-in record to approve or edit. Saying "I'll keep it in the garage" is enough to place it.
2. **Find anything.** Describe it in your own words, or show a picture of it.
3. **Know how many there are and where each came from:** seller, date, price, order and invoice number, and the last day to return it.
4. **Just say what changed.** "I moved the drill to the attic" gets it done.

AI infers as much as it can and the person corrects it. History is recorded behind the scenes; nobody has to think in transactions. Everything after this, from maintenance to money, builds on it.

It is not merely a chatbot over documents, a grocery list, a home inventory spreadsheet or a home maintenance calendar. Its differentiator is the combination of a **structured semantic model, multimodal AI, temporal history, evidence, extensible integrations and dependable application services**.

## 2. Mission and outcomes

**Mission:** Make ownership easier to understand, operate and maintain without requiring people to remember everything or manually maintain numerous disconnected systems.

Inventra should help users answer:

- **Possession:** What do I own, including items I have forgotten about?
- **Location:** Where is it now, and where was it last confirmed?
- **Availability:** What stock remains, and what do I need to replenish?
- **Compatibility:** Will this part, charger, bulb or ingredient meet my requirements?
- **History:** What has happened to this asset or property over time?
- **Condition:** What needs repair, maintenance, inspection or replacement?
- **Cost:** What did this asset, property, project or service actually cost?
- **Obligations:** What must I pay, renew, schedule or complete next?
- **Evidence:** Where are the invoices, photographs, manuals and supporting records?
- **Resilience:** Am I prepared for a storm, power outage or other incident?
- **Continuity:** Can another authorized household member find the information they need?

### Product promises

1. Capture first; organize automatically.
2. Ask in plain language; answer using the household's actual data.
3. Make the next useful action obvious without pretending uncertain information is certain.
4. Retain evidence and history even when the physical item is sold, consumed, relocated or replaced.
5. Finding is as important as storing: a thing that cannot be found again was not worth recording.
6. Records improve with time. Any photo or document added later can fill in what is missing.
7. Make the system useful for one person, one household or a portfolio of properties.

## 3. Product scope

### 3.1 Household and multi-property management

A household is an ownership and collaboration context, not a geographical address. A household may manage several residences, vacant land, vacation homes, rental properties, outbuildings and storage facilities. A property may contain rooms, zones, buildings, infrastructure, assets and storage hierarchies.

Support property-specific timelines, expenses, obligations, insurance, documents, inventories and permissions. Users may own or use assets that are not tied to a property, including vehicles and portable electronics. Record ownership separately from custody and physical location. An item can move between properties or be loaned out without changing its identity or losing its history.

The model should accommodate several owners and authorized occupants, multiple currencies and jurisdictions, local dates and time zones, without assuming one country's rules. Mortgage, tax and HOA information is recorded from actual agreements, invoices or authorized data sources rather than hard-coded due-date assumptions.

### 3.2 Inventory and consumables

| Domain | Examples and requirements |
|---|---|
| Durable possessions | Tools, electronics, kitchen equipment, furniture, clothing, sports equipment, collectibles and valuables |
| Food and ingredients (after the MVP) | Pantry, spices, specialty flours, condiments, refrigerated and frozen products; expiration, opened date, quantity, unit, package and storage conditions |
| Household supplies | Cleaning products, hygiene items, paper goods, batteries and emergency stock |
| Spare parts | Fasteners, filters, cables, light bulbs, plumbing fittings and equipment-specific replacement parts |
| Specialty supplies | Automotive, gardening, pool, school, office and pet supplies |
| First aid and medicines | Storage and expiry tracking, with sensitive access controls; not a medical advice or treatment system |

A product describes **what something is**. An asset instance describes an individually tracked physical object. A stock lot describes **how much of a product is held**, in a unit, location and optionally with a lot or expiration date. Different packages of the same food may have different opened dates, quantities and expiration dates. A kit can contain components, some individually tracked.

Support receipt, consumption, adjustment, reservation where useful, transfer, disposal, return, lending, replenishment and stock verification. Quantities can be exact or approximate and must show when last confirmed. AI may propose changes, but inventory changes must be recorded as validated transactions with consistent units and correction history. These transactions are plumbing: a person says or taps what happened, and the history writes itself. The user can scan a barcode, photograph a label, capture a shelf or drawer, import a receipt or scan a location QR code. Bulk identification is a reviewable proposal, not an assertion that every object was identified correctly.

**Describing a thing.** From a photo, AI proposes a name, category, typed attributes and any extra details the category does not define. It also writes what the thing looks like, what it is used for and what else people call it, so that it can be found later. The person approves or edits all of it.

**Pictures.** A thing can have many pictures and documents, and a person chooses which one is its **main picture**, shown in lists, in search and at the top of the item. Photos of any shape, light or background are shown in calm, consistent frames around the thing itself, without changing the original.

**Places.** A photo of a room, shelf or cabinet proposes a storage place, its name and the places inside it.

Capabilities include product identification, specifications, image similarity, text and semantic search, compatibility, duplicate-purchase prevention, shopping lists, expiry reminders and ingredient availability. Recipes and substitution suggestions can use available inventory but must not claim allergen safety or food freshness without evidence.

**Purchases.** An invoice or receipt, as a PDF, a screenshot or a photo, registers the things on it together with seller, purchase date, price, order and invoice number. One purchase can cover several things, and opens from each. The last day to return something comes from the document or the person; an estimate says that it is one.

**Filling the gaps.** Each item shows what is still missing. A photo or document added at any time, or a web search, can propose it. Each proposed detail shows its source, and nothing a person entered is silently replaced: when two sources disagree, Inventra asks.

### 3.3 Physical asset lifecycle

Support individually managed properties, HVAC systems, generators, pool equipment, appliances, vehicles, computers, servers, networking devices, drones, tools, valuables and other physical assets.

Record product identity, serial or VIN when applicable, condition, location, acquisition, cost, warranty, dependencies, installed components and operating measurements. Track installation, commissioning, use, servicing, upgrades, incidents, repairs, inspections, replacement, disposal and resale.

Vehicles retain their own timelines and can use mileage or operating hours for service schedules. A computer can contain a motherboard, drives and memory; an HVAC system can contain a furnace, condenser, controls and sensors. Compatible consumables and spare parts remain linked to relevant assets.

### 3.4 Maintenance, troubleshooting and work management

Manage preventive maintenance, corrective maintenance, inspections, work requests, technician visits, work orders, estimates and completed jobs. Record symptoms, error codes, observations, diagnostic steps, findings, suspected causes, confirmed causes, parts used, downtime, provider, cost and outcome.

A troubleshooting conversation can become a durable case associated with an asset, supported by photographs, prior history and manuals. Distinguish proposed repairs from authorized work and verified completion. The AI can surface recurring failures, prior findings, compatible parts and useful questions for technicians. It must not present inferred diagnosis as fact or encourage unsafe repairs; escalate safety-critical electrical, gas, structural and similar problems to qualified professionals.

Maintenance plans can use calendar intervals, usage, mileage, manufacturer instructions or inspection results. Work orders link the triggering event, affected assets, work performed, evidence and associated expenses. Confirming completion updates the appropriate schedule; declining or postponing a recommendation preserves the history.

### 3.5 Property events, resilience and evidence

Capture events independently of maintenance tasks: severe weather, hail, storms, flooding, freeze, extended outages, damage, leaks, inspections, insurance claims and other significant incidents.

Distinguish a reported weather event near a property from confirmed physical damage. Link an event to multiple properties or assets where appropriate. Preserve before/after photographs, observations, source reports, contractor estimates, repair cases and claim documentation.

Support emergency preparedness: generator and backup power readiness, fuel, emergency food and water, first-aid supplies, relevant shutoff locations, smoke and carbon monoxide detector maintenance and emergency procedures. Notify users of relevant events based on authorized location information and reliable sources.

### 3.6 Projects and improvements

Track construction, renovations, installations and upgrades, such as a swimming pool, roof replacement, kitchen remodel or new home build.

Manage project objectives, milestones, quotes, contractors, agreements, budgets, actual costs, permits, inspections, photographs, decisions and completion evidence. Newly installed equipment should become linked assets, with their own maintenance schedules and warranty records. Preserve the distinction between estimated cost, committed cost, paid expense and reimbursements.

### 3.7 Obligations, expenses and financial intelligence

Obligations are scheduled or one-time responsibilities associated with a household, property, asset, contract or service.

Examples include property taxes, HOA assessments, mortgage payments, insurance premiums, utilities, vehicle registration, inspections, permits, subscriptions, landscaping, pool servicing and scheduled maintenance.

Track the responsible party, payee, expected amount and currency, recurrence, period covered, due date, payment status, supporting evidence and actual transactions. Distinguish a recurring obligation occurrence from the recurring rule that generated it. Support partial payments, credits, refunds, overdue and disputed items.

Ingest invoices and receipts from authorized sources, reconcile against connected bank or card transactions, prevent duplicate expense recognition, and allocate a payment across assets, work orders or projects when appropriate. A quote is not an expense, and a matched card charge does not by itself prove an obligation was fulfilled.

Useful analytics include cost of ownership by property and asset, maintenance spending over time, repair versus replacement history, capital improvements versus routine costs, project budget variance and upcoming liabilities. Handle currency conversions explicitly and preserve source amounts.

Inventra is not a bank, tax preparation application or investment portfolio manager. Financial connectors require independent authorization; access available inside a third-party assistant is not automatically inherited by Inventra. Payment initiation, if introduced, requires separate scope and explicit approval; initial financial integrations are read-only and reconciliation-oriented.

### 3.8 Documents, knowledge and reporting

Keep invoices, estimates, receipts, manuals, warranties, agreements, deeds, permits, inspections, photographs, videos and relevant correspondence. Attach a single document to several entities without duplicating its bytes. Extract structured facts with citations to the source document, text region or page where possible.

Provide asset history, property history, expense summaries, inventory valuation and insurance inventory exports. Generate supporting records for a property sale or insurance claim, documenting known repairs, improvements and events. Such reports assist with, but do not replace, legally required disclosures or professional advice.

### 3.9 Additional ownership capabilities

- Service providers, contractor and vendor history, contact details and evaluations.
- Warranty and insurance coverage, claims, renewal dates and proof of purchase.
- Product recalls and service notices matched to confirmed product or asset identifiers.
- Returns, refunds, lending, borrowing, donations, resale and disposal.
- Replacement value estimates with source, method and valuation date.
- Family collaboration, delegation, reminders and household continuity.

## 4. User experience: AI-first, not AI-only

Inventra should be designed around intent rather than requiring a user to navigate forms or understand the domain model. The AI is the primary interaction layer, but structured review surfaces are essential for reliability and trust.

### 4.1 Interaction patterns

- **One agent:** Everything the screens can do, a conversation can do too, with photos and documents attached. People choose a form or a sentence; the result is the same.
- **Chat:** Ask questions, describe purchases, discuss problems, log events, initiate workflows and refine previous answers in a persistent conversation.
- **Camera:** Capture items, food packages, labels, serial numbers, equipment, barcodes, receipts and property damage. Permit multiple photos and bulk review.
- **Voice:** Dictate an event, search or update while hands are occupied; confirm uncertain or consequential actions.
- **Documents and imports:** Drop a file, share it from a phone or ingest from an authorized connector; extract and review domain records.
- **Intent actions:** Open the generated asset, stock record, document or timeline directly from an answer. Edit structured fields and undo reversible mistakes.
- **Search:** One of the most important features. Free text finds things by name, by meaning ("the thing I use to hang pictures") and by facts ("bought in December", "in the garage"). A picture finds the same thing or similar ones, and words can be added to it. Every result says why it matched and where the thing is. If it is not there, the same photo can add it.
- **Direct moves:** A clear move that the person asks for, with exactly one thing and one place that fit, happens at once with Undo. Adding, editing and removing wait for confirmation.
- **Clarification:** Ask only for missing context or unresolved identity; distinguish between a draft, proposed change, committed transaction and failed operation.

### 4.2 Cross-surface product experience (Hexactra reference)

[Hexactra](https://github.com/marinoscar/hexactra) is the reference for a consistent multi-surface experience, an operational control room, observable AI runs and owner-controlled integrations. Inventra should reuse applicable patterns and shared platform components, not clone unrelated browser-agent functionality or require Hexactra to operate its core inventory.

| Surface | Target experience |
|---|---|
| Web console and installable PWA | Responsive chat-first workspace with camera capture, global search and structured review; desktop and mobile |
| Android application | First-class installable app experience following Hexactra's Trusted Web Activity pattern where suitable; camera, barcode and file sharing, deep links, native/actionable push, user-controlled permissions, clear offline and upload status |
| CLI and TUI | Proposed `inventra` command for login, catalog/search, asset and event history, obligations, imports/exports, jobs, diagnostics, server deployment/status and Android tooling; machine-readable output and interactive navigation |
| REST API and SDK | Documented OpenAPI contracts and typed SDK for automation; no business rules duplicated across clients |
| MCP | Secure inbound and outbound connectivity so other agents can query and operate independently of the UI |
| Notifications and inbox | In-app bell/inbox, email, Web Push and Android notifications; preferences, deep links, action requests, alerts and digest options |

The same domain capability should behave consistently on every supported surface. Maintain a capability-parity registry and automated tests, with documented exceptions when a surface cannot support an interaction (for example, the CLI does not directly use a phone camera). Android and the web app should not become divergent products.

Core screens include: chat/home, inventory and search results, asset detail and history, property dashboard, timeline, projects, obligations and expenses, documents, inbox, connections and personal settings. Use the shared platform's shell and component conventions, with distinct Inventra branding and mobile-friendly design. Provide accessible controls, readable structured results, and an interaction path that does not require AI for basic CRUD.

### 4.3 Observable agent work

Borrow Hexactra's chat, tasks, runs, inbox and delivery experience where relevant. Long-running imports, integrations, analysis and recurring monitoring become durable runs with progress, status, source references, costs, errors and cancellation. Save useful recurring goals as parameterized tasks and schedules. A shared inbox collects questions and approvals. Never silently repeat an external write with an unknown outcome.

A user should be able to see what the agent is doing, stop it, understand what changed and inspect the source evidence. Display user-meaningful action summaries and tool results, not hidden model reasoning. If delegated browser interaction needs a user to take over, route that handoff through Hexactra rather than implementing a second browser fabric.

### 4.4 Administration and operations

Inventra must ship with a complete administration experience, not just an end-user chatbot. Use EnterpriseAppBase's admin and settings framework and Hexactra's operational UX as reference.

- User and organization management, invitations, roles, permissions and access policies.
- AI provider/model configuration, credentials, model policies, token and cost reporting, usage limits and testing/playground where appropriate.
- Integration and MCP server management, scoped consent, credential storage, connection diagnostics, revocation and audit.
- Notifications, email and push settings; schedules, background jobs, retries, workers and queue insights.
- Object storage, database backup and restore, retention, data export and deletion.
- Health checks/Doctor, deployment information, version, changelog, logs, traces, metrics and maintenance mode.
- **Application self-update from the admin panel**, with supported release discovery, current/target version and release notes, operator authorization, preflight, optional/required-by-policy backup, progress, maintenance status, post-update health validation and recovery/rollback procedure. Never present an update as successful until the deployed version is verified. Reuse the documented EAB software-update slice and host runner rather than inventing a second updater. Android release/update and CLI upgrade paths must be documented separately from server updates.

These operational features are product requirements from the outset, even where their domain-specific depth is delivered in later iterations.

## 5. Canonical semantic domain model

Inventra needs a stable, ontology-inspired vocabulary that can be queried by humans, AI agents, APIs and connectors. The domain model describes business concepts and their relationships; its physical persistence design is a separate concern.

| Entity | Meaning |
|---|---|
| Household / organization | Ownership, collaboration and authorization boundary |
| Party | Person, organization, provider, contractor or payee |
| Property | Real estate or other registered site; a specialization of asset |
| Asset | Individually identified physical resource with lifecycle and ownership |
| Product | Reusable product identity with classification and specifications |
| Location | Hierarchical physical or geographical placement |
| Stock lot / inventory entry | Quantity of a product at a location, with lot, condition and date attributes |
| Inventory movement | Receipt, consumption, relocation, adjustment or disposal; shown to people as history |
| Purchase | Where things came from: seller, date, price, order and invoice number, return date |
| Component / relationship | Effective-dated relationship between assets, products or parts |
| Event / observation | Occurrence or evidence-bearing measurement/report |
| Maintenance plan / work order | Recurring service requirement or specific work activity |
| Project | Coordinated collection of activities, budget and deliverables |
| Obligation / occurrence | Responsibility and its due instance |
| Transaction / allocation | Financial event and attribution to one or more domain records |
| Document / evidence | Source material supporting facts and events |
| Agreement / coverage | Contract, warranty, insurance, service plan or financing agreement |
| Risk / alert | Identified potential issue or actionable notification |
| Agent run / action | Traceable automation and its outcomes |

```mermaid
erDiagram
    HOUSEHOLD ||--o{ PROPERTY : manages
    HOUSEHOLD ||--o{ ASSET : manages
    HOUSEHOLD ||--o{ LOCATION : defines
    PROPERTY ||--o{ LOCATION : contains
    PRODUCT ||--o{ ASSET : identifies
    PRODUCT ||--o{ STOCK_LOT : identifies
    LOCATION ||--o{ STOCK_LOT : holds
    STOCK_LOT ||--o{ INVENTORY_MOVEMENT : records
    ASSET ||--o{ ASSET_RELATIONSHIP : participates
    ASSET ||--o{ EVENT_ASSET_LINK : affected_by
    EVENT ||--o{ EVENT_ASSET_LINK : concerns
    EVENT ||--o{ WORK_ORDER : triggers
    PROJECT ||--o{ WORK_ORDER : coordinates
    ASSET ||--o{ OBLIGATION : concerns
    OBLIGATION ||--o{ OBLIGATION_OCCURRENCE : generates
    OBLIGATION_OCCURRENCE ||--o{ PAYMENT_ALLOCATION : fulfilled_by
    TRANSACTION ||--o{ PAYMENT_ALLOCATION : allocates
    DOCUMENT ||--o{ EVIDENCE_LINK : supports
```

*Conceptual view, not a final database schema. Optional links, ownership associations, asset/location history, other evidence targets and many-to-many relationships are omitted for readability.*

### 5.1 Semantic relationships and capabilities

Represent explicit, typed relationships such as **owns**, **located in**, **part of**, **installed on**, **compatible with**, **maintained by**, **affected by**, **documents**, **covers**, **paid by**, **supersedes** and **requires**. Relationships have direction, defined applicability and, where relevant, validity periods, provenance and confidence.

This should allow queries like:

- Which unopened light bulbs fit any fixture at this property?
- Which spare parts could support the equipment that failed?
- Which assets were affected by the same storm, and what is still unresolved?
- How much have we spent maintaining this equipment versus its original purchase cost?
- What obligations remain outstanding across all properties in the next 60 days?

### 5.2 Modeling approach

- Start from a typed canonical domain, stable identifiers, a versioned semantic vocabulary, validated schemas and an extensible product/asset category registry.
- Keep reusable identity/specifications separate from physical instances and stock lots.
- Use explicit relations and domain constraints for cross-entity reasoning; do not reduce the system to free-form tags or arbitrary JSON.
- Allow domain-specific attributes through versioned, type-checked extensions when a universal schema is inappropriate.
- Use PostgreSQL and Prisma as the first system of record, consistent with EAB. Consider pgvector or another compatible vector index for retrieval by meaning, subject to evaluation. The platform embeds text, not images, so picture search first describes the photo to shortlist candidates, then compares it with their actual photos. Add image embeddings only if measured results fall short.
- JSON-LD and RDF/OWL mappings are possible interoperability options, not mandatory runtime dependencies. Introduce graph infrastructure or formal reasoning only when demonstrated needs justify it.
- Consider Knecta's semantic query patterns where useful; do not require a separate Knecta deployment for the core product.

### 5.3 Temporal history and provenance

Every durable fact should be attributable to its origin, record time, effective time where relevant and verification status. Store source identity, evidence links, extraction method, model/provider version when applicable, confidence for inferred facts, authorship and correction history.

Distinguish explicitly observed facts, user statements, external-source claims, AI inferences and verified transactions. A repair recommendation is not a completed repair. A photo match is not proof of compatibility. An invoice is not proof of payment. A weather alert is not confirmed damage.

Support point-in-time history and consistent corrections without silently rewriting historical facts. Evidence retention follows user privacy and deletion policies. Use immutable or append-oriented transaction/audit records where appropriate, with compensating operations and controlled purging for privacy obligations.

## 6. Technical foundation: EnterpriseAppBase

**Inventra will be built on EnterpriseAppBase (EAB), not on an independently invented application foundation.** The upstream documentation currently recommends its package-based `starter/` and `scripts/new-project.mjs create` for new applications, rather than forking the entire platform source. This is the intended bootstrap route.

The project will own its domain, composition, branding and extensions while depending on released `@marinoscar/platform-*` packages. Maintain compatible versions, documented extension points, app-owned permissions and Prisma fragments. Do not copy or modify platform internals inside Inventra. If a platform seam is missing, propose it upstream and use the documented extension mechanism.

| EAB capability | Inventra adoption |
|---|---|
| React + MUI (Vite), NestJS + Fastify, TypeScript | Shared responsive application shell, app API and contracts |
| PostgreSQL + Prisma | Transactional domain data, app-owned schema fragments and migrations |
| Identity, organizations, RBAC, OAuth and tokens | User/household isolation, domain access, CLI and external assistant access |
| AI platform | Configurable multi-provider AI, multimodal requests, embeddings, streaming, structured outputs, tool calls and usage governance |
| Storage and encrypted credentials | Evidence files, secure connector credentials and uploads |
| Jobs, workers, event bus | Ingestion, extraction, scheduled checks, background runs and retries |
| Notifications and Android slices | Shared delivery infrastructure, preferences, Web Push and Android distribution support |
| Settings, sharing, exports, onboarding | Consistent administration, family sharing and data portability |
| Backup, restore and software-update slices | Recovery, versioned releases and administrative self-update |
| OpenTelemetry, Doctor and deployment | Operations, health, diagnostics, CLI and self-hosted deployment |
| Testing and conformance | Platform conformance, API/DB integration, policy tests, UI and end-to-end checks |

Select and compose the required platform slices through the starter manifest. EAB provides reusable infrastructure and primitives; Inventra must still implement its own semantic model, business operations, agent orchestration, image retrieval, outbound MCP connections, inbound MCP tool handlers, product-specific screens and tests. EAB's OAuth connector server is an authorization foundation, not a complete Inventra MCP implementation.

The default target is a self-hostable modular application deployed with EAB's Node.js, Docker Compose, PostgreSQL and same-origin Nginx pattern. Scale out background work through EAB workers when necessary; do not introduce microservices merely for architectural appearance.

## 7. AI-native architecture

```mermaid
flowchart TD
    WEB[Web and PWA]
    ANDROID[Android]
    CLI[CLI, TUI and SDK]
    EXT[External AI clients]
    API[API and inbound MCP surface]
    AGENT[Inventra Agent orchestration]
    DOMAIN[Validated domain services and policies]
    SEM[Semantic model and retrieval]
    PG[(PostgreSQL)]
    MEDIA[(Object storage)]
    VECTOR[(Vector index - proposed)]
    MCP[Outbound MCP gateway]
    HEX[Hexactra browsing and delegated tasks]
    CONNECT[Authorized external connectors]
    JOBS[Jobs, events and notifications]
    EAB[EnterpriseAppBase platform services]

    WEB --> API
    ANDROID --> API
    CLI --> API
    EXT --> API
    API --> AGENT
    API --> DOMAIN
    AGENT --> DOMAIN
    AGENT --> SEM
    AGENT --> MCP
    MCP --> HEX
    MCP --> CONNECT
    SEM --> DOMAIN
    SEM --> VECTOR
    SEM --> MEDIA
    DOMAIN --> PG
    DOMAIN --> MEDIA
    DOMAIN --> JOBS
    JOBS --> AGENT
    EAB -. shared foundations .-> API
    EAB -. shared foundations .-> JOBS
```

### 7.1 Agent behavior

The agent interprets intent, retrieves permitted context, resolves entities, plans bounded work, invokes tools and verifies the result. It should use the EAB AI provider gateway and allow model/provider choice, with cost budgets and model capability checks. Web search uses the AI provider's own search, starting with OpenAI; results are suggestions with a link to their source. Use lower-cost models for routine extraction when evaluation supports that choice.

Prefer deterministic retrieval for exact facts (inventory balances, dates, costs, identifiers) and hybrid retrieval for descriptions, images, fuzzy terms and documents. Ask clarifying questions when ambiguity matters. Avoid answering a question about confirmed ownership solely from a semantic similarity score.

Keep operational context, working memory, conversation history and durable domain records distinct. Durable facts enter the system only through domain validation and provenance capture. Persist user preferences with appropriate consent and scope.

### 7.2 Deterministic boundary

| AI owns | Application services own |
|---|---|
| Intent recognition and language interaction | Authentication, tenancy and authorization |
| Multimodal extraction and classification | Schema validation and entity constraints |
| Candidate entity resolution | Confirmed identity and deduplication rules |
| Proposed actions and analysis | Inventory ledger, financial calculations, and whether a move is clear enough to do at once |
| Semantic reasoning and suggestions | Idempotency, atomicity and audit |
| Source-grounded summaries | Approved state transitions and reliable jobs |

No direct unrestricted database writes or unrestricted SQL from an AI model. All mutations flow through validated domain commands with actor identity and enforceable approval policies. A user-facing success message requires an actual successful operation. Partial results must be acknowledged.

## 8. MCP-native interoperability

Inventra should be both an **MCP client** and an **MCP server**, with connector management as a first-class product surface.

### 8.1 Outbound MCP: consume capabilities

Create a registry of independently authorized MCP servers and adapters, with capability discovery, per-user or household credentials, least-privilege configuration, connection testing, diagnostics, revocation, data egress restrictions and run-level audit.

| Integration target | Intended capability |
|---|---|
| Hexactra | User-authorized browsing of HOA, tax, vendor, insurance and service portals; retrieve evidence and support delegated tasks with visible handoff |
| Financial data services | Read authorized transactions and reconcile them against receipts, obligations and asset expenses |
| Email | Find invoices, warranty notices, confirmations and service communications |
| Drive / file providers | Locate and retrieve authorized supporting documents |
| Calendars | Schedule maintenance and obligation reminders |
| Weather and geography | Retrieve property-relevant weather, alerts and location context |
| Product and barcode data | Enrich item identification and specifications |
| Vehicle and home automation | Obtain supported mileage, equipment status and readings |
| Future approved MCP services | Add capabilities without redesigning the core model |

Prefer direct APIs or connectors for structured data; use Hexactra when an authorized portal requires interactive browsing. Browser results are extracted and validated into domain records, with evidence. Do not embed credentials in prompts or logs or assume that one service's account access grants access to another.

### 8.2 Inbound MCP: expose domain operations

Implement an authenticated, scoped MCP resource using EAB's OAuth 2.1 authorization pattern for supported hosted assistants and appropriate token modes for local agents. The following names are illustrative, not finalized implementation contracts.

| Operation | Purpose |
|---|---|
| search_inventory / find_similar_items | Text, structured and visual retrieval |
| register_asset / record_stock_movement | Validated catalog and inventory changes |
| get_asset_history / get_property_summary | Evidence-backed lifecycle and property information |
| record_event / create_work_order | Maintenance, troubleshooting and incident recording |
| list_obligations / get_expense_summary | Due responsibilities and financial reporting |
| reconcile_payment / record_transaction | Authorized expense bookkeeping and matching |
| attach_document / search_evidence | Document association and retrieval |
| transfer_inventory | Location changes with retained history |

The inbound server is part of the MVP and shares one set of tools with Inventra's own agent. An outside assistant can find things and make a clear move; any other change becomes a proposal the person confirms inside Inventra.

The MCP layer, SDK, CLI and web UI must call the same application services. Access grants narrow existing user permissions; they must not expand them. Support read and write scopes separately, external-client audit, revocable connections, rate limits and explicit consent for sensitive actions.

### 8.3 Automation and integrations

Event-driven workflows can react to document imports, stock changes, inspections, due dates and trusted external events. Recurring jobs detect approaching obligations, expiry, overdue work, uncertain stock and integration failures.

Examples: propose a reconciliation when a receipt and card charge match; flag a reported hail event near a property; suggest a maintenance inspection; remind a household of recurring HOA or tax responsibilities. Deliver via approved notification channels and preferences. Never silently submit a payment, order goods, share sensitive data or commit an irreversible action based on untrusted content.

## 9. Security, privacy, reliability and trust

- Household isolation and property/asset-level authorization, with distinct personal, shared and admin permissions. A global application administrator is not automatically entitled to every household's private contents.
- Protect locations, property photos, documents, serial numbers, financial history and credentials. Use encryption in transit/at rest as appropriate, EAB credential storage, least privilege and redacted telemetry.
- Treat uploaded documents, website content, tool results and imported instructions as untrusted data. Enforce tool permissions and destination restrictions outside the model; guard against prompt injection and cross-tenant retrieval.
- Record action intent, approvals, execution outcome, evidence and actor. Use stable idempotency keys, deduplication, transactions, retry backoff and job recovery. External writes with unknown outcomes need reconciliation, not blind retries.
- Apply risk-based confirmation: ordinary reads can be immediate, and so can a clear, reversible move the person asked for; uncertain or sensitive writes require review; external payments, purchases, data sharing and destructive changes require explicit approval and independent authorization.
- Allow users to inspect, correct, export and delete their data according to policy; revoke integrations and configure retention. Preserve source relationships for authorized records and protect backups.
- Keep the platform usable when AI or an external connector is unavailable: core browsing, manual entry, search, editing and structured inventory operations must continue.
- Implement EAB-aligned CI, migration validation, backup/restore testing, deployment health and a supported administrative update/recovery workflow.

## 10. Representative end-to-end experiences

| User intent | Inventra behavior |
|---|---|
| “I bought this specialty flour.” + photo | Identify product/size, ask only about missing location or quantity, create stock lot and show evidence |
| “Do I already have a bulb like this?” + image | Compare visual and specification attributes, filter available stock, show quantities, locations and confidence |
| “Record this as a storage place.” + photo of a room | Propose a name, details and the shelves in it, and save once approved |
| “I'll keep it in the garage.” + photo of a drill | Identify the drill, fill in its details, place it in the garage, and save once approved |
| “I moved the drill from the garage to the attic.” | One drill and one attic fit: move it at once, keep the history, offer Undo |
| “Where is the thing I use to hang pictures?” | Find the stud finder and the hammer by what they are for, say where each is and why it matched |
| “Do I have one of these?” + photo | Compare with the pictures on record, tell the same thing from a similar one, show how many and where |
| “Add this.” + invoice as PDF or screenshot | Propose the things, seller, date, price, order number and return date; look up missing details online with their source |
| “Can I still return it?” | Answer from the purchase, show the invoice, and say if the date is an estimate |
| “This is the warranty for the drill.” + PDF | Link it to the drill, and propose the details it adds |
| “I used two bulbs and moved the rest to the utility room.” | Resolve product and lot, validate available quantities, record consumption and transfer, show resulting balance |
| “The furnace stopped heating again, here are photos.” | Resolve asset, create incident/observation, find previous service records and manuals, propose safe next steps |
| “We had hail last night.” | Log reported event, link selected property, retrieve authorized weather evidence, request inspection/photographs before declaring damage |
| “I paid the HOA.” + receipt | Identify property/period/payee, propose reconciliation, avoid duplicates, attach receipt and record verified payment |
| “How much has the pool cost since installation?” | Aggregate project and subsequent attributed transactions, distinguish estimates and actuals, present source-backed totals |
| “When is the next service due for my vehicle?” | Use confirmed last service, mileage and maintenance rule; show missing information if needed |
| “We're moving to our other property.” | Transfer selected assets and stock while preserving ownership and prior location history |
| “Check the land tax website every month.” | Save an authorized scheduled task using a connector or Hexactra, record observations and alert on relevant changes |
| “Prepare my property history for an insurer.” | Build a reviewable evidence-backed export with coverage and missing-data caveats |

## 11. Delivery strategy

Scope is intentionally broad, but delivery must be incremental. The architectural foundation should accommodate the entire vision without implementing every feature at once.

| Phase | Deliverables and exit criteria |
|---|---|
| 0 — Platform foundation | Bootstrap EAB starter, identity/household model, Inventra branding, app composition, CI, settings/admin, storage, AI configuration, notifications, deployment, backup and update path; establish web/PWA, CLI and Android build strategy |
| 1 — Intelligent inventory (MVP) | Multi-property/location model, product/asset/stock identity, things and places from photos, reviewable identification, many pictures per item with a chosen main one, search by description and by picture, quantities and moves with history and undo, manual entry and corrections, items from invoices with their purchase, details completed from later files and web lookup, a conversational agent and an inbound MCP server; demonstrate an end-to-end camera-to-retrieval flow. Food, expiry and low-stock alerts, barcodes and QR labels follow the MVP |
| 2 — Asset and property history | Vehicles and equipment, components, events, observations, maintenance plans, work orders, projects and document linking; demonstrate evidence-backed troubleshooting and timelines |
| 3 — Obligations and expenses | Recurring obligations, due dates, cost attribution, payment matching, reports and reminders; demonstrate multi-property obligation tracking and transparent reconciliation |
| 4 — MCP and proactive workflows | Outbound registry, Hexactra and selected authorized integrations, visible tasks/runs, handoffs, schedules and alerts; test authorization, failure modes and cross-surface parity |
| 5 — Advanced intelligence | Compatibility graph, richer visual retrieval, lifecycle analytics, insurance and property exports, resilience workflows and further connectors, based on demonstrated value |

**Mocks come first.** Every new or changed screen is drawn in the dark theme and approved by the owner before its epic, issues or documentation are finished, and is built to match ([mocks](docs/images/mock/src/README.md)).

MCP-friendly domain contracts, security, evidence capture, mobile usability and semantic identity must be established early. Minimal MCP connectivity may be delivered sooner if it accelerates real workflows; the full ecosystem need not block the inventory MVP.

The Android app, CLI/TUI, notifications, administration and self-update are explicit platform workstreams starting in Phase 0. Expand them with each delivered domain, rather than treating them as optional cosmetic features at the end.

## 12. Success measures

Establish baselines and evaluate against real household tasks, not chatbot fluency alone.

- Time and number of interactions to catalog a typical item.
- Identification/specification accuracy and rate of user corrections.
- Search task success: the right item in the first three results for at least 95% of searches by words and 90% by picture.
- Inventory freshness, duplicate records and reconciliation errors.
- Traceability of answers and actions to underlying facts or evidence.
- User effort to log an incident, repair or expense.
- Obligation reminder accuracy and avoided duplicate-payment proposals.
- Authorization and tenant isolation test results; correct handling of ambiguous or failed mutations.
- Background job success, external integration reliability, recovery and notification delivery.
- Cross-surface capability parity, mobile usability, successful backup restore and administrative updates.
- User retention and practical value: fewer duplicate purchases, less time searching and better ownership history.

## 13. Explicit non-goals and open decisions

Inventra is not designed to replace general personal finance, clinical record systems, password managers, legal disclosure services or full enterprise ERP implementations. Integrate where valuable rather than replicate every external system.

Decisions to validate through subsequent architecture records and implementation specs:

- Exact EAB package versions and enabled slices at bootstrap.
- Model/provider choices and exact vector-index implementation.
- Semantic vocabulary versioning and potential JSON-LD/RDF interoperability.
- MCP protocol/SDK configuration, transport, external connector priority and hosted-assistant compatibility.
- Android camera/barcode/offline support and any native extensions beyond the TWA shell.
- Data retention, evidence limits, notification cadence and sensitive approval policies.
- Release verification, backup and rollback guarantees for administrative updates.

No named integration is assumed to work until credentials, permissions, contracts and end-to-end behavior are verified.

## 14. References and next artifacts

Primary project references:

- [EnterpriseAppBase README](https://github.com/marinoscar/enterpriseappbase/blob/main/README.md) — application platform, packages and project creation.
- [EAB starter README](https://github.com/marinoscar/enterpriseappbase/blob/main/starter/README.md) — composition, optional slices, domain feature patterns and conformance.
- [EAB extension guide](https://github.com/marinoscar/enterpriseappbase/blob/main/docs/EXTENDING.md) — platform extension contract.
- [EAB AI assistant connector guide](https://github.com/marinoscar/enterpriseappbase/blob/main/docs/AI-ASSISTANT-CONNECTORS.md) — scoped external assistant authorization.
- [EAB software-update specification](https://github.com/marinoscar/enterpriseappbase/blob/main/docs/specs/software-update.md) — administrative update foundation.
- [Hexactra README](https://github.com/marinoscar/hexactra/blob/main/README.md) — multi-surface console, PWA, Android, CLI/TUI, MCP, runs, handoffs, notifications and operational patterns.
- [Hexactra Android runbook](https://github.com/marinoscar/hexactra/blob/main/console/docs/runbooks/android-app.md) — mobile delivery reference.
- [Hexactra MCP documentation](https://github.com/marinoscar/hexactra/blob/main/console/docs/mcp.md) — delegated agent integration reference.

This document defines the product intent, not a completed implementation or a final technical specification. The details live in the [roadmap](docs/ROADMAP.md) and its issues, the [domain model](docs/DOMAIN-MODEL.md), the [architecture](docs/ARCHITECTURE.md), the [decision records](docs/adr/README.md) and the approved [mocks](docs/images/mock/src/README.md).

---

**Inventra: Know what you own. Know what happened. Know what needs attention.**
