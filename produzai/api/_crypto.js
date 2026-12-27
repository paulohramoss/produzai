// Cifra das credenciais de terceiros (Garmin, Strava) guardadas no Firestore.

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

/** 32 bytes em hexadecimal. Qualquer outra coisa conta como "não configurado". */
export function encryptionKey(raw = process.env.INTEGRATIONS_ENC_KEY) {
  return /^[0-9a-f]{64}$/i.test(String(raw || '')) ? Buffer.from(raw, 'hex') : null
}

/** AES-256-GCM. O dono entra como dado autenticado: o texto cifrado de um
 *  usuário copiado para o documento de outro não abre. */
export function seal(plain, owner, key) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  c.setAAD(Buffer.from(owner))
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return [iv, c.getAuthTag(), body].map(b => b.toString('base64')).join('.')
}

export function unseal(sealed, owner, key) {
  const [iv, tag, body] = String(sealed).split('.').map(s => Buffer.from(s, 'base64'))
  const d = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  d.setAAD(Buffer.from(owner))
  d.setAuthTag(tag)
  return Buffer.concat([d.update(body), d.final()]).toString('utf8')
}
