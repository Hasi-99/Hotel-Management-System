import argon2 from 'argon2';

// argon2id is the current OWASP-recommended password hashing algorithm.
// The salt is generated automatically and stored inside the hash string,
// so we only need to save one value (User.passwordHash).
export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    // A malformed hash should mean "wrong password", not a crash.
    return false;
  }
}
