# Repeated CLI calls

The generated `callMain` (`sc`) uses the native stack allocator for argv but does not restore that allocation. Studio reuses the same module for multiple PDF operations, so repeated calls eventually exhaust/corrupt the WASM stack.

The exported `f.callMain` now wraps `sc(a.slice())` with the generated stack-save (`Z`) and stack-restore (`Y`) functions in `try/finally`. Cloning also prevents `sc` from prepending the executable name to the caller's array. The WASM binary is unchanged.

Reapply/verify this wrapper when upgrading the generated runtime. Run `node tests/qpdf-repeated-calls.mjs` and the targeted PDF font browser tests. Stream inspection is also batched to bound each call's argv and JSON allocation.
