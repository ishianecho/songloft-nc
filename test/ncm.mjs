import { readFileSync } from 'node:fs'
import { createCipheriv, randomBytes } from 'node:crypto'
import vm from 'node:vm'

const ctx = { TextEncoder, TextDecoder }
vm.createContext(ctx)
vm.runInContext(readFileSync('static/vendor/aes-js.js', 'utf8'), ctx)
vm.runInContext(readFileSync('static/ncm.js', 'utf8') + '\nthis.NCM_RESULT = NCM', ctx)
const NCM = ctx.NCM_RESULT

const ecbEncrypt = (key, plain) => {
  const cipher = createCipheriv('aes-128-ecb', key, null)
  return Buffer.concat([cipher.update(plain), cipher.final()])
}

const keystream = (key) => {
  const s = Buffer.alloc(256)
  for (let i = 0; i < 256; i++) s[i] = i
  let j = 0
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255
    const t = s[i]
    s[i] = s[j]
    s[j] = t
  }
  const k = Buffer.alloc(256)
  for (let off = 0; off < 256; off++) {
    const jj = (off + 1) & 0xff
    const a = s[jj]
    const b = s[(a + jj) % 256]
    k[off] = s[(a + b) % 256]
  }
  return k
}

const u32 = (n) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}

const streamKey = randomBytes(21)
const audio = randomBytes(100000)
audio[0] = 0x66
audio[1] = 0x4c
audio[2] = 0x61
audio[3] = 0x43
const keyBlob = ecbEncrypt(
  Buffer.from('hzHRAmso5kInbaxW'),
  Buffer.concat([Buffer.from('neteasecloudmusic'), streamKey]),
)
for (let i = 0; i < keyBlob.length; i++) keyBlob[i] ^= 0x64
const pad = keystream(streamKey)
const encrypted = Buffer.from(audio)
for (let i = 0; i < audio.length; i++) encrypted[i] ^= pad[i & 255]
const metaInner = ecbEncrypt(
  Buffer.from("#14ljk_!\\]&0U<('"),
  Buffer.from('music:{"format":"flac"}'),
).toString('base64')
const metaBlob = Buffer.from("163 key(Don't modify):" + metaInner)
for (let i = 0; i < metaBlob.length; i++) metaBlob[i] ^= 0x63
const fixture = Buffer.concat([
  Buffer.from('CTENFDAM'),
  Buffer.alloc(2),
  u32(keyBlob.length),
  keyBlob,
  u32(metaBlob.length),
  metaBlob,
  Buffer.alloc(9),
  u32(0),
  encrypted,
])

const corruptKey = Buffer.from(fixture)
corruptKey[20] ^= 0xff

const bytesOf = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)

let failed = 0
const check = (name, ok) => {
  console.log((ok ? 'ok' : 'FAIL') + ' - ' + name)
  if (!ok) failed++
}

const result = NCM.decrypt(bytesOf(fixture))
check('roundtrip audio', Buffer.from(result.data).equals(audio))
check('format detection', result.format === 'flac')

for (const [name, input] of [
  ['corrupt key rejected', corruptKey],
  ['bad magic rejected', Buffer.alloc(64)],
  ['truncated rejected', fixture.subarray(0, 60)],
]) {
  let rejected = false
  try {
    NCM.decrypt(bytesOf(input))
  } catch {
    rejected = true
  }
  check(name, rejected)
}

process.exitCode = failed ? 1 : 0
