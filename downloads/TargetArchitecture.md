# Target architecture and cross-compilation

## Contract

A Paxsy target is a complete compilation environment, not just a CPU name. It
must identify (or resolve to) a CPU instruction set, object format, operating
system ABI, calling convention, data layout, and runtime/system interface.

The intended canonical spelling is a target triple:

`<architecture>-<vendor>-<system>-<abi>`

The compiler must never silently substitute the build host when a requested
target is unknown or unsupported.

## Current implementation boundary

The native machine-code emitter is x86-64-specific. The current build pipeline
can emit:

| Target selection | Artifact | Status |
|---|---|---|
| `elf` | x86-64 ELF executable | Implemented native path |
| `x86_64-unknown-linux-gnu` | x86-64 ELF executable | Alias for native Linux ELF path |
| `pe`, `windows-x86_64` | x86-64 PE32+ image | PE image writer implemented; full Windows runtime/ABI coverage is not implied |
| `x86_64-w64-windows-gnu` | x86-64 PE32+ image | PE image writer selection alias; GNU toolchain/runtime interoperability still requires validation |
| `obj`, `a`, `llvm`, `mlir`, `cuda` | Corresponding intermediate/artifact output | See emitter documentation; these are not additional native CPU backends |

Targets such as `aarch64-unknown-linux-gnu`, `riscv64-unknown-linux-gnu`,
`x86_64-unknown-linux-musl`, `x86_64-apple-darwin`, and other unimplemented
combinations are rejected explicitly. They must not produce a host executable by accident.

## Required backend layers

A complete cross-target implementation needs separate, testable layers:

1. **Target description** — architecture, endianness, pointer width, alignment,
   register classes, feature set, and data layout.
2. **Instruction selection** — lower target-independent HIR/IR operations to
   the target ISA.
3. **Object writer** — ELF, PE/COFF, Mach-O, or another object format, including
   relocations, symbols, and debug sections.
4. **ABI lowering** — argument/return classification, stack layout, callee-saved
   registers, unwind rules, TLS, and calling conventions.
5. **OS runtime** — entry point, system calls or platform APIs, startup code,
   thread/TLS support, and dynamic linking policy.
6. **Validation** — run on native hardware, a supported emulator, or a target
   runner; verify ABI and runtime behaviour, not merely file magic bytes.

The host platform is only the default target when no explicit target is given.
Cross-compilation must not require executing the resulting program on the
build host.

## Validation policy

Each advertised target must have tests for:

- target triple parsing and rejection of malformed/unknown triples;
- object headers, machine identifiers, sections, symbols, and relocations;
- ABI conformance fixtures (calls, aggregates, stack alignment, TLS);
- standard-library and system-interface coverage;
- execution tests on hardware or a named emulator/runner;
- debug metadata and debugger compatibility.

A target is not considered supported merely because an object file can be
written.
