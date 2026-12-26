/** Practice pages use the new design and load without the old dashboard. */
export function isPracticePath(pathname: string) {
  return pathname === "/practice" || pathname.startsWith("/practice/");
}
