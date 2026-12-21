const http = require('node:http')
const { discount } = require('./discount.ts')

function readCount(value: string | null) {
  const n = Number(value ?? 0)
  return Number.isSafeInteger(n) && n >= 0 ? n : null
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost')
  if (req.method !== 'GET' || url.pathname !== '/discount') {
    res.writeHead(404).end()
    return
  }
  const members = readCount(url.searchParams.get('members'))
  const coupons = readCount(url.searchParams.get('coupons'))
  if (members === null || coupons === null) {
    res.writeHead(400).end('Use nonnegative integer counts.')
    return
  }
  const percent = discount({ members, coupons })
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ percent }))
}).listen(Number(process.env.PORT ?? 3000), '127.0.0.1', function () {
  console.log('http://127.0.0.1:' + this.address().port + '/discount?members=1&coupons=1')
})
