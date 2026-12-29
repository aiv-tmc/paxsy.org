# Paxsy Debug VM — architecture and safety contract

## Current debugger: honest boundary

`paxsy debug` opens an embedded Lua command console. Lua is the only user-facing
command language; its `debug.*` functions control the debugger through a C
binding layer. The current execution backend remains a native Linux x86-64
process controlled with `ptrace`.

This is **not** an isolated virtual machine. The debugged process still runs
with the host operating-system permissions of its execution context. The
current backend can inspect selected registers and memory, set software
breakpoints and hardware watchpoints, and inspect process mappings. It cannot
observe every load/store performed by the program, provide complete historical
state, or guarantee reverse execution. Do not use this mode as a security
boundary for hostile binaries.

## Implemented VM prototype (first executable milestone)

A separate C guest interpreter now lives in `src/cli/debug_vm.c` with its
public contract in `src/cli/debug_vm.h`. `debug_vm_backend_init()` constructs a
`DEBUG_BACKEND_VM` controller backend. It does not call `ptrace`, fork a host
inferior, or execute guest code as host machine instructions. The current
`paxsy debug` project workflow still launches the native backend; selecting
and compiling projects for this VM is a later integration milestone.

The initial ISA is deliberately small and versioned by this header contract:

| Opcode | Semantics |
|---|---|
| `NOP` | No state change |
| `MOVI a, imm` | `r[a] = imm` |
| `MOV a, b` | `r[a] = r[b]` |
| `ADD a, b` / `SUB a, b` | Unsigned 64-bit wrapping arithmetic in `r[a]` |
| `LOAD64 a, b, off` | Load 8 bytes from guest address `r[b] + off` into `r[a]` |
| `STORE64 a, b, off` | Store `r[a]` to guest address `r[b] + off` |
| `JMP target` | Set instruction index to `target` |
| `JZ a, target` | Branch when `r[a] == 0` |
| `HALT code` | Stop the guest and expose `code` as its result |

There are 16 64-bit guest registers (`r0`..`r15`), with `r15` also exposed as
`sp`, and a separate instruction-index program counter (`pc`). Guest data
memory is zero-initialized, private to the VM instance, and currently limited
to 64 bytes through 16 MiB. All guest loads/stores are bounds checked. Program
size is capped at 65,536 instructions. Branch targets are validated before
execution. `continue` has a one-million-instruction safety budget per call.

The backend supports controller step/continue, guest word memory access,
register access, software breakpoints, state inspection and cleanup. Hardware
watchpoints, source mapping, symbols, DWARF, threads, syscalls and native ELF
loading are not implemented in this VM milestone. The VM's `isolated_guest`
capability means separate guest address space and CPU state; it does not claim
to be a complete host security sandbox.

The bounded event journal records instruction fetches, guest register writes,
guest loads/stores, debugger-initiated memory writes and reverse-step events.
It assigns monotonically increasing sequence numbers and retains the newest
4,096 events. The separate undo ring currently supports bounded single-step
reversal; snapshots, replay and reverse-continue are not implemented.

## Intended architecture

The long-term Debug VM will extend this independent guest execution engine
with a compiler-emitted VM bytecode or fully specified instrumentable IR. It
must not execute guest native instructions directly in the debugger process.
The Lua API should remain backend-neutral and route operations through a
Debug Controller.

### Guest state

- **CPU:** architecture-neutral guest register file, flags, instruction
  pointer, privilege/mode state, and instruction counter.
- **Address space:** guest virtual pages, permissions, mappings, and explicit
  page faults. Every guest read/write/fetch passes through the VM memory API.
- **Stack:** per-thread stack regions, frames, arguments, locals, and unwind
  metadata.
- **Heap:** allocator events, allocation identities, sizes, lifetimes, and
  use-after-free/double-free diagnostics.
- **Threads:** deterministic scheduling mode, thread-local storage, locks,
  atomics, and synchronization events.
- **Devices and I/O:** explicit virtual devices and a syscall broker. Host
  filesystem, network, environment, clock, and process access are denied by
  default and exposed only through configured capabilities.
- **Caches:** optional deterministic cache models (for example L1/L2) with
  hit/miss and line-state events. These are simulated models, not claims about
  the physical CPU's hidden cache state.

### Complete event stream

Every state-changing guest operation should produce a typed event with:

- monotonic event sequence number (the authoritative ordering);
- guest virtual timestamp / instruction count;
- thread ID and guest instruction address;
- event kind and affected resource;
- before/after values or a reversible delta;
- source location and symbol when debug metadata is available.

The prototype currently records instruction fetches, loads, stores, register writes and debugger memory writes. Future memory events must also include atomics, page mapping/protection changes, allocation, and deallocation. Large writes should
be represented as bounded byte ranges or page deltas rather than unbounded
single log records.

### Timeline and reverse execution

Use periodic snapshots plus a bounded event journal. Reverse execution restores
the nearest earlier snapshot and replays events to the requested sequence.
External I/O must be virtualized or recorded as replay input; otherwise
deterministic reverse execution cannot be guaranteed. The UI should
(distinctly) identify guest logical time and host wall-clock time.

### Isolation model

The VM is a correctness and observability boundary, not by itself a complete
host security boundary. The host-side runner must additionally use:

1. a dedicated unprivileged process and private working directory;
2. no inherited file descriptors except an explicit allowlist;
3. no host filesystem or network access by default;
4. strict CPU, memory, process-count, output, and wall-time limits;
5. a syscall/capability broker with default-deny policy;
6. OS sandboxing (for example Linux namespaces and seccomp) where available;
7. bounded, validated IPC between controller and VM worker;
8. crash containment, cleanup, and audit logs.

The debugger must report which isolation features are active on the current
host. If a feature is unavailable, it must not claim equivalent protection.

## Lua control layer

The Lua interpreter is a frontend, not the VM. Lua scripts issue typed
operations through the `debug.*` bindings. They must not receive raw host
pointers, direct worker handles, or unrestricted access to the VM's host-side
memory. The controller validates every address, range, count, capability and
session state before forwarding an operation.

The initial native backend has architecture-specific operations (for example
x86-64 register names and hardware watchpoints). The VM backend will expose
portable guest register and memory models. Unsupported operations must return
an explicit unsupported result rather than silently pretending native and VM
semantics are equivalent.

## Delivery gates

1. ~~Initial VM ISA and guest-state specification.~~ Implemented subset; ISA expansion and stable versioning remain.
2. ~~Initial interpreter with bounds-checked memory and fault returns.~~ Implemented subset; typed guest faults remain.
3. Initial bounded event journal implemented; complete resource/event coverage remains.
4. Bounded instruction-level reverse-step implemented for the current ISA; snapshots, replay and reverse-continue remain.
5. Thread scheduler and synchronization model.
6. Capability-based I/O and default-deny host broker.
7. Host sandbox integration and adversarial escape tests.
8. Lua API coverage for timeline, memory, stack/heap/register/cache views.
9. Differential tests against native execution for supported language features.

A milestone is complete only when its tests pass. A native `ptrace` session must
remain clearly labelled as native debugging until the VM path is actually used.
