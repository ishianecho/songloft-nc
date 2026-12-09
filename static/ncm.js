const NCM = (() => {
  const MAGIC = 'CTENFDAM'
  const CORE_KEY = 'hzHRAmso5kInbaxW'
  const KEY_PREFIX = 'neteasecloudmusic'
  const encoder = new TextEncoder()

  function ecbDecrypt(key, data) {
    const aes = new aesjs.ModeOfOperation.ecb(key)
    const out = new Uint8Array(data.length)
    for (let i = 0; i < data.length; i += 16) {
      out.set(aes.decrypt(data.subarray(i, i + 16)), i)
    }
    const pad = out[out.length - 1]
    if (pad < 1 || pad > 16 || pad > out.length) throw new Error('ncm: bad padding')
    for (let i = out.length - pad; i < out.length; i++) {
      if (out[i] !== pad) throw new Error('ncm: bad padding')
    }
    return out.subarray(0, out.length - pad)
  }

  function keystream(key) {
    const s = new Uint8Array(256)
    for (let i = 0; i < 256; i++) s[i] = i
    let j = 0
    for (let i = 0; i < 256; i++) {
      j = (j + s[i] + key[i % key.length]) & 255
      const t = s[i]
      s[i] = s[j]
      s[j] = t
    }
    const k = new Uint8Array(256)
    for (let i = 0; i < 256; i++) {
      const a = (i + 1) & 255
      const b = (s[(a + s[a]) & 255] + s[a]) & 255
      k[i] = s[b]
    }
    return k
  }

  function detectFormat(bytes) {
    if (bytes.length < 4) return 'mp3'
    if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43)
      return 'flac'
    return 'mp3'
  }

  function decrypt(buffer) {
    const view = new DataView(buffer)
    if (buffer.byteLength < 32) throw new Error('ncm: too small')
    const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, 8))
    if (magic !== MAGIC) throw new Error('ncm: bad magic')
    let offset = 10
    const keyLen = view.getUint32(offset, true)
    offset += 4
    if (keyLen < 16 || keyLen % 16 !== 0 || offset + keyLen > buffer.byteLength)
      throw new Error('ncm: bad key length')
    const keyCipher = new Uint8Array(buffer, offset, keyLen)
    for (let i = 0; i < keyCipher.length; i++) keyCipher[i] ^= 0x64
    const keyPlain = ecbDecrypt(encoder.encode(CORE_KEY), keyCipher)
    offset += keyLen
    const prefix = new TextDecoder().decode(keyPlain.subarray(0, KEY_PREFIX.length))
    if (prefix !== KEY_PREFIX || keyPlain.length <= KEY_PREFIX.length)
      throw new Error('ncm: bad key prefix')
    const streamKey = keyPlain.subarray(KEY_PREFIX.length)

    const metaLen = view.getUint32(offset, true)
    offset += 4
    if (offset + metaLen > buffer.byteLength) throw new Error('ncm: bad meta length')
    offset += metaLen
    offset += 9
    const coverLen = view.getUint32(offset, true)
    offset += 4
    if (coverLen > 33554432 || offset + coverLen > buffer.byteLength)
      throw new Error('ncm: bad cover length')
    offset += coverLen

    const audio = new Uint8Array(buffer, offset)
    const k = keystream(streamKey)
    for (let i = 0; i < audio.length; i++) audio[i] ^= k[i & 255]
    return { data: audio, format: detectFormat(audio) }
  }

  return { MAGIC, decrypt }
})()
