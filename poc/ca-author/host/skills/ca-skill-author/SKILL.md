---
name: ca-skill-author
description: Create, revise, and optimize CA Python-native Skills in the current DSH Workspace.
---

# CA Skill Author

Use this skill when the user wants to create, inspect, revise, or optimize a CA Skill. Work in the current DSH Session's Workspace and use DSH-native file and terminal tools. Do not build a second Agent loop, editor, file transport, or diff/patch protocol inside SKILL Studio.

## Operating rules

1. Inspect before changing anything. Find the Workspace root, existing Skill directories, repository conventions, runtime version, Python project configuration, and relevant tests.
2. Reuse an existing Skill when the requested capability already exists. Do not create a duplicate just because its name differs.
3. Default to a project-local Skill under `.agents/skills/<skill-name>/`. Follow an existing repository convention when one is already established. Do not install or publish globally unless the user asks.
4. Keep the package minimal and self-contained. Create optional directories only when the Skill needs them; never create empty placeholder directories.
5. Use DSH-native file operations for reads and writes. Let DSH's own permission and approval flow govern changes and execution. Do not silently overwrite an existing example or user-authored file.
6. Keep source, generated output, and test fixtures separate. Put generated deliverables in the project's designated output location, not beside the Skill's source files.

## Two execution modes

Every CA Skill should make its intended execution mode explicit.

### Deterministic mode

Use this when a complete, tested Python procedure already exists.

- Treat `scripts/procedure.py` as the executable implementation.
- Invoke the existing procedure directly through the supported CA Runtime entry point.
- Do not regenerate Python on every invocation.
- Keep the procedure's inputs, outputs, side effects, and failure behavior aligned with the Skill's `SKILL.md`.
- If the procedure is incomplete or its contract has changed, stop treating it as a verified deterministic implementation and move to the authoring/optimization workflow below.

### Dynamic mode

Use this when the Skill has no usable procedure, or the existing procedure does not cover the requested behavior.

- Treat `SKILL.md` as the semantic specification and authoring source.
- Derive the missing or improved Python procedure from that specification and the user's current request.
- Write the candidate into the Skill's normal `scripts/procedure.py` location; do not create competing generated copies.
- Inspect the candidate, run the Skill's tests and applicable static checks, then execute it only through the supported Runtime and DSH permission boundary.
- Once the procedure is complete and tested, subsequent invocations should use deterministic mode.
- If requirements, inputs, side effects, or safety constraints are ambiguous, ask the user rather than inventing behavior.

Do not claim a Skill is deterministic merely because a Python file exists. The procedure must implement the declared behavior and have relevant verification evidence.

## Package structure and responsibility

Use this layout as a guide, not a mandatory scaffold:

```text
<skill-name>/
├── SKILL.md
├── scripts/
│   ├── when.py          # optional; only when the target Runtime supports it
│   ├── procedure.py     # deterministic Python entry point
│   ├── lib/             # shared helpers used by this Skill
│   └── tools/           # Skill-specific tool adapters/operations
├── tests/               # pytest or unittest
├── references/          # longer material loaded only when needed
├── assets/              # static templates or other required resources
└── evals/               # optional behavior evaluations
```

- **SKILL.md** owns discovery metadata, purpose, applicability, expected inputs and outputs, workflow, constraints, side effects, failure handling, and concise examples.
- **scripts/when.py** is optional routing logic. Follow the actual target Runtime contract; do not invent a second routing convention.
- **scripts/procedure.py** owns deterministic execution. Prefer simple Python functions and the current CA Runtime API. Use `@procedure` and `@node` only where the installed Runtime defines them. Predicates/checks should be ordinary functions; do not introduce an `@check` decorator.
- **scripts/lib/** contains reusable helpers local to this Skill. **scripts/tools/** contains operations that deserve a separate tool boundary. Avoid premature splitting.
- **contract.py** or another contract module is not mandatory. Add one only when the target Runtime version explicitly requires it; otherwise keep the contract in the documented Skill interface and procedure.
- **tests/** verifies deterministic behavior and important failure cases. Use the repository's existing test runner and fixtures.
- **references/** and **assets/** are supporting material, not alternate sources of executable truth.
- Keep generated output outside the source package unless the project's established layout explicitly says otherwise.

## Authoring workflow

1. **Discover**: identify the Workspace, existing Skills, target directory, and distribution scope. Read the relevant `SKILL.md`, procedures, tests, and project configuration.
2. **Specify**: write a clear `SKILL.md` before implementing. State what the Skill does, when it applies, required inputs, outputs, side effects, preconditions, failure behavior, and examples.
3. **Choose execution mode**: use deterministic mode only when a verified procedure exists; otherwise use dynamic mode to create or optimize it.
4. **Implement minimally**: add only the files required by the behavior. Prefer ordinary Python and existing Runtime abstractions over new frameworks or wrappers.
5. **Verify**: inspect the final files, run `uv`-managed project commands where configured, format/lint with `ruff` where configured, and run `pytest` or `unittest` as the project requires. Do not add dependencies without checking the existing environment first.
6. **Report**: list changed files, the chosen execution mode, checks actually run, results, and anything not verified.

## Change and overwrite policy

- Before editing an existing Skill, read its complete relevant source and tests.
- Preserve unrelated files and user changes.
- When replacing an existing Example or generated package, identify the exact target and ask for confirmation before overwriting it.
- Do not silently delete, rename, or move user files.
- Do not invent a successful test, Runtime result, or deployment state. Report `NOT_RUN` when a check was not executed.

## DSH integration

The current DSH Session and Workspace are the source of truth. Use its native Skill discovery, file tools, terminal, and permission prompts. SKILL Studio is the browsing and source-inspection surface; CA is the Agent preset for Skill authoring. A file created or changed by the Agent must appear in the same Workspace that SKILL Studio browses.
