///|
/// How a formula is spoken to: the program interface of `@qualy/program`,
/// one utf-16 code unit at a time.
priv struct Call {
  /// what was put: the values so far, and the one being said
  values : Array[String]
  value : StringBuilder
  /// how many of them have been read
  mut read : Int
  /// what the formula said, and how much of it has been taken
  mut answer : String
  mut taken : Int
}

///|
let call : Call = {
  values: [],
  value: StringBuilder(),
  read: 0,
  answer: "",
  taken: 0,
}

///|
pub fn put(unit : Int) -> Unit {
  if unit == -1 {
    call.values.push(call.value.to_string())
    call.value.reset()
  } else {
    // a half of a pair is written as the one unit it is
    call.value.write_char(unit.unsafe_to_char())
  }
}

///|
pub fn take() -> Int {
  if call.taken < call.answer.length() {
    let unit = call.answer.code_unit_at(call.taken).to_int()
    call.taken += 1
    unit
  } else {
    -1
  }
}

///|
/// the next value, as it was put
pub fn text() -> String {
  let value = call.values[call.read]
  call.read += 1
  value
}

///|
pub fn integer() -> Int64 {
  let digits = text()
  let mut number = 0L
  for at, unit in digits {
    match unit {
      '-' if at == 0 => ()
      '0'..='9' =>
        number = number * 10L + (unit.to_int() - '0'.to_int()).to_int64()
      _ => @builtin.abort("not an integer")
    }
  }
  if digits.has_prefix("-") {
    -number
  } else {
    number
  }
}

///|
pub fn decimal() -> @formula.Decimal {
  @formula.dec(text())
}

///|
pub fn boolean() -> Bool {
  match text() {
    "true" => true
    "false" => false
    _ => @builtin.abort("not a boolean")
  }
}

///|
pub fn date() -> @formula.Date {
  @formula.date(text())
}

///|
/// a choice whose option is none of the declared ones
pub fn[T] unknown() -> T {
  @builtin.abort("not an option")
}

///|
/// runs the formula and keeps what it says
pub fn answered(
  score : () -> @formula.Decimal raise @formula.Refusal,
) -> Int {
  try score() catch {
    Refusal(reason) => {
      call.answer = reason
      1
    }
  } noraise {
    amount => {
      call.answer = amount.to_string()
      0
    }
  }
}
