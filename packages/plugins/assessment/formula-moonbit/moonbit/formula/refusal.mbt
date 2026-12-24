///|
/// A formula refusing to give a score, and why.
pub(all) suberror Refusal {
  Refusal(String)
}

///|
/// Gives no score and says why, in words for whoever filed: `refuse("...")`.
pub fn[T] refuse(reason : String) -> T raise Refusal {
  raise Refusal(reason)
}
