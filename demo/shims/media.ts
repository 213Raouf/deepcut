import { randomId } from "./crypto";

const audios = new Map<string, string>();
export const media = {
  audio(tune: string) {
    const url = `/api/audio/${randomId(9)}`;
    audios.set(url, tune);
    return url;
  },
  cover: (url: string) => url,
};
export const tuneOf = (url: string) => audios.get(url) ?? null;
