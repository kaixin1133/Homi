# PROJECT_CONTEXT.md — Homi

## 1. Project Overview

- **Project Name:** Homi
- **Brand Display Name:** homi.
- **Tagline:** Make room for better living.
- **Project Title:** Homi — An Intelligent Shared Living Management Application for University Students.
- **Application Type:** Mobile-first Progressive Web Application (PWA).
- **Target Users:** University students living in shared rented houses, apartments or off-campus accommodation.
- **Platform:** Web (mobile-first, responsive desktop), installable on compatible Android and iOS devices.

**Project Objective:**

Develop a reliable, user-friendly application that helps roommates manage shared expenses, distribute household responsibilities fairly, coordinate shared resources and reduce unnecessary conflicts. The application must be accessible through a live website URL and support installation on compatible Android and iOS devices.

## 2. Problem Statement

University students living in shared accommodation commonly experience:

- Unfair distribution of electricity and water bills.
- Forgotten payments and outstanding household expenses.
- Unequal distribution of household chores.
- Conflicting academic schedules and household responsibilities.
- Disagreements regarding shared facilities and household rules.
- Difficulties managing shared purchases and assets.
- Complicated financial settlements when roommates move out.

Homi centralises these activities into a single application while improving transparency, fairness and accountability.

## 3. Complete System Scope

The following modules will be implemented incrementally, only when instructed through subsequent prompts.

### Module 01 — Authentication and Household Management
- User registration and login.
- Create or join a household using an invitation code.
- Household member management.
- Administrator and member permissions.

### Module 02 — Home Dashboard
- Personal outstanding balance.
- Upcoming payment deadlines.
- Pending household chores.
- Household notifications.
- Quick access to primary functionalities.
- Household activity overview.

### Module 03 — Expense Management
- Create, edit and manage household expenses.
- Categorise expenses.
- Record the person who paid.
- Upload receipt attachments.
- Set payment deadlines.
- Track payment and settlement status.

### Module 04 — Smart Utility Split
Allocation methods:
- Equal split.
- Custom amount split.
- Percentage split.
- Weighted split.
- Occupancy-based split.
- Hybrid fixed and variable cost split.

Transparent calculation breakdowns; allocated amounts must always reconcile with the original expense amount.

### Module 05 — Payment and Settlement Tracking
- Track individual outstanding balances.
- Record payment confirmations.
- Maintain payment history.
- Calculate simplified settlement transactions.
- Prevent duplicate settlement records.

The application records payments but does not process actual financial transactions.

### Module 06 — Budget Simulator
- Estimate monthly household expenses.
- Simulate different spending scenarios.
- Calculate estimated individual contributions.
- Compare allocation methods.
- Visualise household expenditure breakdowns.

### Module 07 — Smart Chore Management
- Create recurring and one-time household tasks.
- Assign deadlines and estimated workload.
- Allocate contribution points.
- Track pending, completed and overdue tasks.
- Maintain household task history.

### Module 08 — Intelligent Chore Allocation
- Allocate tasks based on member availability.
- Consider previous household contributions.
- Consider task difficulty and workload.
- Avoid assigning tasks to unavailable members.
- Provide understandable explanations for suggested assignments.
- Allow manual adjustments with appropriate approval.

### Module 09 — Chore Exchange
- Submit household task exchange requests.
- Compare task contribution points.
- Accept or reject exchange requests.
- Update task ownership after mutual approval.
- Prevent conflicting or duplicate exchanges.
- Maintain exchange history.

### Module 10 — Student Lifestyle Mode
Modes: Normal, Exam, Assignment, Semester Break, Internship / Away.

- Allow members to request temporary responsibility adjustments within a specified date range.
- Changes affecting other household members require appropriate approval.

### Module 11 — Shared Asset Management
- Record jointly purchased household items.
- Track purchase prices and ownership contributions.
- Record mutually agreed current asset values.
- Calculate proposed ownership buyout amounts.
- Maintain asset ownership history.

### Module 12 — Shared Facility Booking
- Register shared household facilities.
- Create facility reservations.
- Display available booking periods.
- Prevent overlapping reservations.
- Modify or cancel reservations.

### Module 13 — Household Rules and Voting
- Submit household rule proposals.
- Approve or reject proposals.
- Configure approval requirements.
- Record agreed household rules.
- Maintain voting and amendment history.

Financial obligations and changes affecting individual rights require approval from affected members.

### Module 14 — Shared Shopping and Supplies
- Create shared shopping lists.
- Record required household supplies.
- Assign purchasing responsibilities.
- Track purchased and outstanding items.

### Module 15 — Maintenance Reporting
- Report household maintenance issues.
- Attach photographs where appropriate.
- Assign responsible members.
- Track issue status and resolution history.

### Module 16 — Move-out Settlement
- Calculate outstanding expenses.
- Record confirmed refundable deposits.
- Calculate agreed asset buyout amounts.
- Include approved repair expenses.
- Generate final settlement breakdowns.
- Provide a move-out checklist.
- Record member approvals.

### Module 17 — Household Analytics
- Visualise monthly household expenses.
- Display payment completion rates.
- Display chore completion rates.
- Analyse household contribution distribution.
- Generate rule-based insights.
- Provide historical household summaries.

### Module 18 — Profile and Settings
- Manage personal profiles.
- Configure household preferences.
- Manage member availability.
- Configure notification preferences.
- Manage account and household settings.

### Module 19 — PWA and Deployment
- Mobile-responsive application interface.
- Web application manifest.
- Application icons.
- Installable PWA configuration.
- Appropriate service worker configuration.
- Production deployment.
- Reliable access through a public URL.

## 4. Core Innovation

Homi differentiates itself through the combination of:

1. Transparent and flexible expense allocation.
2. Workload-based household task balancing.
3. Contribution-based chore exchanges.
4. Student-specific academic lifestyle adjustments.
5. Shared asset ownership management.
6. Integrated move-out settlement calculations.
7. Rule-based household analytics.

## 5. Technical Constraints

Use deterministic algorithms and business rules for core functionality. The core system must not depend on:

- External AI APIs.
- Machine learning model training.
- External datasets.
- IoT hardware.
- Online payment gateways.
- Third-party calendar integrations.

Do not describe ordinary calculations as machine learning or generative AI. Any optional AI functionality must be implemented separately and must not interrupt the core system if unavailable.

## 6. Technology Stack (Approved — do not change without explicit approval)

| Area | Technology |
|---|---|
| Frontend | React, Vite, TypeScript |
| Styling | Tailwind CSS, reusable accessible UI components |
| Backend | Supabase |
| Database | PostgreSQL |
| Authentication | Supabase Auth |
| File Storage | Supabase Storage |
| Icons | Lucide React |
| Data Visualisation | Recharts |
| Testing | Vitest, Playwright |
| PWA | Vite PWA integration |
| Deployment | Vercel |
| Version Control | Git and GitHub |

Rules:
- Inspect the existing project environment before installing dependencies.
- If any service credentials or configuration are unavailable, report the missing requirements clearly. Do not fabricate credentials or pretend the service is connected.

## 7. UI/UX Design System

**Design direction:** professional, modern, minimalist mobile application suitable for everyday use by university students.

**Colour Palette:**

| Role | Colour | Hex |
|---|---|---|
| Primary | Forest Green | `#183B32` |
| Secondary | Sage Green | `#64896B` |
| Light | Light Mint | `#E3EBD9` |
| Background | Cream | `#F6F7F3` |
| Accent | Amber | `#E9B969` |
| Surface | White | `#FFFFFF` |

**Typography:** Inter or Plus Jakarta Sans, with a clear and consistent hierarchy.

**Design Requirements:**
- Mobile-first responsive design.
- Clean and consistent visual hierarchy.
- Comfortable spacing.
- Accessible colour contrast.
- Consistent rounded components.
- Reusable interface components.
- Clear labels and understandable navigation.
- Touch-friendly buttons.
- Loading, empty, success and error states.
- Responsive desktop layout.

**Avoid:**
- Excessive animations.
- Unnecessary gradients.
- Overcrowded dashboards.
- Inconsistent colour usage.
- Decorative elements that interfere with functionality.
- Non-functional buttons.
- Placeholder functionality presented as completed functionality.

## 8. Application Navigation

Five primary bottom navigation tabs on mobile:

**Home**
- Dashboard.
- Upcoming payments.
- Upcoming tasks.
- Household notifications.

**Finance**
- Expenses.
- Smart Utility Split.
- Payment tracking.
- Budget simulator.
- Move-out settlement.

**Chores**
- Household tasks.
- Intelligent task allocation.
- Chore exchange.
- Contribution tracking.
- Student lifestyle modes.

**Household**
- Shared assets.
- Facility booking.
- Household rules.
- Shopping lists.
- Maintenance reporting.

**Profile**
- Personal profile.
- Household members.
- Account settings.
- Application preferences.

Use suitable secondary navigation within each primary section. Maintain consistent navigation across all modules.

## 9. Business Logic and Data Integrity Requirements

**Monetary calculations:**
- Currency: Malaysian Ringgit (MYR).
- Use integer sen or an appropriate fixed-precision decimal representation.
- Avoid floating-point rounding inconsistencies.
- Reject invalid or negative values where inappropriate.
- Ensure allocated amounts reconcile with the total expense.
- Handle rounding differences deterministically.

**Household-related records:**
- Must belong to a valid household.
- Accessible only to authorised members.
- Record relevant creation and modification timestamps.
- Maintain consistent relationships between records.

**Scheduling functionality:**
- Use valid date and time ranges.
- Prevent overlapping facility reservations.
- Respect approved member availability.
- Handle cancelled or modified records correctly.

**Timezone:** Asia/Kuala_Lumpur for displaying household dates and deadlines.

## 10. Development Rules

For every implementation prompt:

1. Read PROJECT_CONTEXT.md and DEVELOPMENT_PROGRESS.md.
2. Inspect existing project files before modifying them.
3. Implement only the functionality requested in the current prompt.
4. Preserve all previously implemented and working features.
5. Reuse existing components, utilities and database structures.
6. Avoid unnecessary dependencies and architectural changes.
7. Do not create duplicate pages, functions or database tables.
8. Connect functionality to the actual database when required.
9. Do not substitute hardcoded sample data for working functionality.
10. Keep demonstration data separate from real user records.
11. Ensure all implemented buttons, forms and navigation elements function correctly.
12. Implement appropriate input validation and error handling.
13. Protect household records using authentication, authorisation and appropriate database access policies.
14. Never expose privileged database credentials or API secrets in frontend code.
15. Never commit environment files containing secrets.
16. Never execute interactive terminal commands such as vim or `git rebase -i`.
17. Do not commit or push changes unless explicitly instructed.
18. Run relevant tests, type checking and build verification.
19. Fix defects introduced by the current task.
20. Report actual verification results honestly.
21. Clearly identify incomplete features, missing credentials and technical blockers.
22. Do not claim that untested functionality has passed testing.
23. Do not automatically proceed to another development task.

When existing documentation conflicts with a new explicit instruction, report the conflict and follow the approved updated requirement.

## 11. ILMUcode Working Instructions

- Use available ILMUcode skills when explicitly appropriate: `/tdd` for test-driven development and functionality verification, `/audit` for security and implementation reviews, `/polish` for interface refinement.
- When instructed to analyse an image, use an image-compatible model such as ilmu-glm-5.3-flash rather than a text-only model.
- Do not assume that code changes have been committed or pushed automatically.
- Keep implementation tasks focused and manageable.

## 12. Documentation Files

- **PROJECT_CONTEXT.md** (this file) — approved project information, scope, architecture, business rules, design system and development constraints.
- **DEVELOPMENT_PROGRESS.md** — current development stage, completed tasks, pending tasks, modified files, testing status, known issues, external configuration requirements, outstanding technical blockers. Updated after each development task.
- **README.md** — eventually contains project installation, configuration, execution, testing and deployment instructions.

## 13. Task Completion Report Format

After each implementation task, provide a concise report containing:

- Task implemented.
- Files created.
- Files modified.
- Functionality completed.
- Tests executed.
- Actual test results.
- Build and type-check results, where applicable.
- Known issues.
- Manual configuration required.
- Whether the task is ready for review.

Do not proceed to the next module automatically.
