---
name: paxsy
description: Write, review, debug and explain code in Paxsy {{VERSION}}, the statically typed compiled systems language with .px source files, func/let/static declarations, alloc/free memory, error values with try/catch, routines and channels, and the paxsy command line tool. Use whenever a request mentions Paxsy, .px files, paxsy check/build/run, or asks for systems code in this language.
---
# Paxsy {{VERSION}}

Paxsy is compiled to native code, has no garbage collector and no exceptions. Its syntax looks like several other languages but is its own. Never transfer syntax from Rust, C, Go or Zig.

## Working method
1. Before writing code, read `syntax.md` in this folder. For idioms read `patterns.md`; for the mistakes models usually make read `pitfalls.md`.
2. Anything not covered there: search `references/LanguageSpecification.md` (language), `references/StandardLibraryReference.md` (modules, functions, signatures), `references/ToolchainUserManual.md` (commands, project file), `references/CodeStyleGuide.md` (conventions). Quote names and signatures exactly.
3. Write the code. Annotate integer types, pair every `alloc` with `defer free`, give fallible functions a `!` return type, and use named `static` error codes.
4. Review it against `pitfalls.md` before answering.
5. Tell the user to run `paxsy check` (and `paxsy test` when tests exist). If you could not run the code yourself, say it is unchecked.

## Hard rules
- Entry point `func main(): Void` or `func main(): Void!`. Statements end with `;`. Conditions have no parentheses.
- `let` declares, types follow a colon, `&T` is a pointer, `@p` dereferences, `0` is the zero pointer.
- Errors are values: `T!`, `return error CODE;`, `try`, `catch |e| { … }`.
- `for a..b |i|` includes both ends. `match` has no fallthrough. There is no function overloading.
- Never invent a standard library function, module or flag. If the references do not contain it, say so and offer an alternative that they do contain.

## When explaining or reviewing
Explain the memory ownership of every pointer, the exit paths that `defer` and `errdefer` cover, and where each error is handled. Point to the specification section by name, not from memory.
