//! Harper uses Burn's core and neural network APIs with its own burn-ndarray
//! backend. The upstream facade's std feature also resolves optional backends
//! into Cargo.lock, including burn-candle -> candle-core -> zip 7.
//! Remove both workspace patches when Harper can resolve a patched ZIP.
//! Unsupported features (including training) intentionally fail resolution.

pub use burn_core::*;
pub use burn_nn as nn;
