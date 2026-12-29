# Paxsy Debug — Lua console interface

## Interface decision

`paxsy debug` opens one interactive command shell implemented by the embedded
Lua interpreter. Paxsy does not define a second command language, a fullscreen
TUI, or a flag-driven debugger mode. Debug operations are exposed as Lua
functions as top-level Lua globals, just like `print()`. The former
`debug.*` table remains available as a compatibility namespace.

The shell is terminal-only and works without a graphical session, including
SSH and serial terminals. When stdin is redirected, the complete input stream
is evaluated as one Lua chunk; this supports multiline scripts and CI use
without adding a separate batch-command syntax or command-line flags.

## Runtime architecture

```text
paxsy debug
    |
    +-- project build + debug metadata
    |
    +-- native debug session (current backend: Linux x86-64 ptrace)
    |
    +-- embedded Lua runtime
            |
            +-- standard Lua language and selected standard libraries
            +-- Paxsy top-level debug commands + debug.* compatibility table
                    |
                    +-- Debug session controller
                            |
                            +-- current native backend / future Debug VM
```

Lua is the user-facing command and automation language. C functions are the
binding layer to the debugger; they do not parse a separate command grammar.
Future backends should implement the same semantic controller operations so
Lua scripts can work with either native debugging or the isolated Debug VM.

## Controller/backend boundary

The C implementation has a backend-neutral `DebugController` contract with
operation callbacks, backend identity, capability flags and typed operation
statuses. The generic controller header does not include or forward-declare the
native `Sess` type. The Linux-specific implementation lives in
`debug_native.c/.h`, which adapts the current session to controller operations.
The native adapter implements continue, instruction stepping, word-sized memory
reads/writes, software breakpoints, named register reads/writes, structured
lifecycle-state queries and inferior termination. Lua closures retain a controller handle; `session()`,
`status()`, `is_running()`, `continue()`, `step()` and `kill()` use controller
operations for lifecycle state, execution and process termination.

This extraction is intentionally incomplete, but Lua no longer receives or
references the native `Sess` object. Stack frames, locals, arguments, current
source location, source windows, and disassembly are returned as bounded
structured records through Controller APIs. `list()` now uses a bounded
source-line query (up to eleven lines around the requested `file:line` or the
current source position); overlong source lines are rejected instead of being
silently split. The native source reader still relies on the debuggee's source
paths being readable from the debugger's working directory. The native disassembly adapter currently parses GNU
`objdump` output, so it depends on binutils and is not yet a portable decoder.
Memory-map, symbol-list, and breakpoint-list presentation still use a legacy
text-rendering inspection callback. Source stepping, watchpoint operations, address resolution,
source-line resolution and running-state checks dispatch through
capability-checked controller operations. Register reads/writes and structured
register-table queries also use controller operations; the Linux adapter
currently maps supported x86-64 register names through ptrace. Launch and
emergency cleanup remain in the native command entry point. The native backend
therefore remains Linux x86-64-specific. Fake-backend contract tests validate
generic dispatch, including unsupported and malformed backend responses. Do
not treat this milestone as a completed backend-neutral debugger or as a Debug
VM.

## Lua environment

The shell currently loads Lua 5.4 or 5.3 from the host shared-library search
path. On Debian/Ubuntu install `liblua5.4-0` (or `liblua5.3-0`); on Arch Linux
the `lua` package provides the runtime. Compilation does not require Lua
development headers because the runtime API is loaded dynamically. The Lua
runtime library is a runtime dependency.

The base, table, string, math, and UTF-8 libraries are available. Direct host
I/O and process/module facilities (`io`, `os`, `package`, `require`, `dofile`,
`loadfile`, `coroutine`, and Lua's own `debug` library) are removed from the
shell environment. Each submitted chunk is limited to 64 MiB of Lua-managed
memory and has a best-effort instruction budget of 1,000,000 VM instructions.
These restrictions make the command environment more predictable; they are
not a security boundary for hostile native code and do not replace the future
Debug VM sandbox.

A redirected stdin stream is one Lua program, so local variables and
multi-line blocks work normally:

```lua
local names = { "main", "worker" }
for _, name in ipairs(names) do
    print("symbol:", name)
end
assert(breakpoint("main"))
continue()
```

## Built-in API currently exposed

Debugger operations are registered as ordinary global Lua functions. The
`debug.*` namespace remains as a backwards-compatible alias, so existing
scripts continue to work. The direct form is the recommended style:

| Top-level Lua function | Compatibility alias | Purpose |
|---|---|---|
| `help()` | `debug.help()` | Print the available API summary |
| `run()` / `continue()` | `debug.run()` / `debug.continue()` | Resume the debugged program |
| `step(count)` / `stepi(count)` | `debug.step(count)` / `debug.stepi(count)` | Execute machine instructions |
| `step_source(count)` | `debug.step_source(count)` | Step by source mapping, into calls |
| `step_over(count)` | `debug.next(count)` | Step by source mapping, over calls |
| `breakpoint("main")` | `debug.breakpoint("main")` | Set a function breakpoint |
| `breakpoint("src/main.px", 25)` | `debug.breakpoint("src/main.px", 25)` | Set a source-line breakpoint |
| `breakpoint("*0x401000")` | `debug.breakpoint("*0x401000")` | Set an address breakpoint |
| `breakpoints()` / `breakpoint_remove(index)` | `debug.breakpoints()` / `debug.breakpoint_remove(index)` | Manage software breakpoints |
| `registers()` / `register("rip")` | `debug.registers()` / `debug.register("rip")` | Inspect CPU registers |
| `register_values()` | `debug.register_values()` | Return available native registers as a Lua table |
| `session()` / `status()` | `debug.session()` / `debug.status()` | Return structured session and stop state |
| `state()` / `stack()` / `where()` | `debug.state()` / `debug.stack()` / `debug.where()` | Inspect execution state and frames |
| `list([path])` | `debug.list([path])` | Inspect source location |
| `functions()` / `locals()` / `arguments()` | `debug.functions()` / `debug.locals()` / `debug.arguments()` | Inspect symbols and mapped frame slots |
| `disassemble([address_or_symbol] [, byte_count])` | `debug.disassemble(...)` | Return structured x86-64 instructions from the current IP or a symbol/address; byte count is 1–4096 (default 64) |
| `memory_map()` | `debug.memory.map()` | Print the process virtual-memory map |
| `read_memory(address, count)` | `debug.memory.read(address, count)` | Return up to 256 machine words as a Lua table |
| `write_memory(address, value)` | `debug.memory.write(address, value)` | Write one machine word |
| `examine(address, count)` | `debug.examine(address, count)` | Print a memory range |
| `print_value(name)` | `debug.print_value(name)` | Resolve a register, local, or symbol |
| `set("$rax", value)` / `set(address, value)` | `debug.set(...)` | Set a supported CPU register or memory word |
| `watch(address, mode, length)` | `debug.watch(...)` | Set a hardware watchpoint |
| `watchpoints()` / `unwatch(index)` | `debug.watchpoints()` / `debug.unwatch(index)` | Inspect or remove hardware watchpoints |
| `is_running()` / `kill()` / `quit()` | `debug.is_running()` / `debug.kill()` / `debug.quit()` | Manage the debug session |

Names that already belong to Lua's standard environment are deliberately not
replaced. In particular, `print`, `next`, `pairs`, `type`, and other standard
functions retain their normal Lua behavior. For that reason source-level
step-over is named `step_over()` rather than overriding Lua's `next()`. Both source-level stepping
operations are dispatched through the backend-neutral Debug Controller; the
native ptrace adapter currently implements them using the existing source-map
stepping engine. This does not imply that a VM backend supports source stepping.

The API is deliberately incremental. Functions for VM-only concepts such as
`heap()`, `threads()`, `timeline()`, `snapshot()`, `restore()` and
The VM Controller backend now supports a bounded instruction-level
`debug_controller_reverse_step()` API for its current bytecode ISA. It is not
yet exposed as a Lua command, and the native ptrace backend does not support it.
Do not treat this as reverse-continue, snapshot restore, or deterministic replay.

## No parallel interface

There is no fullscreen TUI and no debugger flag mode. Debug behaviour is
expressed in Lua, for example:

```sh
paxsy debug
```

Interactive session:

```lua
assert(breakpoint("main"))
continue()
registers()
locals()
memory_map()
continue()
```

Scripted session:

```sh
paxsy debug < inspect.lua
```

The project setting `[debug].enabled = false` can disable the debugger. Legacy
TOML keys for breakpoints, automatic execution, register display and trace
files are no longer used; these operations are controlled by Lua.

## Current limitations

The embedded Lua shell is implemented, but the backend is still a native
Linux x86-64 `ptrace` session. It is not the isolated Debug VM. The native
backend does not observe every guest load/store, does not provide complete
reverse execution, and cannot guarantee deterministic replay. The memory map
reports virtual mappings, not physical RAM or real CPU cache contents. Do not
use this backend as a security sandbox for untrusted binaries.


### Session lifetime and structured results

The Lua command shell is tied to the debugger controller, not to the lifetime
of the inferior process. If the debugged program exits, the Lua shell remains
available until `quit()` (or its `debug.quit()` alias) or end-of-input. This allows scripts to inspect
`session().running`, analyze collected data, and perform cleanup after
the inferior has terminated.

`debug.session()` currently reports the backend identity, architecture, host OS,
PID, binary path, lifecycle flags, and whether the backend claims guest
isolation. For the native backend this is `linux-ptrace`, `x86_64`, Linux, and
`isolated = false`; this does not imply that the isolated Debug VM is implemented. `debug.register_values()` returns a Lua table of
register values while the inferior is stopped and accessible.


### Structured execution status

`debug.status()` returns the latest execution event as a Lua table. Its
`reason` field is one of `exec`, `step`, `breakpoint`, `watchpoint`,
`signal`, `exited`, `signaled`, `killed`, or `error` when the corresponding
event has been observed. It also exposes `stop_signal`, `stop_address`, `exit_code`,
`exit_signal`, `failed`, and the process `result`. Numeric fields that do not
apply to the current event are zero. The stop address and signal are native
backend observations, not a VM-wide event journal.

Example:

```lua
local status = debug.status()
print(status.reason, status.stop_address)
debug.continue()
status = debug.status()
if status.reason == "exited" then
    print("program exit code:", status.exit_code)
end
```


### Backend watchpoint operations

Lua `watch()`, `unwatch()` and `watchpoints()` now dispatch through
`DebugController` rather than calling native watchpoint helpers directly. The
controller validates supported access modes (`write` and `read/access`), hardware
lengths (1, 2, 4, or 8 bytes), alignment, and the backend capability before
mutations. Inspection returns a bounded array of backend-neutral watchpoint
records; the controller rejects a backend that reports more entries than the
provided capacity. The Linux x86-64 adapter currently implements these operations
with hardware debug registers; this does not imply that a future VM backend has
watchpoint support until it advertises `can_watchpoints` and implements the
callbacks.

### Backend address resolution

`debug_controller_resolve_address()` and
`debug_controller_resolve_source_line()` keep native symbol/variable/address
lookup out of Lua command handlers. The current native adapter resolves
register names, numeric addresses, mapped variables, ELF symbols and source-line
locations using the existing native metadata. Lua breakpoint, watchpoint,
examine, value-inspection and memory-write commands use these controller
operations. A future VM backend must implement its own resolver; the existence
of these callbacks does not imply that VM symbol metadata is implemented.


### Controller inspection boundary

The Lua command layer no longer includes or accesses the native `Sess` type. Stack,
state, memory-map, function, breakpoint, local-variable, argument, source-location,
source-listing and disassembly inspection are dispatched through
`debug_controller_inspect()`. The native ptrace adapter currently renders these
legacy human-readable views; this is a backend dispatch boundary, not yet a
machine-readable frame/variable model. A future VM backend must provide equivalent
inspection or return `DEBUG_STATUS_UNSUPPORTED` rather than fabricate data.

The REPL lifecycle also uses `debug_controller_request_quit()` and
`debug_controller_quit_requested()`, so Lua does not mutate native session flags.
After backend initialization, `debug_controller_destroy()` is the common cleanup
path: it requests termination, invokes the backend `release` callback for
backend-owned metadata, then clears the controller handle. The native release
callback frees ELF symbol names, source-line metadata, and variable metadata.
The `Sess` storage remains owned by the outer command (currently stack-allocated),
so this separates resource cleanup but does not yet move process creation into
the backend. Memory examination uses the typed controller memory-read operation
and rejects address ranges that would overflow the guest address space. The native
adapter still owns the actual ptrace implementation and legacy inspection code.


### Structured stack-frame query

`stack()` uses `debug_controller_query_stack()` and receives bounded
`DebugFrameInfo` records instead of asking the native adapter to print directly.
Each record contains the instruction, frame and stack pointers, plus optional
function name/address/offset metadata. The controller clears output slots before
dispatch, rejects a backend count larger than the caller's capacity, and rejects
unterminated function names. The native ptrace implementation currently walks
frame-pointer chains (maximum 32 frames); optimized code that omits frame pointers
may therefore produce a truncated stack. Other backends may return
`DEBUG_STATUS_UNSUPPORTED` until they can provide trustworthy records.


### Structured locals and arguments

`locals()` and `arguments()` use `debug_controller_query_variables()` and no
longer delegate their display to the native text renderer. Each bounded
`DebugVariableInfo` record carries the variable name, declared type, stack
address, raw value bits, a formatted value, availability, and whether it is a
parameter. The controller validates record strings, parameter classification,
and the backend-reported count before Lua formats the result.

The native x86-64 adapter currently resolves variables using the project's
existing frame-pointer-relative variable metadata. A variable whose slot cannot
be read is reported as unavailable. This is not yet a full DWARF location
expression evaluator: register-resident, optimized-out, split, or dynamically
located variables may be missing or unavailable. The fixed record limit is
`DEBUG_MAX_VARIABLES`.


### Structured source location

`where()` uses `debug_controller_query_source_location()` and formats a
bounded `DebugSourceLocationInfo` record containing the source path, function,
line, column, and mapped instruction address. The native adapter resolves the
current instruction pointer through the existing line table. A backend without
source mapping reports the operation unavailable rather than fabricating a
location. `list()` still uses the legacy native source-window renderer.


## Structured disassembly contract

`disassemble()` returns a bounded sequence of instruction records from the
backend. Each record contains the instruction address, up to 16 encoded bytes,
a mnemonic, and an operand string. The Controller rejects over-capacity
responses, invalid byte lengths, and unterminated mnemonic/operand fields
before Lua formats the result. The current Linux implementation asks GNU
`objdump -d -M intel` to decode the inferior binary and parses its output;
missing binutils, unsupported binary formats, or an invalid address produce a
clear inspection failure. This is not yet a native decoder and does not imply
that the future Debug VM can decode arbitrary machine code.
