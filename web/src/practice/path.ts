/** Pages in the new design. They load without the old dashboard. */
export function isPracticePath(pathname: string) {
  return pathname === "/" || pathname === "/skills" || pathname === "/practice" || pathname.startsWith("/practice/");
}
