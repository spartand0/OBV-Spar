function discount({
  members = 0,
  coupons = 0,
} = {}) {
  if (members > 0 && coupons > 0)
    return 20
  if (members > 0) return 15
  if (coupons > 0) return 10
  return 0
}

module.exports = { discount }
