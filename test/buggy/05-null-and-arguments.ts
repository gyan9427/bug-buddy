// Bug: possible null, a missing property and a missing argument.
export interface User {
  id: number;
  name: string;
}

export function shout(user: User | null): string {
  return user.name.toUpperCase();
}

export const guest: User = { id: 1 };

function join(first: string, last: string): string {
  return `${first} ${last}`;
}

export const full = join('Ada');
