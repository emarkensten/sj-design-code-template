// Det som syns när prototypens länk delas (Teams, Slack, LinkedIn, iMessage, WhatsApp, mejl)
// och på hemskärmen. Läser delning.json och lägger in titel, beskrivning, og- och
// twitter-taggar, ikoner och manifest med hela adresser till den publicerade sidan.
// Bilderna (public/og.png och ikonerna) görs av `npm run delning`.
import { existsSync, readFileSync } from "node:fs";
import type { HtmlTagDescriptor, Plugin } from "vite";

type Share = {
  name: string;
  shortName?: string;
  description: string;
  imageAlt?: string;
  color?: string;
  locale?: string;
};

export function readShare(): Share {
  const fallback = { name: "SJ prototyp", description: "En klickbar prototyp byggd med SJ:s designsystem." };
  if (!existsSync("delning.json")) return fallback;
  return { ...fallback, ...JSON.parse(readFileSync("delning.json", "utf8")) };
}

/**
 * Den publicerade adressen. SITE_URL går först (sätt den i Vercel om prototypen har en egen
 * domän). Annars Vercels egna variabler: produktionsadressen för main och grenens adress för
 * en förhandslänk. Lokalt finns ingen, och då blir adresserna relativa.
 */
export function siteUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const pick =
    env.SITE_URL ||
    (env.VERCEL_ENV === "production" ? env.VERCEL_PROJECT_PRODUCTION_URL : env.VERCEL_BRANCH_URL) ||
    env.VERCEL_URL;
  if (!pick) return undefined;
  return (/^https?:\/\//.test(pick) ? pick : `https://${pick}`).replace(/\/$/, "");
}

export function shareTags(): Plugin {
  let share: Share;
  let base = "";
  const manifest = () =>
    JSON.stringify(
      {
        name: share.name,
        short_name: share.shortName || share.name,
        description: share.description,
        lang: "sv",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#ffffff",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      null,
      2,
    );
  return {
    name: "sj-share-tags",
    configResolved(config) {
      share = readShare();
      // Bara i bygget: lokalt är adressen localhost, som ingen annan når.
      base = config.command === "build" ? (siteUrl() ?? "") : "";
    },
    configureServer(server) {
      server.middlewares.use("/manifest.webmanifest", (_req, res) => {
        share = readShare();
        res.setHeader("content-type", "application/manifest+json");
        res.end(manifest());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: manifest() });
    },
    transformIndexHtml(html) {
      share = readShare();
      const meta = (attr: "name" | "property", key: string, content: string): HtmlTagDescriptor => ({
        tag: "meta",
        attrs: { [attr]: key, content },
        injectTo: "head",
      });
      const link = (rel: string, href: string, extra: Record<string, string> = {}): HtmlTagDescriptor => ({
        tag: "link",
        attrs: { rel, href, ...extra },
        injectTo: "head",
      });
      const image = `${base}/og.png`;
      const tags: HtmlTagDescriptor[] = [
        meta("name", "description", share.description),
        meta("name", "robots", "noindex, nofollow"),
        meta("property", "og:type", "website"),
        meta("property", "og:site_name", share.name),
        meta("property", "og:locale", share.locale || "sv_SE"),
        meta("property", "og:title", share.name),
        meta("property", "og:description", share.description),
        meta("property", "og:image", image),
        meta("property", "og:image:type", "image/png"),
        meta("property", "og:image:width", "1200"),
        meta("property", "og:image:height", "630"),
        meta("property", "og:image:alt", share.imageAlt || share.name),
        meta("name", "twitter:card", "summary_large_image"),
        meta("name", "twitter:title", share.name),
        meta("name", "twitter:description", share.description),
        meta("name", "twitter:image", image),
        meta("name", "apple-mobile-web-app-title", share.shortName || share.name),
        link("manifest", "/manifest.webmanifest"),
        link("icon", "/favicon.ico", { sizes: "48x48" }),
        link("icon", "/icon.svg", { type: "image/svg+xml" }),
        link("apple-touch-icon", "/apple-touch-icon.png"),
      ];
      // Ingen og:url eller canonical: alla sidor delar samma index.html, och en og:url till
      // startsidan skulle få Facebook och Messenger att öppna startsidan för varje delad länk.
      const title = share.name.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
      return { html: html.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`), tags };
    },
  };
}
