import type { MetadataRoute } from "next";

/**
 * Manifesto do aplicativo instalável (PWA), servido em /manifest.webmanifest.
 *
 * As cores são hex de propósito: o manifesto não lê CSS. Espelham `--mh-bg` do
 * tema claro, o padrão do produto, e o navegador busca este arquivo sem os
 * cookies do usuário, então não dá para seguir o tema escolhido. A barra do
 * aplicativo aberto segue o tema pela `theme-color` do layout raiz.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    // o nome embaixo do ícone e na lista de apps (LUIZ, 10/11/2026), o mesmo
    // do título da aba (layout raiz)
    name: "Manager HUB",
    short_name: "Manager HUB",
    description: "Portal de gestão: reuniões, ações, chamados, metas, férias e equipe.",
    lang: "pt-BR",
    dir: "ltr",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#f7f8fb",
    theme_color: "#f7f8fb",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
