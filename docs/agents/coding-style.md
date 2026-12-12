# Coding style

Adapted from the Linux kernel coding style, language-agnostic chapters only
(https://github.com/torvalds/linux/blob/master/Documentation/process/coding-style.rst,
read 2026-11-19; chapter numbers in brackets). Applies to every line you add or
rewrite, whatever the density or style of the surrounding code. Existing lines you
don't touch stay as they are. A project's own doc adds language examples and
project rules on top of this; where they differ, the project doc names the
exception.

## Comments [8]

- Comments say WHAT the code does and, when it isn't obvious, WHY. Write the code
  so HOW is obvious; a comment explaining HOW is a sign the code needs rewriting.
- Put the comment at the head of the function (in Python, the docstring): what it
  does, possibly why. Keep function bodies free of comments; a body that needs
  section comments needs splitting into functions [6]. The exception is a short
  one-line warning about something particularly clever or ugly.
- Comment data: one declaration per line, with room for a short comment on its use
  when the name alone doesn't say it.
- A docstring that restates the signature is boilerplate; leave it out.
- Decisions, history and references (spec, ticket, issue, PR numbers, "added
  because") live in the commit message, the PR, an ADR or a spec. Code comments
  describe the code as it is now.
- Reusing an existing function: the assumption you rely on is pinned by a test.
  Write it as a comment only when the name doesn't convey it and can't be changed,
  and then in one line.

## Lines [2]

- New lines stay within 80 columns. Break long statements into sensible chunks,
  descendants indented clearly to the right.
- Keep user-visible strings (error messages, log lines) on one line, even past 80
  columns, so they stay greppable.

## Indentation depth [1]

- More than 3 levels of indentation inside a function means the function needs
  restructuring: guard clauses, early returns, helper functions.

## Naming [4]

- Global functions and module-level names are descriptive
  (`count_active_users`, not `cntusr`).
- Local names are short (`i`, `tmp`) when they can't be misunderstood.
- No type encoded in names (Hungarian notation).
- If you fear mixing up local names, the function is too big [6].
- Use primary/replica, allowlist/denylist; not master/slave, whitelist/blacklist.

## Functions [6]

- A function is short and does one thing: one or two screens (about 48 lines).
  The limit shrinks as complexity and indentation grow; a long but simple
  case-by-case function can be longer.
- 5–10 local variables at most; more means split it.
- Split into helpers with descriptive names.
- Applies to functions you add or rewrite; reviewers judge it, existing long
  functions are not split just for this.

## Exits and cleanup [7]

- With no cleanup, return directly.
- With shared cleanup, run it in one place (Python: `with` or `try/finally`), not
  repeated at each exit.

## Messages [13]

- Log and error messages are spelled correctly, concise, clear and unambiguous.
- When things work, the code is quiet: routine detail goes to debug level.

## Return values [16]

- A predicate name (`is_ready`, `device_present`) returns a bool.
- An action name (`add_work`) reports failure the language's way (raise, or a
  documented error value), never a bool that means "succeeded".
- Functions returning a computed result signal failure with an out-of-range value
  or an exception.

## Booleans [17]

- Use the language's true/false, not 1/0.
- Several boolean parameters at one call site (`f(x, True, False, True)`) become
  one flags/options argument or keyword arguments.

## Reuse [18]

- Use the helpers the codebase and standard library already provide instead of
  re-coding a variant.

## Cruft [19]

- No editor modelines or per-editor configuration inside source files.

## Conditional features [21]

- Keep feature/environment conditionals out of function bodies: put them in a
  helper (with a no-op path), call it unconditionally.
- Code that always goes unused is deleted.

## Don't crash [22]

- The decision to stop the program belongs to the user. Recoverable conditions
  get recovery or a reported error, not a process exit or a bare `assert`.
- Unexpected, should-never-happen conditions log a warning once, not on every
  occurrence. Conditions expected in normal use (including user input) are not
  warnings.
