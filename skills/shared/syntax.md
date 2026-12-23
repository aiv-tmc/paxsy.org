# Paxsy {{VERSION}} syntax cheat sheet

Condensed from the language specification (`references/LanguageSpecification.md`). When something is not here, look it up there; never guess.

## Program
```
use std::inout;

func main(): Void {
    inout::println("Hello, world!");
}
```
- Every statement ends with `;`. Only the last expression of a value-producing `if`, `match` or `catch` block may omit it.
- Entry point: `func main(): Void` or `func main(): Void!` (an escaping error gives a non-zero exit status).
- Comments: `// line` and `/* block */`. `pass;` emits a real NOP; it is not a placeholder for unfinished code.
- Source files end in `.px`. Strings interpolate: `"job {this.id} with payload {this.payload}"`.

## Types
- Integers `Int8 Int16 Int32 Int64 Int128 Int256`, unsigned `UInt8 … UInt256`, reals `Real32 Real64`, `Bool`, `Void`, `Auto`, code units `UTF8 UTF16 UTF32` (aliases `Char8 Char16 Char32`).
- Families `Int`, `UInt`, `Real`, `Char` pick the smallest concrete type that fits the first assigned value. The choice is permanent.
- Literals: `5` is `Int8`, `300` is `Int16`, `100000` is `Int32`; `255U` is `UInt8`; `3.14` is `Real64`; `3.14f` is `Real32`. Bases: `0xDEAD_BEEF`, `0b1010`, `0o755`, with `_` separators. Annotate the type whenever overflow could matter.
- A string literal has type `Char[]`. Conversions are explicit: `value as Int64`.
- Errors are values, not exceptions. There is no `null`: the zero pointer is `0`.

## Variables
```
let x: Int32 = 5;       // typed, initialised
let y = 3.14;           // inferred (Real64)
let z: Int32;           // uninitialised; reading before assignment is a compile error
let fixed: const Int = 0;   // immutable binding (const goes in the TYPE)
let (a, b) = {1, 2.0};  // tuple destructuring
```
Variables are mutable by default. There is no `mut`, `var` or `val`.

## Arrays, views, tuples
```
let a: Int32[4] = {1, 2};        // {1, 2, 0, 0}
let b: Int32[] = {1, 2, 3};      // size inferred
let v = a[1..2];                 // view, no copy, both ends INCLUDED
let g = a[idx];                  // idx is an Int32[] -> gather (copies)
let t: (Int32, Real64) = {5, 3.14};   // tuple; t[0], t[1]
```
Out-of-bounds access is undefined behaviour.

## Pointers and the heap
```
let p: &Int32 = alloc Int32;       // &T is a pointer; alloc T or alloc T[n]
if p == 0 { return error 1; }      // allocation failure gives the zero pointer
@p = 42;                           // @ dereferences
let q: &Int32 = &a_variable;       // & takes an address
free p;                            // free(0) is a safe no-op
```
`alloc` and `free` are language operators; no import is needed.

## Structs, unions, enums
```
static Point = Struct { x: Real64, y: Real64, };
let p: Point = Point {1.0, 2.0};              // positional
let q: Point = Point {.x = 1.0, .y = 2.0};    // named, any order

func Point.distance(this: Point, other: Point): Real64 { … }
let d = p.distance(q);                        // same as Point.distance(p, q)

static Color = Enum { Red, Green, Blue, };    // Color.Green
static State = Enum Int32 { Ready = 1, Running = 2, };
static Value = Union { as_int: Int32, as_real: Real32, };
```
Methods are ordinary functions whose first parameter is the instance; there is no `self` and no implicit receiver. `extern Struct` follows the C ABI; `packed Struct` removes padding. Struct assignment is a shallow copy.

## Control flow (no parentheses around conditions)
```
if a > b { … } else if a == b { … } else { … }
let max = if a > b { a } else { b };

match value {
    case 1 { … }
    case 2 or 3 or 4 { … }       // alternatives
    case Color.Green { … }
    case x > 10 and x < 20 { … } // boolean guard; never mix a guard with the `or` list form
    else { … }                   // required when match is used as an expression
}                                // no fallthrough, no break

while cond { … }
do { … } while cond;             // the semicolon is mandatory
for 0..9 |i| { … }               // BOTH ends included: 0,1,…,9
for 0..10 step 2 |i| { … }
for arr |x| { … }                // iterate elements
outer: for 0..9 |i| { for 0..9 |j| { if j > i { continue outer; } } }
```

## Functions
```
func add(a: Int32, b: Int32): Int32 { return a + b; }
func square(x: Int32): Int32 = x * x;          // shorthand
func later(a: Int32): Int32;                   // prototype; no body anywhere = external symbol
func make_buffer(static T, count: Int32): &T! { … }   // compile-time type parameter
let buf: &Int32 = try make_buffer(Int32, 16);
```
There is no overloading: two functions in one scope cannot share a name. Omitted parameter types default to `Int64`; always annotate.

## Errors
```
static ERR_DIV_BY_ZERO = 1;

func divide(a: Int32, b: Int32): Int32! {      // ! after the return type: may fail
    if b == 0 { return error ERR_DIV_BY_ZERO; }
    return a / b;
}
func compute(a: Int32, b: Int32): Int32! {
    let r = try divide(a, b);                  // propagate, only inside a function returning T!
    return r * 2;
}
let v = divide(10, 0) catch |e| { return 0; }; // handle locally
```

## Cleanup
`defer free p;` runs on every exit path, last in first out. `errdefer free p;` runs only when the function exits with an error; use it when a success hands ownership to the caller.

## Modules
```
module geometry { func distance(a: Point, b: Point): Real64 { … } }
let d = geometry::distance(p, q);
use geometry;                  // whole module
use geometry::distance;        // one symbol
use std::inout;                // standard library
```
Declarations outside any module are private to their file. A leading underscore (`_helper`) marks a private symbol by convention.

## Concurrency
```
let ch: chan Int32 = chan;       // unbuffered;  `chan 10` is buffered
ch <- 42;                        // send
let x = <- ch;                   // receive
close ch;
routine { … }                    // lightweight task; captures by value
let r: chan Int32 = async { return 42; };   // native thread; the channel carries the result
let result: Int32 = await r;
select {
    on let x = <- ch1 { … }
    on ch2 <- 42 { … }
}
```

## Compile time
`static MAX = 1024;` is a constant, `static UserId = Int32;` a type alias, `static T` a type parameter. `if let x { … } else { … }`, `if func f { … }` and `if static N { … }` test at compile time whether a name exists. `sizeof(T)` and `alignof(T)` (both `UInt64`) and `typeof(x) == T` are built in. There is no `comptime` keyword.

## Low level
`volatile` keeps a statement or block exactly as written. `asm` embeds inline assembly. See the specification before using either.
