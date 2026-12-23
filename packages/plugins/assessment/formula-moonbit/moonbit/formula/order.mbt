///|
/// The greater of two.
pub fn[T : Compare] max(a : T, b : T) -> T {
  if b > a {
    b
  } else {
    a
  }
}

///|
/// The smaller of two.
pub fn[T : Compare] min(a : T, b : T) -> T {
  if b < a {
    b
  } else {
    a
  }
}
