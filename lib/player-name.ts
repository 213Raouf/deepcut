export const loadName = () => (typeof localStorage === "undefined" ? "" : localStorage.getItem("deepcut:name") ?? "");
export const saveName = (n: string) => localStorage.setItem("deepcut:name", n);
