// Friendship helpers. A friendship is one row, with the two user ids in
// alphabetical order (user_a < user_b), so "are they friends" is one lookup
// no matter which side you ask from.
export function pair(a, b) {
  return a < b ? [a, b] : [b, a];
}

export async function areFriends(db, a, b) {
  const [x, y] = pair(a, b);
  const row = await db
    .prepare('SELECT 1 AS one FROM friendships WHERE user_a = ? AND user_b = ?')
    .bind(x, y)
    .first();
  return !!row;
}

export async function addFriendship(db, a, b, now) {
  const [x, y] = pair(a, b);
  await db
    .prepare('INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?)')
    .bind(x, y, now)
    .run();
}

// Public face of a user in friend lists and search results. No email —
// nobody's email is shown to other people.
export function publicFriend(row) {
  return {
    id: row.id,
    display_name: row.display_name,
    zodiac_sign: row.zodiac_sign || null,
    role: row.role || 'user',
  };
}
