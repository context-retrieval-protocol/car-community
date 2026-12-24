# Accessibility

The portal aims at WCAG 2.2 level AA (requirement N11): everything works by keyboard, and status is never shown by colour alone.

## How it is checked

- **Every pull request:** page and component tests find elements by their role and accessible name, as assistive technology does, so a control without a name fails its test.
- **Each release:** a pass over every page and dialog, signed in as an administrator so every control shows, at 1280 and 390 pixels wide. Each view is checked with axe-core against WCAG 2.0, 2.1 and 2.2 A and AA. The first Tab stops are checked to land on visible elements with a visible focus indicator. Console errors are checked too.

Automated checks find only part of what WCAG covers. Screen-reader use and zoom to 400% have not yet been tested by a person.

## Pass for v0.1.0 (2026-12-24)

These 25 views were checked, each at 1280 and 390 pixels:

| Views | Result |
| --- | --- |
| **Discovery pages:** Authorities, and an authority's Overview, Endpoints, Semantic model, History and Description; a withdrawn authority; an authority not found | No violations |
| **Other pages:** Domains, Connect an agent, Registrations, Register, Namespaces, Reviews, Review a change, Audit log, Access, Settings, Sign-in failed, Page not found | No violations |
| **Dialogs:** Change status, Record verification, Add domain, Add namespace, Assign a role | No violations, after one fix (below) |

**Fixed in this pass:** a date field (Expires, and Planned withdrawal date) showed no focus ring when reached by keyboard. Chromium focuses the field's inner parts, which `:focus-visible` on the input does not match. A date field now shows the ring whenever any of its parts has focus.
