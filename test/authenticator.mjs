// A made-up phone for tests: holds a P-256 key and signs like a real passkey.
import { createHash, generateKeyPairSync, sign, randomBytes } from 'node:crypto';
const u = (b) => Buffer.from(b).toString('base64url');
const sha = (x) => createHash('sha256').update(x).digest();

export function makePhone(origin) {
  const rp = new URL(origin).hostname;
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const j = publicKey.export({ format: 'jwk' });
  const id = randomBytes(16);
  const cose = Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), Buffer.from(j.x, 'base64url'), Buffer.from('225820', 'hex'), Buffer.from(j.y, 'base64url')]);
  const client = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const wrap = (response) => ({ id: u(id), rawId: u(id), type: 'public-key', clientExtensionResults: {}, response });
  return {
    id: u(id),
    register(challenge) {
      const auth = Buffer.concat([sha(rp), Buffer.from([0x45, 0, 0, 0, 0]), Buffer.alloc(16), Buffer.from([0, 16]), id, cose]);
      const att = Buffer.concat([Buffer.from('a363666d74646e6f6e656761747453746d74a0686175746844617461', 'hex'), Buffer.from([0x58, auth.length]), auth]);
      return wrap({ clientDataJSON: u(client('webauthn.create', challenge)), attestationObject: u(att), transports: ['internal'] });
    },
    // The same text as public/checkin.js and src/passkey.js. flags 0x05 = present and unlocked, 0x01 = present only.
    checkin({ kind, value, person, at = new Date().toISOString(), nonce = randomBytes(16).toString('hex') }, flags = 0x05) {
      const challenge = u(sha('erionka-checkin-v1\n' + JSON.stringify([kind, value, person, at, nonce])));
      const auth = Buffer.concat([sha(rp), Buffer.from([flags, 0, 0, 0, 0])]);
      const cd = client('webauthn.get', challenge);
      return { person, kind, value, at, nonce, response: wrap({ authenticatorData: u(auth), clientDataJSON: u(cd), signature: u(sign('sha256', Buffer.concat([auth, sha(cd)]), privateKey)) }) };
    },
  };
}
