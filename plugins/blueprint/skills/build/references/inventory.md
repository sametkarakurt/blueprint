# Project inventory

Record representative paths or line numbers where helpful. Prefer established patterns across active code over isolated usages. Use inspection to identify test and build commands. Avoid installs and builds during the inventory.

## Frontend

- Visual foundations. Palette for primary, secondary, background, surface, text, border, success, warning, and error. Dark mode, font, type scale and weights, spacing, radii, shadow, icons, and imagery.
- Reusable components. Primary, secondary, plain, and danger buttons and sizing. Fields, cards, list rows, modal or bottom sheet, tabs, top bar and back button, toast, badge, spinner or skeleton.
- Layout. Navigation, router, screen entry points, padding, header structure, primary action, scrolling and safe areas, target device widths. One representative screen per applicable type, such as list, detail, form, or dashboard.
- Behavior and copy. Loading, empty, error, offline, success, and delete confirmation. Language and form of address, date and number formats, currency, animation, haptics, touch targets, contrast, and large text.
- Code conventions. Framework, styling and theme locations, API data and state management, forms, shared components, and feature module layout.

## Backend

- Stack, layers, placement of a new endpoint, and a representative endpoint.
- URL naming and versioning, response shape, error codes, pagination, validation, and authorization.
- Database access and migrations, logs, environment configuration, and feature flags.

## Shared

- API client and shared types. Workspace layout, absolute paths of actual Git repositories and their responsibilities, branch and commit conventions.
- Project instructions, areas requiring approval, definition of done, and commands for lint, typecheck, targeted and full tests, build, preview or app launch, and project-specific audits.
