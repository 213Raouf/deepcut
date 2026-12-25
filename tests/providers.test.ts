import { describe, expect, it } from "vitest";
import { decrypt, encrypt, sign, unsign } from "../server/crypto";
import { parseLink, stripTags } from "../server/providers";
import { parseEmbed } from "../server/providers/spotify";
import { parseFeed } from "../server/providers/youtube";

describe("liens", () => {
  it.each([
    ["https://open.spotify.com/playlist/37i9dQZF1DX0XUsuxWHRQd?si=abc", "spotify", "37i9dQZF1DX0XUsuxWHRQd"],
    ["open.spotify.com/intl-fr/album/37i9dQZF1DX0XUsuxWHRQd", "spotify", "37i9dQZF1DX0XUsuxWHRQd"],
    ["https://music.youtube.com/playlist?list=PLabcdefghijk", "youtube", "PLabcdefghijk"],
    ["https://youtu.be/xxxx?list=PLabcdefghijk", "youtube", "PLabcdefghijk"],
    ["https://www.deezer.com/fr/playlist/1313621735", "deezer", "1313621735"],
    ["https://www.deezer.com/fr/profile/2529/loved", "deezer", "2529"],
    ["https://www.last.fm/fr/user/malik_fm", "lastfm", "malik_fm"],
    ["https://open.spotify.com/user/noe?si=1", "spotify", "noe"],
  ])("%s", (url, provider, id) => expect(parseLink(url)).toMatchObject({ provider, id }));

  it("refuse le reste, dont les domaines trompeurs", () => {
    for (const u of ["", "salut", "https://open.spotify.com.evil.io/playlist/37i9dQZF1DX0XUsuxWHRQd",
      "http://127.0.0.1/playlist/1", "https://open.spotify.com/track/37i9dQZF1DX0XUsuxWHRQd",
      "https://www.youtube.com/watch?v=abc&list=RDabcdefghijk"]) expect(parseLink(u)).toBeNull();
  });
});

describe("lecture des sources", () => {
  it("page d'intégration Spotify", () => {
    const entity = { name: "P", trackList: [
      { uri: "spotify:track:abc", title: "T", subtitle: "Tyler, The Creator,\u00a0Ye", duration: 1, entityType: "track", audioPreview: { url: "u" } },
      { uri: "spotify:episode:x", title: "Podcast", subtitle: "Z", duration: 1, entityType: "episode" },
    ] };
    const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } })}</script>`;
    const { tracks } = parseEmbed(html);
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toMatchObject({ id: "sp:abc", artists: ["Tyler, The Creator", "Ye"], previewUrl: "u" });
    expect(() => parseEmbed("<html></html>")).toThrow("introuvable");
  });
  it("flux YouTube", () => {
    const r = parseFeed(`<feed><title>L &amp; G</title><entry><yt:videoId>v1</yt:videoId><title>A &amp;amp; B - C</title><author><name>N</name></author></entry></feed>`);
    expect(r.name).toBe("L & G");
    expect(r.tracks[0]).toMatchObject({ youtubeId: "v1", artists: ["A &amp; B"], title: "C" });
  });
  it("retire les étiquettes ID3, qui donnent la réponse", () => {
    const body = Buffer.alloc(300, 7);
    const v2 = Buffer.concat([Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x05", "latin1"), Buffer.from("TITRE")]);
    const v1 = Buffer.concat([Buffer.from("TAG"), Buffer.alloc(125)]);
    expect(stripTags(Buffer.concat([v2, body, v1])).equals(body)).toBe(true);
    expect(stripTags(body).equals(body)).toBe(true);
  });
});

describe("chiffrement", () => {
  it("aller-retour, et rejet d'une donnée modifiée", () => {
    const c = encrypt("jeton");
    expect(c).not.toContain("jeton");
    expect(decrypt(c)).toBe("jeton");
    const raw = Buffer.from(c, "base64");
    raw[raw.length - 1]! ^= 1;
    expect(() => decrypt(raw.toString("base64"))).toThrow();
  });
  it("sessions signées", () => {
    expect(unsign(sign("abc"))).toBe("abc");
    expect(unsign("abc.faux")).toBeNull();
    expect(unsign(undefined)).toBeNull();
  });
});
