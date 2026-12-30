import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (f) => JSON.parse(fs.readFileSync(`src/data/${f}`, 'utf8'))
const list = read('company-hacks.json')

test('every theft at a company says what was seen, what came back and where it was read', () => {
  for (const h of list.hacks) {
    const at = `${h.date} ${h.protocol}`
    assert.match(h.date, /^\d{4}-\d{2}-\d{2}$/, at)
    assert.ok(h.amountUsd >= 1e6, `${at} is under $1M`)
    assert.ok((h.solanaUsd ?? 0) <= h.amountUsd, at)
    assert.equal(/Solana/.test(h.chain) && !/not Solana/.test(h.chain), !!h.solanaUsd, `${at} has a Solana amount only when Solana is named`)
    assert.ok(h.rootCause && h.recoveryNote && /^https:\/\//.test(h.link), at)
    assert.ok(['systems', 'companywallet', 'signer', 'supplier', 'otherchain'].includes(h.category), at)
    assert.ok(!/\u2014|\u2013| hot wallet/.test(h.rootCause + h.recoveryNote), at)
    assert.ok(list.covers.includes(h.protocol), `${h.protocol} is missing from the names the daily check looks for`)
  }
})
test('the newest comes first and nothing is in two lists', () => {
  const dates = list.hacks.map((h) => h.date)
  assert.deepEqual(dates, [...dates].sort().reverse())
  const defi = new Set(['solana-hacks.json', 'evm-hacks.json', 'other-chain-hacks.json'].flatMap((f) => read(f).hacks.map((h) => `${h.date} ${h.protocol}`)))
  assert.deepEqual(list.hacks.filter((h) => defi.has(`${h.date} ${h.protocol}`)), [])
})
test('every exchange on the outside page is one the daily check looks for', () => {
  const s = read('issuers-snapshot.json')
  assert.deepEqual(s.exchanges.map((e) => e.name).filter((n) => !list.covers.includes(n)), [])
})
