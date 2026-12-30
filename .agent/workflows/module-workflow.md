# Module workflow

When asked to implement a CIVICLENS module:

1. Read `README.md`, `AGENTS.md`, the applicable checklist in `checklists/`, and the current `guide-docs/guide-state.md`.
2. Inspect the existing code and tests. Summarise current state and gaps.
3. Confirm ambiguous product decisions with one focused question; otherwise state reasonable assumptions.
4. Write/update `guide-docs/discover/requirements/requirements.md` and `guide-docs/discover/plans/execution-plan.md`.
5. Implement the smallest vertical slice, keeping contracts typed and demo data synthetic.
6. Add or update tests for business logic, API behaviour and important UI states.
7. Run relevant tests, lint/type checks and build commands. Report exact output; never claim unrun checks.
8. Update the module checklist only for verified items.
9. Append a dated entry to `guide-docs/audit.md` and update `guide-docs/guide-state.md`.
10. Do not start the next module until the user approves or requests it.
