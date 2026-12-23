///|
/// An exact number. Nothing is lost by adding, subtracting, multiplying or
/// dividing; only `round`, `floor` and `ceil` drop places, as many as they are
/// told to.
struct Decimal {
  // a fraction in lowest terms with a denominator above zero: division stays
  // exact, and equal numbers are equal in both fields
  above : BigInt
  below : BigInt
}

///|
let zero : BigInt = BigInt::from_int(0)

///|
let one : BigInt = BigInt::from_int(1)

///|
let five : BigInt = BigInt::from_int(5)

///|
let ten : BigInt = BigInt::from_int(10)

///|
fn magnitude(number : BigInt) -> BigInt {
  if number < zero {
    -number
  } else {
    number
  }
}

///|
fn ratio(above : BigInt, below : BigInt) -> Decimal {
  if below.is_zero() {
    @builtin.abort("division by zero")
  }
  let (above, below) = if below < zero {
    (-above, -below)
  } else {
    (above, below)
  }
  let mut common = magnitude(above)
  let mut rest = below
  while !rest.is_zero() {
    let next = common % rest
    common = rest
    rest = next
  }
  if common.equal_int(1) {
    { above, below }
  } else {
    { above: above / common, below: below / common }
  }
}

///|
fn power_of_ten(places : Int) -> BigInt {
  if places < 0 {
    @builtin.abort("places below zero")
  }
  let mut power = one
  for _ in 0..<places {
    power = power * ten
  }
  power
}

///|
/// A number, written out: `dec("0.6")`.
pub fn dec(text : String) -> Decimal {
  let mut digits = zero
  let mut places : Int? = None
  let mut seen = 0
  for at, unit in text {
    match unit {
      '-' if at == 0 => ()
      '.' if places is None && seen > 0 => {
        places = Some(0)
        seen = 0
      }
      '0'..='9' => {
        digits = digits * ten + BigInt::from_int(unit.to_int() - '0'.to_int())
        places = places.map(n => n + 1)
        seen += 1
      }
      _ => @builtin.abort("not a decimal")
    }
  }
  if seen == 0 {
    @builtin.abort("not a decimal")
  }
  ratio(
    if text.has_prefix("-") {
      -digits
    } else {
      digits
    },
    power_of_ten(places.unwrap_or(0)),
  )
}

///|
/// The kinds of whole number `whole` takes.
pub trait Whole {
  fn big(Self) -> BigInt
}

///|
pub impl Whole for Int with fn big(self) {
  BigInt::from_int(self)
}

///|
pub impl Whole for Int64 with fn big(self) {
  BigInt::from_int64(self)
}

///|
pub impl Whole for BigInt with fn big(self) {
  self
}

///|
/// A whole number as an exact one, to compute with: `whole(given.times)`.
pub fn[N : Whole] whole(number : N) -> Decimal {
  { above: number.big(), below: one }
}

///|
pub impl Add for Decimal with fn add(a, b) {
  if a.below == b.below {
    ratio(a.above + b.above, a.below)
  } else {
    ratio(a.above * b.below + b.above * a.below, a.below * b.below)
  }
}

///|
pub impl Sub for Decimal with fn sub(a, b) {
  a + -b
}

///|
pub impl Mul for Decimal with fn mul(a, b) {
  ratio(a.above * b.above, a.below * b.below)
}

///|
/// Dividing by zero stops the formula with an error, so look first whether it
/// can be zero.
pub impl Div for Decimal with fn div(a, b) {
  ratio(a.above * b.below, a.below * b.above)
}

///|
pub impl Neg for Decimal with fn neg(a) {
  { above: -a.above, below: a.below }
}

///|
pub impl Eq for Decimal with fn equal(a, b) {
  a.above == b.above && a.below == b.below
}

///|
pub impl Hash for Decimal with fn hash_combine(self, hasher) {
  hasher.combine(self.above)
  hasher.combine(self.below)
}

///|
pub impl Compare for Decimal with fn compare(a, b) {
  if a.below == b.below {
    a.above.compare(b.above)
  } else {
    (a.above * b.below).compare(b.above * a.below)
  }
}

///|
/// The number without its sign.
pub fn Decimal::abs(self : Decimal) -> Decimal {
  if self.above < zero {
    -self
  } else {
    self
  }
}

///|
/// Rounded to so many places, a half away from zero: `x.round(2)`.
pub fn Decimal::round(self : Decimal, places : Int) -> Decimal {
  let power = power_of_ten(places)
  let scaled = magnitude(self.above) * power
  let whole = scaled / self.below
  let nearest = if ((scaled % self.below) << 1) >= self.below {
    whole + one
  } else {
    whole
  }
  ratio(if self.above < zero { -nearest } else { nearest }, power)
}

///|
/// Rounded down to so many places: `x.floor(0)` leaves the whole part.
pub fn Decimal::floor(self : Decimal, places : Int) -> Decimal {
  let power = power_of_ten(places)
  let scaled = self.above * power
  // division drops the rest towards zero, which is upwards below zero
  let whole = scaled / self.below
  ratio(if scaled % self.below < zero { whole - one } else { whole }, power)
}

///|
/// Rounded up to so many places: `x.ceil(0)` counts a part as a whole one.
pub fn Decimal::ceil(self : Decimal, places : Int) -> Decimal {
  -(-self).floor(places)
}

///|
// The number in digits: exact when it has an end, and cut to thirty places
// when it has none, which is more than any amount may have.
fn Decimal::digits(self : Decimal) -> String {
  // a fraction in lowest terms ends when its denominator is made of twos and
  // fives alone, after as many places as there are of the more frequent one
  let twos = self.below.ctz()
  let mut rest = self.below >> twos
  let mut fives = 0
  while (rest % five).is_zero() {
    rest = rest / five
    fives += 1
  }
  let places = if !rest.equal_int(1) { 30 } else { max(twos, fives) }
  let digits = (magnitude(self.above) * power_of_ten(places) / self.below).to_string()
  let text = StringBuilder()
  if self.above < zero {
    text.write_char('-')
  }
  // the digits after the point, behind as many zeros as they are short of it
  let point = digits.length() - places
  if point <= 0 {
    text.write_string("0.")
    text.write_string("0".repeat(-point))
  }
  for at, digit in digits {
    if at == point && places > 0 && at > 0 {
      text.write_char('.')
    }
    text.write_char(digit)
  }
  text.to_string()
}

///|
pub impl Show for Decimal with fn output(self, logger) {
  logger.write_string(self.digits())
}

///|
pub extend Decimal with Show::{to_string}
