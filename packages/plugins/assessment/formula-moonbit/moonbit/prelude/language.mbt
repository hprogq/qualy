///|
/// The language's own names, as few as a formula has a use for. Nothing here
/// prints, waits or reaches outside, so a formula that tries is told so where
/// it says it.
pub using @bigint {type BigInt}

///|
pub using @builtin {
  ignore,
  trait Eq,
  trait Compare,
  trait Hash,
  trait Logger,
  trait Show,
  trait Default,
  trait Add,
  trait Sub,
  trait Mul,
  trait Div,
  trait Mod,
  trait Neg,
  type Array,
  type ArrayView,
  type Iter,
  type Map,
  type StringBuilder,
}
