import { useSyncExternalStore, type AnchorHTMLAttributes } from "react";

/** Navigation en mémoire : une page artefact n'a qu'une seule adresse. */
let path = "/";
const subs = new Set<() => void>();
const push = (to: string) => {
  path = to;
  scrollTo(0, 0);
  subs.forEach((f) => f());
};
const router = { push, replace: push };
export const useRouter = () => router;
export const usePath = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => path);

export default function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href="#" {...rest} onClick={(e) => {
    e.preventDefault();
    onClick?.(e);
    push(href!);
  }} />;
}
