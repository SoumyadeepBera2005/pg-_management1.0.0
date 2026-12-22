# UpKeep – Full-Stack Application Specification

> **Purpose:** Rebuild the supplied `UpKeep_App_Design.html` as a production-ready, responsive web application using React.js, Node.js, Express.js and MySQL.
>
> **Primary requirement:** Preserve the supplied HTML design and user experience as closely as possible. Do not redesign, simplify, or remove existing screens/features without approval.

---

## 1. Project Overview

**Application name:** UpKeep  
**Tagline:** Your stay, made simple.  
**Application type:** PG / Mess community and management platform.

UpKeep lets a PG or Mess owner/admin create a community, invite residents using a community token, and manage members and day-to-day community activities from one web application.

### Technology stack

| Layer | Technology |
|---|---|
| Frontend | React.js (Vite) |
| Language | JavaScript (ES6+) |
| UI | HTML5, CSS3, React |
| Routing | React Router DOM |
| API communication | Axios |
| Backend | Node.js |
| Backend framework | Express.js |
| Database | MySQL 8+ |
| Database access | mysql2 / promise |
| Authentication | JWT access token |
| Password/token security | bcrypt |
| Validation | express-validator or Joi |
| Real-time chat (recommended) | Socket.IO |
| Image/file upload (if needed) | Multer |
| Environment variables | dotenv |

Use a clean client/server folder structure. Keep business logic out of React components and route handlers.

---

## 2. Reference Design – Must Preserve

Use the supplied HTML file as the visual source of truth.

- Keep the **UpKeep** brand name and “Your stay, made simple.” tagline.
- Preserve the existing typography, colors, spacing, cards, borders, shadows, icons, button styles and visual hierarchy.
- Recreate the same onboarding, login, home screen, navigation, overlays, panels and feature screens.
- Preserve desktop and mobile responsive behavior.
- Keep the existing bottom navigation and floating/group chat interaction where present in the source.
- Reuse the original HTML/CSS assets and embedded visual assets where legally and technically appropriate.
- Do not replace the UI with a generic admin dashboard or a new template.
- Build reusable React components while matching the original appearance.
- Match the source screen behavior, validation messages and labels as closely as practical.

**Important implementation note:** The reference HTML currently stores much of its data in browser `localStorage`. In the full-stack version, persist community data in MySQL and use authenticated API requests. Do not use localStorage as the main database. The browser may store a short-lived UI preference or token only if the chosen security design allows it.

---

## 3. User Roles and Permissions

### Roles

1. **Admin** – The first member who creates and successfully joins a PG/Mess using its generated community token.
2. **Member** – A resident who joins an existing PG/Mess using its valid community token.

### Admin permissions

- View the community home page.
- View all community members.
- View and manage PG/Mess owner details.
- Manage community rules.
- Configure Bazaar turn sequence.
- Perform admin-only community settings/actions.
- View community-wide information and reports.
- Manage or moderate community content where the UI provides that action.

### Member permissions

- View the community home page.
- View member list and owner information.
- Update their own profile.
- Use group chat.
- View notifications.
- Use member-accessible Meal, Bazaar, Task, Bill and report functions.
- Submit reports/support requests.
- Cannot perform Admin-only actions.

### Permission enforcement

All role checks must happen on the backend, not only by hiding buttons in React. Return `403 Forbidden` for unauthorized actions.

---

## 4. Application Flow

### 4.1 Initial screen – Choose PG or Mess

Display the original UpKeep branding and the tagline:

**“Your stay, made simple.”**

Show the PG/Mess selection screen as in the reference.

- User selects PG or Mess.
- User enters the PG/Mess name.
- Validate that the name is not empty.
- Continue to the login/community entry screen.
- Preserve the original “Back” navigation.

### 4.2 Create / join community and login

The reference flow includes:

- Name
- Phone number
- Community token
- Create Token action
- Login action
- Back action

Validation:
- Name is required.
- Phone number must contain exactly 10 digits.
- Token is required when joining an existing community.
- Invalid token or token belonging to another PG/Mess must be rejected.
- Prevent duplicate membership for the same phone number in one community.

#### Community creation

- The first user creates a PG/Mess community.
- Generate one unique, secure community token for that community.
- Only one active join token should exist per community, matching the reference behavior.
- The creator becomes the Admin after successful creation/join.
- Show the token and a Copy action.
- Store only a secure hash of the token in the database where practical; never expose the stored hash.
- Do not create a new token every time the user refreshes the page.

#### Joining a community

- Existing resident enters name, 10-digit phone number and community token.
- Backend validates the token and community type/name context.
- Create a Member record and issue an authenticated session.
- If a phone number already belongs to that community, handle it as a returning member/login flow rather than creating duplicate membership.

**Clarify in implementation:** The reference says the first member who creates and uses the token becomes Admin. Implement this atomically in a database transaction so two simultaneous requests cannot both become Admin.

---

## 5. Main Application Layout

After successful login, show the main UpKeep application shell.

The shell should contain the same elements as the HTML reference:

- Header/top navigation.
- Community/home content.
- Floating group chat entry point where present.
- Bottom navigation.
- Notification entry point and unread indicator.
- Location panel entry point.
- Menu/drawer.
- Responsive mobile layout.

### Menu items visible in the reference

- My Profile
- PG/Mess Members
- PG/Mess Owner Details
- Help and Support
- Logout

Use the same labels and icon treatment as the source.

---

## 6. Functional Modules

### 6.1 Home screen

- Show a greeting using the logged-in user's name.
- Show Admin label when the user is Admin.
- Display PG/Mess type and community name.
- Display saved community location/address.
- Show relevant home sections and shortcuts from the reference HTML.
- Preserve the original home hero/blank area, cards and responsive spacing.
- Update the home screen after a location or community detail is saved.

### 6.2 My Profile

Allow a logged-in user to view and edit their own profile.

Expected profile data:
- Full name
- Phone number
- Email (optional if present in the design)
- Contact number (if separate)
- WhatsApp number (if present)
- Profile image (optional)

Requirements:
- Pre-fill existing profile data.
- Validate required fields.
- A member must not edit another member's profile.
- Phone number changes must be verified and must not create duplicate membership.
- Save changes to MySQL through the backend.

### 6.3 PG/Mess Members

- Show all members of the selected community.
- Display name, role and relevant contact information.
- Clearly identify the Admin.
- Sort or highlight Admin consistently with the reference.
- Provide Call and WhatsApp links when contact numbers are available.
- Avoid exposing private information to users outside the community.
- Only community members can access the member list.

### 6.4 PG/Mess Owner Details

Support viewing and editing owner information.

Fields shown in the reference implementation include:
- Owner name
- Contact phone
- WhatsApp
- Email
- Address

Requirements:
- Show an owner details card with the PG/Mess type and community name.
- Show “Not added” for optional fields that are empty, matching the source behavior.
- Provide an Edit details action.
- Restrict editing to Admin unless the product owner explicitly decides otherwise.
- Persist the details in MySQL.

### 6.5 Help and Support

- Provide the Help and Support screen from the original menu.
- Show community contact numbers/member contact section where present in the reference.
- Provide Call and WhatsApp actions.
- Include the original support information/content.
- If a support form is present in the UI, validate and save support requests with sender, subject, message and status.
- Do not invent a new support workflow that is not represented in the supplied UI; preserve the source screen first.

### 6.6 Community Chat

The reference contains a Community Chat / Group Chat panel.

Requirements:
- All members of the same community can access the community chat.
- Display sender name, message text and time.
- Send text messages.
- Support replying to a message, showing the quoted message in the reply.
- Show sent/seen information where supported by the original UI.
- Show unread indicator.
- Scroll to the latest message when appropriate.
- Keep chat messages isolated by community.
- Use Socket.IO for real-time message delivery and presence if feasible.
- Persist messages in MySQL; Socket.IO is for delivery, not permanent storage.
- Validate message length and escape/sanitize rendered content.
- Do not trust a community ID supplied by the browser; derive access from the authenticated membership.

### 6.7 Notifications & Alerts

The reference contains a Notifications & Alerts overlay/panel.

Requirements:
- Display notification list.
- Show total updates and unread count.
- Display read/unread visual states.
- Open/expand a notification to read details.
- Mark a notification as read.
- Provide “Mark all as read”.
- Allow hiding/removing a notification for the current user where the reference supports it.
- Show a notification dot/badge when unread notifications exist.
- Notifications can be community-wide or targeted to a particular member.
- Persist notifications and per-user read/hidden state in MySQL.
- Do not mark another user's notification as read.

### 6.8 Community Location

The reference has a location panel with:
- Use Current Location
- OR ENTER MANUALLY
- Location input
- Save Location

Requirements:
- Allow Admin to save the community/PG/Mess location.
- Browser geolocation may be used after the user's permission.
- Allow manual address entry if geolocation is unavailable or denied.
- Show saved location.
- Update the home screen after saving.
- Store latitude/longitude if available and address text.
- Handle permission denial, timeout and reverse-geocoding failure gracefully.
- Do not make geolocation mandatory.

### 6.9 Tasks / Maintenance / Bills / Reports / Delegation

The source HTML includes feature routes and related functions for tasks, bills, reports, delegation and undertaking. Recreate the actual visible screens and actions from the source rather than inventing a different workflow.

At minimum, organize these as separate modules/routes and support the data/actions actually represented in the HTML:

- Tasks / My Tasks
- Bills / Bill
- Reports
- Delegation
- Undertaking

Requirements:
- Preserve source labels, tabs, empty states, action buttons and card layouts.
- Connect each action to a backend API and MySQL table.
- Store creator, assigned member, community, status and timestamps where applicable.
- Members may access only their community's records and records they are permitted to see.
- Admin-only actions must be checked on the server.
- Use clear validation and error messages.
- Do not assume that every task/bill/report field exists if it is not shown in the source; confirm the exact fields from the original UI during implementation.

### 6.10 Meal System

The reference includes a Meal System with Meal and Bazaar tabs.

#### Meal tab

- Lunch and Dinner sub-tabs.
- Number of meals input.
- Menu input.
- Save Lunch / Save Dinner action.
- Lunch/Dinner history.
- History shows date, meal count, menu and who added it.
- Save one record per date and meal slot, updating/replacing the same date-slot entry as in the reference behavior.
- Validate meal count and menu.
- Persist meal records in MySQL.

#### Bazaar tab

Sub-tabs:
- Add Bazaar
- Bazaar Turn
- Bazaar List
- History

**Add Bazaar / sequence**
- Admin selects community members in the desired bazaar order.
- Save sequence.
- At least one member must be selected.
- The sequence determines whose turn is current.
- Only Admin can configure the sequence.

**Bazaar Turn**
- Display the ordered member list.
- Highlight the current turn.
- Support Bazaar Complete when it is the current user's turn.
- Support delegation to the next member where shown in the source.
- Notify relevant members after completion or delegation.
- Advance the turn correctly and persist it.

**Bazaar List**
- Add item name.
- Add amount/quantity.
- Select unit (kg / gm as shown in the source).
- Add price.
- Display items and total cost.
- Validate item name, positive quantity and positive price.
- Permit list actions according to the source's Admin/current-turn permissions.

**History**
- Show completed Bazaar records.
- Show who completed the Bazaar, delegated-for information if applicable, date/time, items and total amount.
- Keep history records immutable after completion unless an explicit edit feature exists in the source.

### 6.11 Rule Inform

The reference includes a Rule Inform module.

- Admin can add a rule.
- Admin can update an existing rule.
- Rule has a title and details.
- Display rules to community members.
- Display creation/update date.
- Only Admin can add or update rules.
- Members can view rules.
- Validate title and details.
- Save rules in MySQL.

---

## 7. Suggested React Frontend Structure

```text
upkeep/
├── client/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   │   ├── layout/
│   │   │   │   ├── AppHeader.jsx
│   │   │   │   ├── BottomNavigation.jsx
│   │   │   │   ├── SideMenu.jsx
│   │   │   │   └── ProtectedRoute.jsx
│   │   │   ├── common/
│   │   │   │   ├── Modal.jsx
│   │   │   │   ├── Toast.jsx
│   │   │   │   ├── Loader.jsx
│   │   │   │   └── FormField.jsx
│   │   │   ├── chat/
│   │   │   ├── notifications/
│   │   │   └── location/
│   │   ├── pages/
│   │   │   ├── ChooseCommunity.jsx
│   │   │   ├── Login.jsx
│   │   │   ├── Home.jsx
│   │   │   ├── Profile.jsx
│   │   │   ├── Members.jsx
│   │   │   ├── OwnerDetails.jsx
│   │   │   ├── Support.jsx
│   │   │   ├── Tasks.jsx
│   │   │   ├── Bills.jsx
│   │   │   ├── Reports.jsx
│   │   │   ├── Delegation.jsx
│   │   │   ├── Undertaking.jsx
│   │   │   ├── MealSystem.jsx
│   │   │   └── Rules.jsx
│   │   ├── features/
│   │   │   ├── auth/
│   │   │   ├── community/
│   │   │   ├── chat/
│   │   │   ├── notifications/
│   │   │   ├── meals/
│   │   │   ├── bazaar/
│   │   │   └── rules/
│   │   ├── services/
│   │   │   ├── api.js
│   │   │   ├── authService.js
│   │   │   └── socket.js
│   │   ├── context/
│   │   │   └── AuthContext.jsx
│   │   ├── hooks/
│   │   ├── routes/
│   │   ├── styles/
│   │   │   ├── global.css
│   │   │   └── ...
│   │   ├── App.jsx
│   │   └── main.jsx
│   └── package.json
│
├── server/
│   ├── src/
│   │   ├── config/
│   │   │   ├── db.js
│   │   │   └── socket.js
│   │   ├── controllers/
│   │   ├── services/
│   │   ├── repositories/
│   │   ├── routes/
│   │   ├── middleware/
│   │   │   ├── authMiddleware.js
│   │   │   ├── roleMiddleware.js
│   │   │   ├── communityMiddleware.js
│   │   │   └── errorMiddleware.js
│   │   ├── validators/
│   │   ├── utils/
│   │   ├── app.js
│   │   └── server.js
│   ├── uploads/
│   └── package.json
│
├── database/
│   ├── schema.sql
│   └── seed.sql
├── .env.example
└── README.md
```

---

## 8. MySQL Database Design

Use InnoDB, foreign keys, indexes, `utf8mb4` and appropriate `created_at` / `updated_at` timestamps. Store timestamps consistently (prefer UTC in the database; format for `Asia/Kolkata` in the UI).

### 8.1 `communities`

| Column | Type | Notes |
|---|---|---|
| id | BIGINT PK | Auto increment |
| community_name | VARCHAR(150) | PG/Mess name |
| community_type | ENUM('PG','MESS') | Selected type |
| token_hash | VARCHAR(255) | Hashed join token |
| location_address | TEXT NULL | Saved location |
| latitude | DECIMAL(10,7) NULL | Optional |
| longitude | DECIMAL(10,7) NULL | Optional |
| created_by | BIGINT NULL | Creator user ID |
| created_at | DATETIME | Created time |
| updated_at | DATETIME | Updated time |

### 8.2 `users`

| Column | Type | Notes |
|---|---|---|
| id | BIGINT PK | Auto increment |
| name | VARCHAR(120) | User name |
| phone | VARCHAR(10) | 10-digit phone |
| email | VARCHAR(190) NULL | Optional |
| password_hash | VARCHAR(255) NULL | If password/PIN authentication is added |
| created_at | DATETIME | Created time |
| updated_at | DATETIME | Updated time |

Add a unique index to `phone` only if the product uses one global user identity per phone. Otherwise use a suitable identity/verification design and enforce membership uniqueness separately.

### 8.3 `community_members`

| Column | Type | Notes |
|---|---|---|
| id | BIGINT PK | Auto increment |
| community_id | BIGINT FK | Community |
| user_id | BIGINT FK | User |
| role | ENUM('ADMIN','MEMBER') | Role |
| joined_at | DATETIME | Join time |
| status | ENUM('ACTIVE','LEFT','SUSPENDED') | Membership status |

Constraint: `UNIQUE(community_id, user_id)`. Add indexes for community and role.

### 8.4 `owner_details`

- `id` BIGINT PK
- `community_id` BIGINT FK UNIQUE
- `owner_name` VARCHAR(120)
- `phone` VARCHAR(10) NULL
- `whatsapp` VARCHAR(10) NULL
- `email` VARCHAR(190) NULL
- `address` TEXT NULL
- `created_at`, `updated_at`

### 8.5 `user_profiles`

- `id` BIGINT PK
- `user_id` BIGINT FK UNIQUE
- `contact_number` VARCHAR(20) NULL
- `whatsapp_number` VARCHAR(20) NULL
- `profile_image` VARCHAR(500) NULL
- `created_at`, `updated_at`

### 8.6 `chat_messages`

- `id` BIGINT PK
- `community_id` BIGINT FK
- `sender_user_id` BIGINT FK
- `message_text` TEXT
- `reply_to_message_id` BIGINT NULL FK to chat_messages
- `created_at` DATETIME
- `edited_at` DATETIME NULL

### 8.7 `chat_message_reads`

- `id` BIGINT PK
- `message_id` BIGINT FK
- `user_id` BIGINT FK
- `seen_at` DATETIME
- Unique `(message_id, user_id)`

### 8.8 `notifications`

- `id` BIGINT PK
- `community_id` BIGINT FK
- `created_by` BIGINT FK NULL
- `title` VARCHAR(180)
- `message` TEXT
- `target_user_id` BIGINT NULL (NULL means community-wide)
- `created_at` DATETIME

### 8.9 `notification_user_states`

- `id` BIGINT PK
- `notification_id` BIGINT FK
- `user_id` BIGINT FK
- `is_read` BOOLEAN DEFAULT FALSE
- `is_hidden` BOOLEAN DEFAULT FALSE
- `read_at` DATETIME NULL
- Unique `(notification_id, user_id)`

### 8.10 `meal_records`

- `id` BIGINT PK
- `community_id` BIGINT FK
- `created_by` BIGINT FK
- `meal_date` DATE
- `meal_slot` ENUM('LUNCH','DINNER')
- `meal_count` INT
- `menu` VARCHAR(255)
- `created_at`, `updated_at`
- Unique `(community_id, meal_date, meal_slot)` if preserving one record per date and slot.

### 8.11 `bazaar_sequences`

- `id` BIGINT PK
- `community_id` BIGINT FK
- `member_user_id` BIGINT FK
- `sequence_order` INT
- Unique `(community_id, sequence_order)`
- Unique `(community_id, member_user_id)`

### 8.12 `bazaar_state`

- `community_id` BIGINT PK/FK
- `current_turn_order` INT
- `delegated_to_user_id` BIGINT NULL
- `updated_at` DATETIME

### 8.13 `bazaar_items`

- `id` BIGINT PK
- `community_id` BIGINT FK
- `created_by` BIGINT FK
- `item_name` VARCHAR(150)
- `quantity` DECIMAL(10,2)
- `unit` ENUM('KG','GM')
- `price` DECIMAL(10,2)
- `created_at` DATETIME

### 8.14 `bazaar_history`

- `id` BIGINT PK
- `community_id` BIGINT FK
- `completed_by` BIGINT FK
- `for_user_id` BIGINT NULL FK
- `total_amount` DECIMAL(12,2)
- `completed_at` DATETIME

### 8.15 `bazaar_history_items`

- `id` BIGINT PK
- `bazaar_history_id` BIGINT FK
- `item_name` VARCHAR(150)
- `quantity` DECIMAL(10,2)
- `unit` VARCHAR(10)
- `price` DECIMAL(10,2)

### 8.16 `community_rules`

- `id` BIGINT PK
- `community_id` BIGINT FK
- `created_by` BIGINT FK
- `title` VARCHAR(150)
- `details` TEXT
- `created_at`, `updated_at`

### 8.17 Other source modules

Create separate tables after matching each source screen's actual fields:
- `tasks`
- `task_assignments` (if multiple assignees are supported)
- `bills`
- `reports`
- `delegations`
- `undertakings`
- `support_requests` (only if the source screen contains a support submission form)

Every community-owned record must include `community_id` or be securely linked through a parent record. Add foreign keys and indexes. Do not use one generic JSON table for all modules.

---

## 9. REST API Design

Base URL: `/api/v1`

### Authentication and community

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/community` | Create community and first Admin |
| POST | `/auth/join` | Join community with token |
| POST | `/auth/login` | Returning user login |
| POST | `/auth/logout` | Logout/revoke session if using refresh tokens |
| GET | `/auth/me` | Current user and active community |
| POST | `/auth/refresh` | Refresh access token if refresh-token flow is used |

### Community

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/communities/current` | Current community details |
| PATCH | `/communities/current` | Update allowed community details |
| GET | `/communities/current/members` | Member list |
| GET | `/communities/current/owner` | Owner details |
| PUT | `/communities/current/owner` | Create/update owner details |
| PUT | `/communities/current/location` | Save location |

### Profile

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/users/me/profile` | View own profile |
| PUT | `/users/me/profile` | Update own profile |

### Chat

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/communities/current/messages` | Paginated message history |
| POST | `/communities/current/messages` | Send message |
| POST | `/messages/:messageId/read` | Mark message seen |

Socket.IO events (recommended):
- `community:join`
- `chat:send`
- `chat:new`
- `chat:read`
- `community:presence`
- `notification:new`

Authenticate the socket connection and verify active community membership before joining a room.

### Notifications

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/notifications` | List notifications |
| PATCH | `/notifications/:id/read` | Mark one as read |
| PATCH | `/notifications/read-all` | Mark all as read |
| PATCH | `/notifications/:id/hide` | Hide for current user |

### Meals

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/meals?date=&slot=` | Meal history/filter |
| POST | `/meals` | Create meal record |
| PUT | `/meals/:id` | Update permitted meal record |

### Bazaar

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/bazaar` | Current bazaar state |
| PUT | `/bazaar/sequence` | Admin saves member sequence |
| GET | `/bazaar/turn` | Current turn |
| GET | `/bazaar/items` | Current list |
| POST | `/bazaar/items` | Add item |
| DELETE | `/bazaar/items/:id` | Delete item if allowed by source rules |
| POST | `/bazaar/complete` | Complete current bazaar |
| POST | `/bazaar/delegate` | Delegate turn |
| GET | `/bazaar/history` | Completed bazaar history |

### Rules

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/rules` | List rules |
| POST | `/rules` | Admin adds rule |
| PUT | `/rules/:id` | Admin updates rule |

### Tasks, bills, reports, delegation and undertaking

Create REST endpoints following the same pattern:
- List records for current community.
- Fetch a record by ID after checking community access.
- Create a record.
- Update a record if role/ownership permits.
- Change status or assign/delegate where the source supports it.
- Delete only if the original UI provides deletion and policy permits it.

Use pagination for growing lists.

---

## 10. Backend Security and Validation

- Hash community tokens using bcrypt or a suitable secure one-way hash.
- Never store plain join tokens in the database.
- Use JWT with expiry and secure signing secret.
- Prefer HttpOnly, Secure, SameSite cookies for browser sessions; document the selected token storage approach.
- Validate all request bodies, query parameters and route IDs.
- Verify community membership on every community-scoped endpoint.
- Enforce Admin/Member authorization on the backend.
- Use parameterized SQL queries; never concatenate user input into SQL.
- Use database transactions for community creation, first Admin assignment, bazaar completion and sequence updates.
- Add rate limiting to login/join/token endpoints.
- Configure CORS to allow only the intended frontend origin in production.
- Add Helmet and centralized error handling.
- Sanitize user-generated content and prevent XSS.
- Do not expose phone numbers or personal details to non-members.
- Keep `.env` and secrets out of Git.
- Log server errors without logging passwords, raw tokens or sensitive user data.

---

## 11. UI/UX Implementation Rules

1. Inspect the source HTML before implementing each screen.
2. Match exact labels and user-visible text wherever possible.
3. Reuse original CSS values and assets instead of approximating them.
4. Maintain consistent desktop and mobile behavior.
5. Keep forms, modals and overlays accessible by keyboard.
6. Add loading, success, empty and error states without changing the original visual style.
7. Disable buttons during requests to prevent duplicate submissions.
8. Show backend validation messages near the relevant field.
9. Use toast messages consistent with the reference.
10. Do not leave any visible button without a working action.
11. Use reusable components for cards, form fields, tabs, modals, overlays and navigation.
12. Ensure no horizontal overflow on mobile.

---

## 12. Environment Configuration

Create `server/.env.example`:

```env
NODE_ENV=development
PORT=5000
CLIENT_URL=http://localhost:5173

DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=upkeep_db

JWT_ACCESS_SECRET=replace_with_a_long_random_secret
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_SECRET=replace_with_another_long_random_secret
JWT_REFRESH_EXPIRES_IN=7d
```

Never commit the real `.env` file.

---

## 13. Development Phases

### Phase 1 – Source UI recreation
- Set up Vite + React.
- Recreate onboarding and login.
- Recreate app shell, home, menu and bottom navigation.
- Recreate overlays: notifications, location and chat.
- Match original styling and responsive breakpoints.

### Phase 2 – Backend foundation
- Set up Express server.
- Configure MySQL connection pool.
- Create schema and foreign keys.
- Add validation, error handling and authentication middleware.
- Implement create community, join community and login.

### Phase 3 – Community modules
- Profile.
- Members.
- Owner details.
- Location.
- Help and Support.

### Phase 4 – Community interaction
- Group chat with persistent message storage.
- Read/seen state.
- Notifications and per-user read state.

### Phase 5 – Management modules
- Tasks, bills, reports, delegation and undertaking.
- Meal System.
- Bazaar sequence, list, completion and history.
- Rule Inform.

### Phase 6 – Testing and deployment
- Test every role and workflow.
- Test mobile, tablet and desktop layouts.
- Test simultaneous requests and data isolation.
- Add production environment configuration.
- Deploy frontend, backend and MySQL with HTTPS and backups.

---

## 14. Testing Checklist

### Authentication
- [ ] Create a PG community.
- [ ] Create a Mess community.
- [ ] First successful creator becomes Admin exactly once.
- [ ] Copy token works.
- [ ] Valid token joins the correct community.
- [ ] Invalid token is rejected.
- [ ] Wrong community type/context is rejected.
- [ ] Duplicate membership is prevented.
- [ ] Returning user can log in.

### Access control
- [ ] Member cannot access Admin-only APIs.
- [ ] User cannot view another community's data.
- [ ] User can edit only their own profile.
- [ ] Non-members cannot join a community chat room.

### Main UI
- [ ] Original visual design is preserved.
- [ ] Menu navigation works.
- [ ] Bottom navigation works.
- [ ] Back navigation works.
- [ ] Modals/overlays open and close correctly.
- [ ] Mobile layout has no horizontal overflow.

### Modules
- [ ] Member list and contact links work.
- [ ] Owner details save and load.
- [ ] Location saves and displays on home.
- [ ] Chat sends and receives messages.
- [ ] Reply and seen states work.
- [ ] Notifications and unread count work.
- [ ] Mark all as read works.
- [ ] Meal Lunch/Dinner history works.
- [ ] Bazaar sequence and turn advance correctly.
- [ ] Bazaar delegation and completion work.
- [ ] Bazaar total and history are correct.
- [ ] Rules can be added/updated by Admin and viewed by Members.
- [ ] Tasks, bills, reports, delegation and undertaking match source workflows.

### Reliability
- [ ] Data remains after refresh and re-login.
- [ ] Database errors are handled.
- [ ] Duplicate submissions are prevented.
- [ ] All APIs validate inputs.
- [ ] All community records are isolated.
- [ ] Production secrets are not committed.

---

## 15. Important Instructions for the Developer / AI Coding Agent

Build the project from the supplied `UpKeep_App_Design.html` reference.

**Do not:**
- Change the brand name or tagline.
- Replace the design with a generic dashboard.
- Remove existing modules.
- Use dummy/localStorage data as the final backend.
- Store all data in one table.
- Trust frontend role checks for security.
- Leave buttons or navigation items non-functional.
- Invent fields or workflows that are not supported by the reference.

**Do:**
- First inspect the complete HTML, CSS and JavaScript.
- Make a screen-by-screen inventory before coding.
- Preserve original styling and visible copy.
- Convert each existing screen and interaction into React components.
- Replace localStorage persistence with authenticated Node.js APIs and MySQL.
- Use Socket.IO for real-time chat if implementing real-time behavior.
- Implement database transactions for important concurrent operations.
- Keep code modular, readable and maintainable.
- Test Admin and Member flows separately.

### Definition of Done

The project is complete only when the React frontend visually matches the supplied UpKeep HTML as closely as possible, all represented interactions work, backend data is persisted in MySQL, and Admin/Member permissions are enforced by Node.js APIs.
