'use strict'
// Illustrative integer pricing. Each build retains only its selected tariff.
const tariff = OBV_FEATURES.PREMIUM
  ? { label: 'Priority', rate: 175 }
  : { label: 'Standard', rate: 125 }
function quote(amount) {
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1000000000)
    throw new RangeError('Invalid amount')
  return { tariff: tariff.label, fee: Math.floor((amount * tariff.rate) / 10000) }
}
module.exports = { quote }
if (require.main === module) console.log(JSON.stringify(quote(Number(process.argv[2]))))
