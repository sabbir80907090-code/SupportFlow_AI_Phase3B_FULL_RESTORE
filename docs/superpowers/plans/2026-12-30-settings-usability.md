# Settings usability implementation plan

Goal: Make the existing Settings page compact and usable on phones and desktop, without changing any access, identity, notification, invitation, or courier backend behavior.

Design: Keep account and workspace identity visible in a compact card; show the device notification switch directly. Collapse Team and Courier controls into clear, accessible category rows with live summary status, using native details so forms are not discarded on collapse. Keep sensitive management actions confined to the same owner/admin permissions. Use short courier rows and a focused setup dialog rather than long inline forms. Do not claim courier verification/booking is available.

- [ ] Add JSX render tests for Settings category labels, default collapsed state, role restrictions, state status and modal setup wiring.
- [ ] Extract WorkspaceSettings, remove duplicated generic heading, retain scoped identity and existing notification component.
- [ ] Update team and courier layout; retain mutation handlers, confirmation and errors; preserve invitation draft through collapse.
- [ ] Verify test suite, typecheck, build, and actual dashboard with synthetic workspace at phone/tablet/desktop sizes; exercise category navigation, role permissions, courier opening/cancel, form error, and no horizontal overflow.
- [ ] Publish feature branch and PR; verify preview, request production approval.
