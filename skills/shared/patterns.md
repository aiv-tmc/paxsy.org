# Paxsy {{VERSION}} idioms

Use these shapes for new code. Each is consistent with the specification and the style guide.

## 1. Fallible function that owns a resource
```
func duplicate(buf: &UInt8, len: Int32): &UInt8! {
    let out: &UInt8 = alloc UInt8[len];
    if out == 0 { return error 1; }
    errdefer free out;                 // only on failure; success hands `out` to the caller
    for 0..(len - 1) |i| { out[i] = buf[i]; }
    return out;
}
```
The caller owns the result: `let copy = try duplicate(src, n); defer free copy;`

## 2. Allocate, check, defer, use
```
func process(): Void! {
    let p: &Int32 = alloc Int32[1];
    if p == 0 { return error 1; }
    defer free p;
    @p = 42;
}
```
Put `defer free` immediately after the allocation check so the pairing is obvious.

## 3. Named error codes and propagation
```
static ERR_NOT_FOUND = 1;
static ERR_INVALID = 2;

func find(id: Int32): Int32! {
    if id < 0 { return error ERR_INVALID; }
    if id > 99 { return error ERR_NOT_FOUND; }
    return id * 2;
}

func lookup(id: Int32): Int32! {
    let v = try find(id);
    return v + 1;
}
```
Handle at the boundary where a decision can be made: `let v = find(id) catch |e| { … };`. Do not swallow errors silently.

## 4. Struct with a method
```
static Point = Struct { x: Real64, y: Real64, };

func Point.length_squared(this: Point): Real64 {
    return this.x * this.x + this.y * this.y;
}

let p: Point = Point {3.0, 4.0};
let n = p.length_squared();
```
Struct arguments are passed by value (a shallow copy). The specification does not describe implicit field access through a `&` pointer to a struct, so check it before writing code that modifies a struct through a pointer.

## 5. Generic helper through a type parameter
```
func select_value(static T, use_first: Bool, a: T, b: T): T {
    if use_first { return a; }
    return b;
}
let x: Int32 = select_value(Int32, true, 10, 20);
```

## 6. Producer and consumer
```
let jobs: chan Int32 = chan 16;
routine {
    for 1..10 |i| { jobs <- i; }
    close jobs;
}
let first = <- jobs;
```
Routines capture variables by value. CPU-bound work belongs in `async`, I/O-bound work in `routine`. Read the "Complete Example Program" section of the specification for a worker pool with `select`.

## 7. Project workflow
```
paxsy new app
cd app
paxsy check      # fast diagnostics, run after every edit
paxsy fmt        # canonical formatting
paxsy clippy     # style checks
paxsy test       # run tests
paxsy build && paxsy run
```
`ToolchainUserManual.md` documents the project file, packages (`paxsy add`), `bench`, `debug` and all flags.
