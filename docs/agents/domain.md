# Domain docs

How the engineering skills read this repo's domain docs while they explore the
codebase.

## Before exploring, read these

This repo has one context:

- `GLOSSARY.md` at the repo root.
- `docs/adr/`: read the ADRs that touch the area you are about to work in.

## Use the glossary's vocabulary

When your output names a domain concept, such as in an issue title, a refactor
proposal, a hypothesis or a test name, use the term as `GLOSSARY.md` defines
it. Leave out the synonyms its `_Avoid_` lines list.

If a concept you need is missing from the glossary, either you are inventing
language the project does not use, so reconsider, or the glossary has a real
gap, so note it for `/domain-modeling`.

## Flag ADR conflicts

When your output contradicts an existing ADR, say so and name the ADR instead
of overriding it silently. For example:

> _Contradicts ADR-0001 (website API as the only data source), but worth
> reopening because…_
