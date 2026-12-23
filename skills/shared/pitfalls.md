# Mistakes to avoid when writing Paxsy

Models trained on other languages produce these errors. Check every answer against this list.

| Wrong (habit from another language) | Correct Paxsy |
| --- | --- |
| `fn main()`, `def`, `function` | `func main(): Void` |
| `let mut x = 5;` or `var x` | `let x = 5;` (mutable by default); `let x: const Int = 5;` for immutable |
| `x: i32`, `int`, `u8` | `Int32`, `Int`, `UInt8` (PascalCase types) |
| `int *p`, `Box<T>`, `*mut T` | `&T` pointer type, `&x` to take an address, `@p` to dereference |
| `null`, `nullptr`, `NULL` | the zero pointer `0` (`if p == 0 { … }`) |
| `malloc(n)`, `new T`, `Vec::new()` | `alloc T[n]`, released with `free p;` |
| `try { } catch (e) { }`, `throw` | no exceptions: `T!` return types, `return error CODE;`, `try expr`, `expr catch \|e\| { … }` |
| `Result<T, E>`, `Option<T>`, `?` | `T!` and `try` |
| `if (x > 3) { … }`, `while (cond)` | `if x > 3 { … }`, `while cond { … }`: no parentheses |
| `for (i = 0; i < n; i++)` | `for 0..(n - 1) \|i\| { … }`: both ends are INCLUDED |
| `i++`, `i--` | `i += 1;`, `i -= 1;` |
| `switch`, `break` inside cases, `default` | `match value { case 1 { … } else { … } }` with no fallthrough |
| `case 1: case 2:` | `case 1 or 2 { … }` |
| `const MAX = 10;`, `#define` | `static MAX = 10;` |
| `struct Point { … }`, `impl Point` | `static Point = Struct { x: Real64, y: Real64, };` and `func Point.method(this: Point): …` |
| `self`, implicit receiver | an explicit first parameter, conventionally `this` |
| overloaded functions | not allowed: every name is unique in its scope |
| `import x`, `#include`, `use x::*` | `use std::inout;` (a module or one symbol, no wildcard, no group import) |
| `go func()`, `spawn`, threads | `routine { … }`, `async { … }` with `await`, `chan T`, `select` |
| `printf`, `println!` | `inout::println("…")` after `use std::inout;` |
| `"abc".len()` on a string | check `StandardLibraryReference.md`; a literal is `Char[]` |
| bare `5` assumed to be 32-bit | `5` is `Int8` and `300` is `Int16`: annotate the type |

Other rules that are easy to forget:
- Every statement ends with `;`, including `return` and the `while` of a `do … while`.
- A `match` used as an expression needs an `else` branch.
- `try` is only valid inside a function whose return type ends in `!`.
- `pass;` is a real NOP instruction, not a TODO marker.
- Do not invent standard library functions. Search `StandardLibraryReference.md` for the exact module and signature, or say that you could not find it.
- A feature the specification marks as unsupported or parser-only must not be presented as working.
- Style: `snake_case` for variables and functions, `PascalCase` for types, `SCREAMING_SNAKE_CASE` for `static` constants, one `defer` next to each `alloc`. See `CodeStyleGuide.md`.
