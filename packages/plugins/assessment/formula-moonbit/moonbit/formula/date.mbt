///|
/// A day. Two of them can be compared: the later one is the greater one.
struct Date {
  year : Int
  month : Int
  day : Int
}

///|
pub impl Eq for Date with fn equal(a, b) {
  a.count() == b.count()
}

///|
pub impl Hash for Date with fn hash_combine(self, hasher) {
  hasher.combine(self.count())
}

///|
pub impl Compare for Date with fn compare(a, b) {
  a.count().compare(b.count())
}

///|
fn days_in(year : Int, month : Int) -> Int {
  match month {
    2 =>
      if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) {
        29
      } else {
        28
      }
    4 | 6 | 9 | 11 => 30
    _ => 31
  }
}

///|
/// A day, written out: `date("2026-09-01")`.
pub fn date(text : String) -> Date {
  let parts = [0, 0, 0]
  let mut part = 0
  for at, unit in text {
    match unit {
      '-' if at == 4 || at == 7 => part += 1
      '0'..='9' if at != 4 && at != 7 =>
        parts[part] = parts[part] * 10 + unit.to_int() - '0'.to_int()
      _ => @builtin.abort("not a date")
    }
  }
  let found = { year: parts[0], month: parts[1], day: parts[2] }
  if text.length() != 10 ||
    found.month < 1 ||
    found.month > 12 ||
    found.day < 1 ||
    found.day > days_in(found.year, found.month) {
    @builtin.abort("not a date")
  }
  found
}

///|
/// The year of this day.
pub fn Date::year(self : Date) -> Int64 {
  self.year.to_int64()
}

///|
/// The month of this day, from 1 to 12.
pub fn Date::month(self : Date) -> Int64 {
  self.month.to_int64()
}

///|
/// The day of the month, from 1 to 31.
pub fn Date::day(self : Date) -> Int64 {
  self.day.to_int64()
}

///|
// days since the first of March of the year 0: leap days fall at the end
fn Date::count(self : Date) -> Int {
  let year = if self.month > 2 { self.year } else { self.year - 1 }
  let month = if self.month > 2 { self.month - 3 } else { self.month + 9 }
  // the year before year 0 is only ever its January and February
  let year = year + 400
  year * 365 +
  year / 4 -
  year / 100 +
  year / 400 +
  (month * 153 + 2) / 5 +
  self.day
}

///|
/// How many days there are from `earlier` to this day; below zero when this day
/// is the earlier one.
pub fn Date::days_since(self : Date, earlier : Date) -> Int64 {
  (self.count() - earlier.count()).to_int64()
}

///|
pub impl Show for Date with fn output(self, logger) {
  let padded = (number : Int, width : Int) => {
    let digits = number.to_string()
    "0".repeat(width - digits.length()) + digits
  }
  logger.write_string(
    padded(self.year, 4) + "-" + padded(self.month, 2) + "-" + padded(self.day, 2),
  )
}

///|
pub extend Date with Show::{to_string}
