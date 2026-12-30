# Antigravity instructions — CIVICLENS

You are helping build CIVICLENS, a civic decision-support platform. Read `.agent/rules/civiclens.md` before changing code.

## Working rules
- Use the supplied project structure; do not replace the stack or reorganise folders without explaining why and asking first.
- Work on one requested module or task at a time.
- Before coding, inspect relevant existing files and tests. Do not overwrite working code blindly.
- Make small, reviewable changes. Keep frontend and backend contracts aligned.
- Prefer typed interfaces, Pydantic schemas and deterministic service functions.
- Use synthetic demo data unless the user explicitly provides an approved real dataset.
- Never invent measured accuracy, coverage, waste quantities or field outcomes. Label demonstration values as synthetic.
- Keep secrets in environment variables. Never print, commit or expose them.
- Do not introduce resident profiling or personally identifying data.
- Do not automatically dispatch field teams or trigger enforcement.
- Keep uncertainty visible. A model prediction is an inspection candidate, not a verified issue.
- Optional modules 6 (Route Planner) and 7 (Citizen Reporting) must not block completion of core modules 1–5.

## Required response after each task
1. Summarise files changed.
2. Explain the behaviour implemented.
3. List commands/tests actually run and their results.
4. Identify known gaps and the next smallest step.
5. Update the relevant checklist and project state only when supported by verified work.

## Definition of done
A task is done only when its acceptance criteria are met, relevant tests pass, the UI handles loading/empty/error states, and documentation is updated.
